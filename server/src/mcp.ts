import { timingSafeEqual } from "node:crypto";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { Context } from "hono";
import { z } from "zod";
import { deviceState } from "./device-state";
import { FORCE_HOLD_MS, DEFAULT_HOLD_MS, fetchLogs, triggerPower } from "./power";

// Remote MCP server for claude.ai custom connectors, mounted on the main app so it reads the
// live DeviceState and shares POST /power's cooldown. Stateless: every POST gets its own
// server + transport, so there are no sessions to keep alive across restarts.

const MCP_TOKEN = process.env.MCP_AUTH_TOKEN ?? "";
export const mcpEnabled = MCP_TOKEN.length > 0;
if (mcpEnabled && MCP_TOKEN.length < 32) {
  throw new Error("MCP_AUTH_TOKEN must be at least 32 characters");
}

const TIME_ZONE = process.env.TZ || Intl.DateTimeFormat().resolvedOptions().timeZone;

function localTime(iso: string | Date): string {
  return new Date(iso).toLocaleString("sv-SE", { timeZone: TIME_ZONE }).replace(" ", "T").slice(0, 16);
}

function ok(text: string): CallToolResult {
  return { content: [{ type: "text", text }] };
}

function fail(text: string): CallToolResult {
  return { content: [{ type: "text", text }], isError: true };
}

function onOff(value: boolean | null, on: string, off: string): string {
  return value === null ? "unknown" : value ? on : off;
}

function instructions(): string {
  return `Tools for the user's PC power controller (powerr): an ESP32 board wired across the PC's power-switch header.
Current time: ${localTime(new Date())} (${TIME_ZONE}). Times in results are local to that zone.
Keep apart two things that are both "online": whether the ESP32 board is connected (needed for any power command), and whether the PC is on. The PC's power state comes from the PSU's 5V rail ("power"); "ping" says whether the PC's OS answers on the LAN, so power on + no ping usually means it's still booting or hung. "unknown" means the board hasn't reported yet or is offline.
press_power "standard" is a short tap of the case button: it turns the PC on when it's off, and when it's on the OS decides (usually a clean shutdown or sleep). Check get_status first so you know which it will do, and say so.
press_power "force" holds the button for ${FORCE_HOLD_MS / 1000}s and cuts power like a hard shutdown: unsaved work is lost. Use it only when the user explicitly asks for a forced/hard power off, and confirm first.
Power commands share a 5 second cooldown with the web UI.`;
}

