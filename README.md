# powerr

Remotely trigger a PC's power button over the internet.

An ESP32 wired to a relay across the motherboard's power-switch header stays connected to a small
Bun/Hono server over WebSocket. A React frontend (served by that same server) lets you trigger a
power pulse from anywhere, see whether the ESP32 is online, and see whether the PC itself is powered
on (probed by the ESP32 over the LAN).

## Structure

- `firmware/`: ESP32 firmware (PlatformIO, Arduino framework). Mirrors the physical case button to
  the relay and listens for remote power commands.
- `server/`: Bun + Hono + Prisma server. Holds the WebSocket connection to the ESP32, exposes
  `/power` and `/status`/`/ws/status` for the frontend, and logs power events to SQLite.
- `web/`: Vite + React + Tailwind frontend, built directly into `server/public`.

Each package has its own dependencies and is built/run independently; see each directory for setup.

## Wiring

Pins use the XIAO ESP32-S3's silkscreen labels; the GPIO numbers are what the ESP32 actually
reports. Defined in `firmware/include/config.h`.

| Label | GPIO | Signal | Mode | Active | Notes |
| --- | --- | --- | --- | --- | --- |
| D0 | 1 | — | — | — | Intentionally unused |
| D1 | 2 | Relay | Output | High | Bridges the motherboard's power-switch header |
| D2 | 3 | Case power button | `INPUT_PULLUP` | Low | Wired to GND; mirrored raw to the relay, no debounce |
| D3 | 4 | Power state | `INPUT_PULLDOWN` | High | PSU 5V rail from a Molex connector, brought down to 3V3 |
| D4 | 5 | — | — | — | Unused |
| — | 21 | On-board user LED | Output | Low | Status indicator (`LED_BUILTIN`), see `firmware/include/status_led.h` |

The relay is energized if *either* the case button is held *or* a remote pulse is active. The power
state input reads HIGH while the PSU's 5V rail is up, i.e. while the PC is powered on.

## Running

```
cd server && bun install && bun run dev
cd web && bun install && bun run build   # outputs into server/public
```

Copy `server/.env.example` to `server/.env` and `firmware/include/secrets.h.example` to
`firmware/include/secrets.h` and fill in the required values before running.

A `Dockerfile` and `docker-compose.yml` are included for running the server in production.

## Claude (MCP)

The server also exposes a remote MCP endpoint so Claude can check status, read the logs and press
the power button. It's off unless `MCP_AUTH_TOKEN` is set (at least 32 chars, e.g. `openssl rand -hex 32`).

- **claude.ai** (Settings → Connectors → Add custom connector): `https://<host>/mcp/<MCP_AUTH_TOKEN>`.
  The token is in the path because custom connectors can't send headers, so treat that URL like a password.
- **Claude Code:** `claude mcp add --transport http powerr https://<host>/mcp --header "Authorization: Bearer $TOKEN"`.

| Tool | Does |
| --- | --- |
| `get_status` | Board link, power state (PSU 5V rail), ping, board and probe details |
| `get_logs` | Recent events, newest first; optional `days`, `limit`, `source` |
| `press_power` | `standard` tap or `force` 8s hold; shares the web UI's 5s cooldown |

It has to be reachable over public HTTPS from Anthropic's servers (reverse proxy or a tunnel).
