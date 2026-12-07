import { deviceState } from "./device-state";
import { prisma } from "./db";
import type { CommandOrigin } from "./types";

// Shared by the HTTP API (`POST /power`, `GET /logs`) and the MCP tools, so both go through
// the same hold limits and the same cooldown.

export type PowerMode = "standard" | "force";

export const MIN_HOLD_MS = 50;
export const MAX_HOLD_MS = 10_000;
export const DEFAULT_HOLD_MS = 500;
export const FORCE_HOLD_MS = 8_000;
const POWER_COOLDOWN_MS = 5_000;
let lastPowerTriggerAt = 0;

export type PowerResult =
  | { ok: true; holdMs: number; mode: PowerMode }
  | { ok: false; status: 400 | 429 | 502 | 503; error: string; retryAfterMs?: number };

/**
 * Validates, applies the cooldown and pulses the relay. The cooldown starts on every attempt
 * that passes validation, whether or not the device then acks: it exists to stop rapid-fire
 * triggering, not to rate-limit legitimate use.
 */
export async function triggerPower(mode: PowerMode, via: CommandOrigin, rawHoldMs?: unknown): Promise<PowerResult> {
  let holdMs = mode === "force" ? FORCE_HOLD_MS : DEFAULT_HOLD_MS;
  if (rawHoldMs !== undefined) {
    const parsed = Number(rawHoldMs);
    if (!Number.isFinite(parsed)) {
      return { ok: false, status: 400, error: "holdMs must be a number" };
    }
    if (parsed < MIN_HOLD_MS || parsed > MAX_HOLD_MS) {
      return { ok: false, status: 400, error: `holdMs must be between ${MIN_HOLD_MS} and ${MAX_HOLD_MS}` };
    }
    holdMs = parsed;
  }

  const sinceLastTrigger = Date.now() - lastPowerTriggerAt;
  if (sinceLastTrigger < POWER_COOLDOWN_MS) {
    const retryAfterMs = POWER_COOLDOWN_MS - sinceLastTrigger;
    return {
      ok: false,
      status: 429,
      error: `wait ${Math.ceil(retryAfterMs / 1000)}s before triggering power again`,
      retryAfterMs,
    };
  }
  lastPowerTriggerAt = Date.now();

  if (!deviceState.isConnected) {
    return { ok: false, status: 503, error: "device not connected" };
  }

  const result = await deviceState.sendPowerCommand(holdMs, via);
  if (!result.ok) {
    return { ok: false, status: 502, error: result.error ?? "unknown error" };
  }
  return { ok: true, holdMs, mode };
}

export type LogQuery = { days?: number; limit?: number; source?: string };

export async function fetchLogs({ days = 7, limit = 250, source }: LogQuery = {}) {
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const rows = await prisma.powerEvent.findMany({
    where: { createdAt: { gte: since }, ...(source ? { source } : {}) },
    orderBy: { createdAt: "desc" },
    take: limit,
  });

  return {
    since: since.toISOString(),
    items: rows.map((row) => ({
      id: row.id,
      source: row.source,
      kind: row.kind,
      via: row.via,
      holdMs: row.holdMs,
      pressed: row.pressed,
      ok: row.ok,
      error: row.error,
      createdAt: row.createdAt.toISOString(),
    })),
  };
}