function createMcpServer(): McpServer {
  const server = new McpServer({ name: "powerr", version: "0.1.0" }, { instructions: instructions() });

  server.registerTool(
    "get_status",
    {
      title: "Get PC power status",
      description:
        "Current state: whether the ESP32 board is connected, the PC's power state (PSU 5V rail), whether the PC answers ping, and board/ping details.",
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    async () => {
      const s = deviceState.getStatus();
      const lines = [
        `board: ${s.connected ? "connected" : "offline"}${s.lastSeenAt ? ` (last seen ${localTime(s.lastSeenAt)})` : ""}`,
        `power: ${onOff(s.powerOn, "on (PSU 5V rail up)", "off (PSU 5V rail down)")}`,
        `ping: ${onOff(s.pcPoweredOn, "responding", "no response")}`,
      ];
      if (s.ping) {
        lines.push(
          `last ping: ${s.ping.host ?? "probe disabled"}, ${s.ping.received}/${s.ping.sent} replied, ${s.ping.lossPercent}% loss` +
            `${s.ping.replyMs === null ? "" : `, ${Math.round(s.ping.replyMs)} ms`}, checked ${localTime(s.ping.lastCheckedAt)}`
        );
      }
      if (s.device) {
        const d = s.device;
        lines.push(
          `board info: ${d.chipModel} at ${d.ip} on "${d.ssid}" (${d.rssi} dBm), up ${Math.round(d.uptimeMs / 60_000)} min, ` +
            `${Math.round(d.freeHeapBytes / 1024)} KiB heap free, ${d.temperatureC.toFixed(1)} °C`
        );
      }
      return ok(lines.join("\n"));
    }
  );

  server.registerTool(
    "get_logs",
    {
      title: "Get power event logs",
      description:
        "Recent events, newest first: remote power pulses, case button presses/releases, board connects/disconnects, and PC on/off (ping) transitions.",
      inputSchema: {
        days: z.number().int().min(1).max(90).optional().describe("How far back to look (default 7)."),
        limit: z.number().int().min(1).max(500).optional().describe("Max events (default 50)."),
        source: z
          .enum(["remote", "button", "device", "pc"])
          .optional()
          .describe("Only one kind: remote = power commands, button = case button, device = ESP32 link, pc = ping on/off."),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ days, limit, source }) => {
      const { items } = await fetchLogs({ days, limit: limit ?? 50, source });
      if (!items.length) return ok("No events in that range.");
      const lines = items.map((e) => {
        const extra = [
          e.source === "remote" && e.holdMs !== null ? `${Math.round(e.holdMs)} ms hold` : null,
          e.via ? `via ${e.via === "mcp" ? "Claude (MCP)" : e.via}` : null,
          e.ok ? null : `FAILED${e.error ? `: ${e.error}` : ""}`,
        ].filter(Boolean);
        return `${localTime(e.createdAt)}  ${e.source}/${e.kind}${extra.length ? `  (${extra.join(", ")})` : ""}`;
      });
      return ok(lines.join("\n"));
    }
  );

  server.registerTool(
    "press_power",
    {
      title: "Press the PC's power button",
      description:
        `Pulse the PC's power switch. "standard" taps it (${DEFAULT_HOLD_MS} ms): powers the PC on, or lets the OS handle it if already on. ` +
        `"force" holds it ${FORCE_HOLD_MS / 1000}s for a hard power off that loses unsaved work; only on the user's explicit request. ` +
        "Waits for the board to confirm the relay released.",
      inputSchema: {
        mode: z.enum(["standard", "force"]).describe('"standard" tap, or "force" for a hard power off.'),
      },
      annotations: { destructiveHint: true, idempotentHint: false, openWorldHint: true },
    },
    async ({ mode }) => {
      const result = await triggerPower(mode, "mcp");
      if (!result.ok) return fail(result.error);
      return ok(`Done: ${result.mode} press (${result.holdMs} ms hold) confirmed by the board. Check get_status in a few seconds to see the effect.`);
    }
  );

  return server;
}

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

/**
 * Two ways to authenticate, both with MCP_AUTH_TOKEN:
 *  - `POST /mcp/<token>`: for claude.ai custom connectors, which can't send custom headers.
 *  - `POST /mcp` with `Authorization: Bearer <token>`: for Claude Code / other clients.
 */
export async function handleMcp(c: Context): Promise<Response> {
  if (!mcpEnabled) return c.json({ error: "not found" }, 404);

  const pathToken = c.req.param("token");
  const header = c.req.header("Authorization") ?? "";
  const token = pathToken ?? (header.startsWith("Bearer ") ? header.slice(7) : "");
  if (!safeEqual(token, MCP_TOKEN)) return c.json({ error: "unauthorized" }, 401);

  // Stateless mode needs neither GET (server-initiated stream) nor DELETE (session end).
  if (c.req.method !== "POST") {
    c.header("Allow", "POST");
    return c.json({ jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed." }, id: null }, 405);
  }

  const server = createMcpServer();
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  try {
    await server.connect(transport);
    return await transport.handleRequest(c.req.raw);
  } catch (err) {
    console.error("MCP request failed", err);
    return c.json({ jsonrpc: "2.0", error: { code: -32603, message: "Internal server error" }, id: null }, 500);
  } finally {
    // JSON-response mode has the full body by the time handleRequest resolves.
    void transport.close();
    void server.close();
  }
}
