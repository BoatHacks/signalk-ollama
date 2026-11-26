# signalk-ollama

> **Status: ALPHA.** Freshly built, not yet run against real boat hardware.
> It _should_ work. File issues for anything that doesn't.

## What is this?

[Ollama](https://ollama.com) as a [Signal K](https://signalk.org) managed
container — a local LLM server other software on the boat can call. The
plugin starts Ollama in a container (via the
[signalk-container](https://www.npmjs.com/package/signalk-container) plugin),
waits for its API to answer, pulls whatever models you've configured, and
keeps it healthy. You never have to touch docker or podman yourself.

It exists to feed **other plugins and services** that speak the
[Ollama API](https://github.com/ollama/ollama/blob/main/docs/api.md) —
[signalk-voice-llm](https://github.com/BoatHacks/signalk-voice-llm),
[signalk-ai-bridge](https://github.com/BoatHacks/signalk-ai-bridge), a
voice assistant summarizing the day's log, an alert-narration plugin, a
chatbot panel, or a script you wrote yourself. signalk-ollama does not do any
of that itself — it just makes sure a local LLM is running and has the
models you asked for.

## Requirements

- Signal K server ≥ 2.x on **Node 24+**
- The **signalk-container** plugin with a working podman or docker runtime
- RAM/disk for whatever models you configure — see "Sizing". CPU inference on
  a Raspberry Pi or small NUC is fine for small (≤ 3B) models; bigger models
  want more RAM and, ideally, a GPU (see "GPU acceleration").

## Install

Install **signalk-ollama** from the Signal K App Store (or `npm install
signalk-ollama` in your server directory), enable it in Plugin Config, and
enable the signalk-container plugin if you have not already.

## Configuration

The plugin ships a graphical configuration panel (Server → Plugin Config →
Ollama) with a live container status card, a one-click image update
check/apply, a version dropdown fed by Docker Hub, a model list editor with
per-model pull progress, and the settings below. On servers without
custom-panel support you get a plain settings form with the same options.

| Setting                   | Default                                                                                                 | Notes                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------- | ------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `models`                  | `["llama3.2:3b"]`                                                                                       | Models to pull automatically. Defaults to `llama3.2:3b` (~2.0 GB) so Ollama is usable out of the box. Re-checked on every start; already-present models are skipped. Clear the list to run a bare server — pull models yourself with `ollama pull` or another service's API calls. Ollama can't answer chat/generate requests for a model until its pull finishes — see "Pulling models". |
| `imageTag`                | `auto`                                                                                                  | `auto` runs the pinned, tested upstream release (**0.32.10**) and follows plugin updates. Ignored (a `-rocm` variant is used instead) when GPU mode is `amd`.                                                                                                                                                                                                                             |
| `port`                    | `11434`                                                                                                 | Host TCP port Ollama is published on (default `advanced.bind` is `0.0.0.0`, so this applies out of the box). Ignored if you switch `advanced.bind` to `127.0.0.1` — signalk-container then assigns a host port automatically instead.                                                                                                                                                     |
| `advanced.bind`           | `0.0.0.0`                                                                                               | `0.0.0.0` (default) publishes Ollama on all interfaces so sibling containers and other machines on the LAN can call it directly — see "Security". `127.0.0.1` restricts it to this machine only.                                                                                                                                                                                          |
| `advanced.memoryLimit`    | `4g`                                                                                                    | Hard container memory cap (swap capped to the same value). Size it to your largest model — see "Sizing".                                                                                                                                                                                                                                                                                  |
| `advanced.restartPolicy`  | `unless-stopped`                                                                                        | Container runtime restart policy.                                                                                                                                                                                                                                                                                                                                                         |
| `advanced.gpu`            | `none`                                                                                                  | `none` (CPU), `amd` (ROCm), or `nvidia` (best-effort). See "GPU acceleration".                                                                                                                                                                                                                                                                                                            |
| `mcp.enabled`             | `true`                                                                                                  | Offer tools from `mcp.connections` to the model on every chat turn (see "MCP tools in chat").                                                                                                                                                                                                                                                                                             |
| `mcp.connections`         | [signalk-mcp](https://github.com/arodus/signalk-mcp) at `http://localhost:3000/plugins/signalk-mcp/mcp` | [Model Context Protocol](https://modelcontextprotocol.io) servers (Streamable HTTP) reachable for tool calls. Add, remove, or disable connections in the config panel. Each connection takes an optional bearer `token` for servers that require one (e.g. a Signal K user token for [signalk-mcp](https://github.com/arodus/signalk-mcp)).                                               |
| `chat.useSystemPrompt`    | `true`                                                                                                  | Prepend a system prompt to `/api/chat` conversations that don't start with their own (see "System prompt").                                                                                                                                                                                                                                                                               |
| `chat.systemPrompt`       | `""`                                                                                                    | Custom system prompt. Empty uses the built-in Signal K prompt.                                                                                                                                                                                                                                                                                                                            |
| `chat.snapshot.enabled`   | `true`                                                                                                  | Read live values through MCP `get_values` before each question and hand them to the model already converted (see "Live data snapshot").                                                                                                                                                                                                                                                   |
| `chat.snapshot.paths`     | position, SOG, COG, heading, wind, depth, outside temperature and pressure, house battery SOC           | Signal K paths in the snapshot, up to 64.                                                                                                                                                                                                                                                                                                                                                 |
| `chat.snapshot.withTools` | `false`                                                                                                 | Also offer the MCP tools when a snapshot was sent. Off by default because small models call a tool on every turn when tools are offered.                                                                                                                                                                                                                                                  |
| `chat.warmup`             | `true`                                                                                                  | Pre-fill Ollama's prompt cache with the system prompt and tool list when Ollama is ready.                                                                                                                                                                                                                                                                                                 |
| `chat.keepAlive`          | `"30m"`                                                                                                 | Ollama `keep_alive` for chat requests; `"-1"` keeps the model loaded until Ollama restarts.                                                                                                                                                                                                                                                                                               |

### Sizing

Ollama models range from ~1 GB (small distilled/quantized models) to tens of
GB. As a rule of thumb, budget resident RAM roughly equal to the model's
download size, plus headroom for Signal K and everything else running on the
box. Set `advanced.memoryLimit` above that, or the container gets OOM-killed
mid-generation. On a Pi 4/5 or small NUC, stick to models in the 1B–3B range
(quantized) unless you've confirmed the latency is acceptable.

### GPU acceleration

- **`none` (default).** CPU inference. Works everywhere; slow for anything
  beyond small models.
- **`amd`.** Passes through `/dev/kfd` and `/dev/dri` and runs the image's
  `-rocm` tag variant. This works from device nodes alone — no extra host
  configuration needed beyond a ROCm-capable kernel driver.
- **`nvidia`.** Passes through the Nvidia device nodes (`/dev/nvidia0`,
  `/dev/nvidiactl`, …) and sets `NVIDIA_VISIBLE_DEVICES=all`. This is
  **best-effort**: full CUDA acceleration normally also requires the host's
  container runtime to be configured for Nvidia (the
  [nvidia-container-toolkit](https://github.com/NVIDIA/nvidia-container-toolkit)
  runtime hook, or CDI), which `signalk-container` does not yet drive itself.
  If your host already has the Nvidia runtime set up, this may be enough; if
  not, Ollama will fall back to CPU inference inside the container rather
  than failing outright. Track
  [dirkwa/signalk-container](https://github.com/dirkwa/signalk-container) for
  first-class `--gpus`/CDI support.

### Security

The Ollama API has **no authentication** — anyone who can reach the port can
use the model (and, on some builds, manage what's pulled). The default
`advanced.bind: 0.0.0.0` publishes it on every interface on the host, which
is what lets sibling containers and other boat systems call it — that's the
point of running it. If your boat's network isn't trusted (marina wifi,
guests, an exposed router), either set `advanced.bind` to `127.0.0.1` (only
Signal K's own host loopback can reach it — sibling containers on a separate
network then can't either) or firewall port 11434 at the network level.

## Pulling models

**Ollama isn't usable until at least one model finishes pulling** — the
config panel and webapp both call this out with a banner while none of your
configured models are `ready`. By default that's just `llama3.2:3b`
(~2.0 GB); the first start downloads it automatically, and both the panel
and webapp let you watch progress.

Add model names in the config panel (or the `models` array) and save —
Signal K restarts the plugin, which pulls anything not already present. Pull
progress shows in the plugin status line and per-model in the config panel;
a bad model name fails that one model without blocking the others. Add a
model later via the panel's "Add model" + "Pull now" without waiting for a
restart, or remove one you no longer want. Model sizes vary widely (roughly
1–5 GB for small/medium models, more for large ones) — check the size shown
on [ollama.com/library](https://ollama.com/library) before adding one on a
slow or metered connection.

Pulls happen over the Ollama API (`/api/pull`) — the same thing `ollama pull
<model>` does on the CLI, but driven by the plugin so it survives across
container recreates (models land in this plugin's Signal K data directory,
which is preserved across updates).

**Do the first pull of any model while you have internet** — at sea with no
connectivity, a never-downloaded model cannot load.

## Using it from other software

Once ready, Ollama is a plain HTTP API server at `http://<host>:<port>`
(normally `http://<boat-ip>:11434` — published on all interfaces by
default, see "Security"):

- **Other Signal K plugins** — [signalk-voice-llm](https://github.com/BoatHacks/signalk-voice-llm),
  [signalk-ai-bridge](https://github.com/BoatHacks/signalk-ai-bridge), or
  anything else — reach it at the host's address and port, pointing at this
  server's `/api/generate` or `/api/chat` endpoint. The default
  `advanced.bind: 0.0.0.0` is what makes this work without extra setup. Set
  `advanced.bind` to `127.0.0.1` only if nothing outside Signal K's own
  process needs it.
- **Anything else that speaks Ollama's API** — a script, a chatbot panel, or
  Home Assistant's Ollama integration — can use it the same way. Ollama has
  no built-in authentication: only expose `0.0.0.0` on trusted networks.

## MCP tools in chat

signalk-ollama can act as an [MCP](https://modelcontextprotocol.io) client
for its own chat traffic: when `mcp.enabled` is on (the default), every
`POST /api/chat` call — the playground included — offers the model tools
from the configured MCP connections, over Ollama's tool-calling API. A
tool-calling-capable model can then call them mid-conversation (e.g. read
live SignalK data) and get the result fed straight back into the same turn,
looping up to a few rounds until it answers without requesting another
call. Models without tool-calling support just ignore the tools and answer
normally.

**The default connection points at the
[signalk-mcp](https://github.com/arodus/signalk-mcp) plugin** at
`http://localhost:3000/plugins/signalk-mcp/mcp`. It runs inside the Signal K
server itself, so it is always reachable on `localhost`; change the port if
your server doesn't listen on the default `3000`.

signalk-mcp always needs a Signal K token, even when guest reads are
allowed, so the default connection answers 401 until you give it one:

1. In the Admin UI, open **Security → Users** and add a user such as
   `mcp-agent` with **Read Only** permissions.
2. On the Signal K server, as the account that runs Signal K, run
   `signalk-generate-token -u mcp-agent -e 365d -s ~/.signalk/security.json`.
3. Paste the printed token into the connection's token field in the config
   panel (or `mcp.connections[].token`) and save. Generate a new one when it
   expires.

The token is never returned by `/api/mcp/status` or written to the session
log. Any other Streamable HTTP MCP server works too, e.g.
[signalk-mcp-container](https://github.com/BoatHacks/signalk-mcp-container)
at `http://localhost:8000/mcp`.

### System prompt

Small local models read raw Signal K data badly on their own: they report
an apparent wind angle as a compass bearing, or m/s without converting to
knots. So `/api/chat` prepends a short built-in system prompt to every
conversation that doesn't start with its own `system` message. It covers
Signal K's SI units, apparent vs. true wind and the starboard-positive angle
convention, and tells the model to read live values with the MCP tools and
call `get_values` for anything missing.

Replace it with your own text under **Chat** in the config panel
(`chat.systemPrompt`), or turn it off (`chat.useSystemPrompt: false`). Keep
it short, since it is sent on every turn next to the MCP tool descriptions
and the default model has a 4096-token context. A 3B model still makes
mistakes with it; a 7-8B tool-calling model such as `qwen2.5:7b` follows it
much better if your hardware has the memory.

### Live data snapshot

Before each chat turn the plugin reads `chat.snapshot.paths` itself, with
the `get_values` tool of whichever MCP connection offers it (signalk-mcp
does). It converts the values to knots, degrees (bearings 0-360°, wind
angles as "93° starboard"), °C, hPa and percent, and puts them in front of
the latest user message:

```
Current boat data, read just now and already converted (...):
- environment.wind.speedApparent: 4.1 kn
- environment.wind.angleApparent: 93° starboard
- environment.wind.directionTrue: 326°

Question: what's the wind?
```

Most questions about the boat then need no tool call, which is where small
models fail most. Unavailable paths are left out and old ones are marked
stale. The interaction log and session log keep the question as asked, and
the session log shows the snapshot that was sent. Without a `get_values`
tool the snapshot is skipped and the model gets the tools as usual.

When a snapshot was sent, the model is **not** offered the MCP tools unless
`chat.snapshot.withTools` is on. llama3.2's chat template tells the model to
"respond with a JSON for a function call" whenever tools are present, and
llama3.2:3b then calls a tool on every question, even when the snapshot
already holds the answer. Without tools it answers directly from the
snapshot. Turn `withTools` on for a larger model that should look up
anything the snapshot doesn't cover.

### Prompt cache warm-up

Ollama reuses the processed tokens of the previous prompt as long as the
model stays loaded and the new prompt starts with exactly the same text.
The system prompt (plus the MCP tool list, when tools are offered) is the
same on every request, so when Ollama is ready the plugin sends exactly that
start once with a one-token reply (`chat.warmup`) and keeps the model loaded
for `chat.keepAlive`. On a Raspberry Pi running llama3.2:3b, a fresh
~550-token prompt took about 7 s to process and the same prompt with its
start cached under 1 s. The tool list is always assembled in
connection order, and the snapshot goes into the user message rather than
the system prompt, so neither breaks that shared start. Ollama keeps one
cache per model by default, so another program sending the same model a
different prompt replaces it.

Manage connections from the config panel's **MCP tool connections**
section: toggle MCP on/off, add/remove/enable/disable Streamable HTTP
servers, and "Test connections" to see each one's reachable tool count (or
error) before saving. In the playground, tool calls and their results show
up inline as 🔧 lines in the transcript so you can see what the model
asked for.

## The webapp

Besides the plugin config panel, signalk-ollama ships a standalone webapp —
find it under Server → Webapps → **Ollama** (or the App Store's webapps
list). Two views:

- **Status** — the same container/model state as the config panel's status
  card, in a dedicated dashboard, polled every 5s.
- **Playground** — pick a ready model, chat with it, watch the response
  stream token by token. Below the chat, **recent interactions** lists past
  exchanges from this server session (model, prompt, response, duration) —
  kept in memory only, cleared on a server restart, not written to disk.

The playground talks to Ollama through the plugin's own backend
(`POST /api/chat`, proxying to Ollama's `/api/chat`) rather than the browser
calling Ollama directly — Ollama has no CORS allowlist for the Admin UI's
origin, so a direct browser call would likely be blocked, and proxying
through the backend is what makes the interaction log possible at all.

## Development

```bash
npm install
npm test          # typecheck (source + tests), then vitest (fully mocked — no containers needed)
npm run build     # tsc → dist/, webpack → public/ (config panel)
npm run format    # prettier --write + eslint --fix
npm run ci-lint   # eslint + prettier --check (what CI runs)
```

## License

Apache-2.0
