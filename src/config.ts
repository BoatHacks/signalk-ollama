/**
 * signalk-ollama configuration: JSON schema, defaults, and the pure
 * settings → ContainerConfig mapping consumed by signalk-container-helper.
 */

import type { ContainerConfig } from "signalk-container-helper";
import {
  DEFAULT_SNAPSHOT_PATHS,
  MAX_SNAPSHOT_PATHS,
  isValidSnapshotPath,
} from "./snapshot.js";

export const PLUGIN_ID = "signalk-ollama";
export const PLUGIN_NAME = "Ollama";
/** Unprefixed container name; runs as `sk-ollama` on the host runtime. */
export const CONTAINER_NAME = "ollama";
export const IMAGE = "ollama/ollama";
/** Pinned, tested upstream release; `imageTag: "auto"` resolves to this. */
export const PINNED_TAG = "0.32.10";
export const DEFAULT_PORT = 11434;

export type GpuMode = "none" | "amd" | "nvidia";

export interface AdvancedSettings {
  /**
   * "127.0.0.1": Signal K-only networking via signalkAccessiblePorts.
   * "0.0.0.0": publish the port on all interfaces so other machines (or
   * sibling containers not on the Signal K bridge network) can reach it.
   */
  bind: "127.0.0.1" | "0.0.0.0";
  memoryLimit: string;
  restartPolicy: "no" | "unless-stopped" | "always";
  /**
   * Best-effort GPU passthrough. "amd" bind-mounts the ROCm device nodes and
   * runs the image's `-rocm` tag variant — this works from device nodes
   * alone. "nvidia" bind-mounts the Nvidia device nodes, but full CUDA
   * acceleration normally also needs the host's container runtime configured
   * with the nvidia-container-toolkit (CDI or the `--gpus` runtime hook),
   * which signalk-container does not currently expose — see the README.
   */
  gpu: GpuMode;
}

/** One MCP server the chat tool-calling loop can offer tools from. */
export interface McpConnectionSettings {
  name: string;
  /** Streamable HTTP endpoint, e.g. "http://localhost:3000/plugins/signalk-mcp/mcp". */
  url: string;
  enabled: boolean;
  /**
   * Optional bearer token, sent as `Authorization: Bearer <token>` on every
   * request to this connection — e.g. a Signal K user token for servers like
   * signalk-mcp that always require one. Omitted when not set.
   */
  token?: string;
}

export interface McpSettings {
  enabled: boolean;
  connections: McpConnectionSettings[];
}

export interface SnapshotSettings {
  /** Read live values through MCP before each chat turn and hand them to the model. */
  enabled: boolean;
  /** Signal K paths read with the MCP server's get_values tool. */
  paths: string[];
  /** Also offer the MCP tools when a snapshot was sent (off: small models misuse them). */
  withTools: boolean;
}

export interface ChatSettings {
  /** Prepend a system prompt to chats that don't bring their own. */
  useSystemPrompt: boolean;
  /** Custom system prompt; empty means DEFAULT_SYSTEM_PROMPT. */
  systemPrompt: string;
  snapshot: SnapshotSettings;
  /** Pre-fill Ollama's prompt cache with the system prompt and tools at start. */
  warmup: boolean;
  /** Ollama keep_alive for chat requests, e.g. "30m"; "-1" keeps the model loaded. */
  keepAlive: string;
}

export const DEFAULT_KEEP_ALIVE = "30m";

/** Ollama durations: "30m", "24h", "90s", "-1" (forever), "0" (unload). */
export function isValidKeepAlive(value: unknown): value is string {
  return (
    typeof value === "string" && /^-?\d+(\.\d+)?(ms|s|m|h)?$/.test(value.trim())
  );
}

export interface OllamaSettings {
  imageTag: string;
  /** Models to pull automatically once the server answers, e.g. "llama3.2:3b". */
  models: string[];
  port: number;
  advanced: AdvancedSettings;
  mcp: McpSettings;
  chat: ChatSettings;
}

/** ~2.0 GB download — small enough to be a sane out-of-the-box default. */
export const DEFAULT_MODEL = "llama3.2:3b";

/**
 * The signalk-mcp plugin's endpoint on a Signal K server at its default port
 * (3000). It runs inside the server itself, so it is always reachable on
 * localhost; change the port if your server listens elsewhere.
 */
export const DEFAULT_MCP_CONNECTION_NAME = "signalk-mcp";
export const DEFAULT_MCP_URL = "http://localhost:3000/plugins/signalk-mcp/mcp";
/**
 * Built-in system prompt for /api/chat. Small local models read Signal K's SI
 * units and wind angles badly without it (e.g. an apparent wind angle
 * reported as a compass bearing, m/s never converted to knots). Kept short:
 * it is sent on every turn next to the MCP tool schemas, and the default
 * model's context is only 4096 tokens.
 */
export const DEFAULT_SYSTEM_PROMPT =
  "You are the assistant on a sailing boat, answering questions about the boat from its live Signal K data. Use the tools to read current values instead of guessing. If the first tool result is incomplete, call get_values with a list of the missing paths. Only read data unless the user clearly asks you to change something.\n" +
  "\n" +
  "Signal K values are in SI units. Convert them in your answer:\n" +
  "- Speeds are m/s. Give knots (1 m/s = 1.944 kn).\n" +
  "- Angles are radians. Give degrees (1 rad = 57.3°).\n" +
  "- Temperatures are kelvin. Give °C (subtract 273.15).\n" +
  "- Pressures are pascals. Give hPa (divide by 100).\n" +
  "- Ratios such as battery state of charge are 0 to 1. Give percent.\n" +
  "\n" +
  "Wind:\n" +
  "- environment.wind.angleApparent and angleTrueWater are measured from the bow, -180° to +180°. Positive means the wind comes from starboard, negative from port. They are not compass bearings.\n" +
  "- environment.wind.directionTrue and directionMagnetic are compass bearings the wind blows from, 0° to 360° (0° north, 90° east, 180° south, 270° west).\n" +
  "- environment.wind.speedApparent is the wind felt on board. speedTrue and speedOverGround are true wind speeds.\n" +
  "Say which kind of wind you are reporting. If only apparent wind is available, say so.\n" +
  "\n" +
  "Answer in plain sentences, never as JSON or tool-call text. Keep answers short and practical, like a crew member reporting to the skipper. If a value is missing or stale, say so instead of inventing one.";

/**
 * The system prompt a chat gets, or null for none: the custom prompt if set,
 * else the built-in one, unless turned off.
 */
export function effectiveSystemPrompt(chat: ChatSettings): string | null {
  if (!chat.useSystemPrompt) return null;
  return chat.systemPrompt.trim() !== ""
    ? chat.systemPrompt.trim()
    : DEFAULT_SYSTEM_PROMPT;
}

/** How to get the token signalk-mcp always requires, shown in the config UI. */
export const MCP_TOKEN_HINT =
  "signalk-mcp always needs a Signal K token, even when guest reads are " +
  "allowed. Add a user with Read Only permissions under Security > Users " +
  "in the Admin UI (e.g. mcp-agent), then on the Signal K server run " +
  "`signalk-generate-token -u mcp-agent -e 365d -s ~/.signalk/security.json` " +
  "as the account that runs Signal K, and paste the printed token here. " +
  "Generate a new one when it expires.";

export function defaultSettings(): OllamaSettings {
  return {
    imageTag: "auto",
    models: [DEFAULT_MODEL],
    port: DEFAULT_PORT,
    advanced: {
      // 0.0.0.0 by default: Ollama exists to be called by other plugins
      // (signalk-voice-llm, signalk-ai-bridge) and services on the boat,
      // not just Signal K itself — loopback-only networking would make it
      // unreachable for its actual purpose out of the box.
      bind: "0.0.0.0",
      memoryLimit: "4g",
      restartPolicy: "unless-stopped",
      gpu: "none",
    },
    mcp: {
      enabled: true,
      // The signalk-mcp plugin by default: install and enable it, and set a
      // token (see MCP_TOKEN_HINT), to give chat models live SignalK data.
      connections: [
        {
          name: DEFAULT_MCP_CONNECTION_NAME,
          url: DEFAULT_MCP_URL,
          enabled: true,
        },
      ],
    },
    chat: {
      useSystemPrompt: true,
      systemPrompt: "",
      snapshot: {
        enabled: true,
        paths: [...DEFAULT_SNAPSHOT_PATHS],
        withTools: false,
      },
      warmup: true,
      keepAlive: DEFAULT_KEEP_ALIVE,
    },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** True for a non-empty, plausible Ollama model reference (no whitespace). */
export function isValidModelName(name: unknown): name is string {
  return (
    typeof name === "string" &&
    name.trim().length > 0 &&
    !/\s/.test(name.trim())
  );
}

function sanitizeModels(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const models: string[] = [];
  for (const entry of raw) {
    if (!isValidModelName(entry)) continue;
    const trimmed = entry.trim();
    if (seen.has(trimmed)) continue;
    seen.add(trimmed);
    models.push(trimmed);
  }
  return models;
}

/** True for a non-empty http(s) URL — the only shape a Streamable HTTP MCP endpoint can be. */
export function isValidMcpUrl(value: unknown): value is string {
  if (typeof value !== "string" || value.trim() === "") return false;
  try {
    const parsed = new URL(value.trim());
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function sanitizeSnapshotPaths(raw: unknown[]): string[] {
  const seen = new Set<string>();
  const paths: string[] = [];
  for (const entry of raw) {
    if (!isValidSnapshotPath(entry)) continue;
    const path = entry.trim();
    if (seen.has(path)) continue;
    seen.add(path);
    paths.push(path);
    if (paths.length >= MAX_SNAPSHOT_PATHS) break;
  }
  return paths;
}

function sanitizeMcpConnections(raw: unknown): McpConnectionSettings[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const connections: McpConnectionSettings[] = [];
  for (const entry of raw) {
    if (!isRecord(entry) || !isValidMcpUrl(entry.url)) continue;
    const url = entry.url.trim();
    if (seen.has(url)) continue;
    seen.add(url);
    const name =
      typeof entry.name === "string" && entry.name.trim() !== ""
        ? entry.name.trim()
        : url;
    const token =
      typeof entry.token === "string" && entry.token.trim() !== ""
        ? entry.token.trim()
        : undefined;
    connections.push({
      name,
      url,
      enabled: entry.enabled !== false,
      ...(token !== undefined ? { token } : {}),
    });
  }
  return connections;
}

/**
 * Merge raw plugin config over the defaults. Signal K does NOT seed schema
 * defaults into saved configurations, and hand-edited config files can hold
 * anything — every field is validated and falls back to its default.
 */
export function applyDefaults(raw: unknown): OllamaSettings {
  const defaults = defaultSettings();
  if (!isRecord(raw)) return defaults;
  const adv = isRecord(raw.advanced) ? raw.advanced : {};

  const imageTag =
    typeof raw.imageTag === "string" && raw.imageTag.trim() !== ""
      ? raw.imageTag.trim()
      : defaults.imageTag;
  const port =
    typeof raw.port === "number" &&
    Number.isInteger(raw.port) &&
    raw.port > 0 &&
    raw.port <= 65535
      ? raw.port
      : defaults.port;
  const bind =
    adv.bind === "0.0.0.0" || adv.bind === "127.0.0.1"
      ? adv.bind
      : defaults.advanced.bind;
  const memoryLimit =
    typeof adv.memoryLimit === "string" && adv.memoryLimit.trim() !== ""
      ? adv.memoryLimit.trim()
      : defaults.advanced.memoryLimit;
  const restartPolicy =
    adv.restartPolicy === "no" ||
    adv.restartPolicy === "always" ||
    adv.restartPolicy === "unless-stopped"
      ? adv.restartPolicy
      : defaults.advanced.restartPolicy;
  const gpu =
    adv.gpu === "amd" || adv.gpu === "nvidia" ? adv.gpu : defaults.advanced.gpu;

  const chatRaw = isRecord(raw.chat) ? raw.chat : {};
  const snapRaw = isRecord(chatRaw.snapshot) ? chatRaw.snapshot : {};
  const chat: ChatSettings = {
    snapshot: {
      enabled:
        typeof snapRaw.enabled === "boolean"
          ? snapRaw.enabled
          : defaults.chat.snapshot.enabled,
      paths: Array.isArray(snapRaw.paths)
        ? sanitizeSnapshotPaths(snapRaw.paths)
        : defaults.chat.snapshot.paths,
      withTools:
        typeof snapRaw.withTools === "boolean"
          ? snapRaw.withTools
          : defaults.chat.snapshot.withTools,
    },
    warmup:
      typeof chatRaw.warmup === "boolean"
        ? chatRaw.warmup
        : defaults.chat.warmup,
    keepAlive: isValidKeepAlive(chatRaw.keepAlive)
      ? chatRaw.keepAlive.trim()
      : defaults.chat.keepAlive,
    useSystemPrompt:
      typeof chatRaw.useSystemPrompt === "boolean"
        ? chatRaw.useSystemPrompt
        : defaults.chat.useSystemPrompt,
    systemPrompt:
      typeof chatRaw.systemPrompt === "string"
        ? chatRaw.systemPrompt.trim()
        : defaults.chat.systemPrompt,
  };

  const mcpRaw = isRecord(raw.mcp) ? raw.mcp : {};
  const mcpEnabled =
    typeof mcpRaw.enabled === "boolean" ? mcpRaw.enabled : defaults.mcp.enabled;
  const mcpConnections = Array.isArray(mcpRaw.connections)
    ? sanitizeMcpConnections(mcpRaw.connections)
    : defaults.mcp.connections;

  return {
    imageTag,
    models: Array.isArray(raw.models)
      ? sanitizeModels(raw.models)
      : defaults.models,
    port,
    advanced: { bind, memoryLimit, restartPolicy, gpu },
    mcp: { enabled: mcpEnabled, connections: mcpConnections },
    chat,
  };
}

/**
 * Maps the user-facing tag to the tag actually pulled: "auto" → pinned
 * release, then a GPU-mode suffix. NEVER settings-independent — the caller
 * closes over the live settings so switching GPU mode is picked up on the
 * next start/update without needing a distinct "tag" field per mode.
 */
export function resolveTag(requested: string, gpu: GpuMode): string {
  const base = requested === "auto" ? PINNED_TAG : requested;
  if (gpu !== "amd") return base;
  return base.endsWith("-rocm") ? base : `${base}-rocm`;
}

/** True for plain numeric semver tags like "0.32.10" (update-check filter). */
export function isSemverTag(tag: string): boolean {
  return /^\d+\.\d+\.\d+$/.test(tag);
}

const AMD_GPU_DEVICES = ["/dev/kfd", "/dev/dri"];
const AMD_GPU_GROUPS = ["video", "render"];
const NVIDIA_GPU_DEVICES = [
  "/dev/nvidia0",
  "/dev/nvidiactl",
  "/dev/nvidia-uvm",
  "/dev/nvidia-uvm-tools",
  "/dev/nvidia-modeset",
];

/**
 * Pure, deterministic settings → ContainerConfig mapping. Called on every
 * start/update; every field is always present and stable so
 * signalk-container's drift detection never recreate-loops.
 *
 * Networking: by default the API port is declared via
 * `signalkAccessiblePorts` (published on host loopback on bare metal; wired
 * to the right network on containerized Signal K). `bind: "0.0.0.0"`
 * switches to an explicit all-interfaces port publish — for sibling
 * containers (Whisper, Wyoming, Piper) that need to reach Ollama directly
 * rather than through Signal K, or for sharing it on the LAN. The two
 * mechanisms must never be combined on the same port.
 */
export function buildContainerConfig(
  settings: OllamaSettings,
  tag: string,
): ContainerConfig {
  const config: ContainerConfig = {
    image: IMAGE,
    tag,
    // Pulled models land in /root/.ollama; mounting the plugin's Signal K
    // data dir there makes them survive container recreation (offline-first
    // — a boat should not have to re-download a 4 GB model after an update).
    signalkDataMount: "/root/.ollama",
    restart: settings.advanced.restartPolicy,
    resources: {
      memory: settings.advanced.memoryLimit,
      memorySwap: settings.advanced.memoryLimit,
    },
  };
  if (settings.advanced.bind === "0.0.0.0") {
    config.ports = { [String(DEFAULT_PORT)]: `0.0.0.0:${settings.port}` };
  } else {
    config.signalkAccessiblePorts = [DEFAULT_PORT];
  }
  if (settings.advanced.gpu === "amd") {
    config.devices = [...AMD_GPU_DEVICES];
    config.groupAdd = [...AMD_GPU_GROUPS];
  } else if (settings.advanced.gpu === "nvidia") {
    config.devices = [...NVIDIA_GPU_DEVICES];
    config.env = {
      NVIDIA_VISIBLE_DEVICES: "all",
      NVIDIA_DRIVER_CAPABILITIES: "compute,utility",
    };
  }
  return config;
}

export const CONFIG_SCHEMA = {
  type: "object",
  properties: {
    models: {
      type: "array",
      title: "Models to pull",
      items: { type: "string" },
      default: [DEFAULT_MODEL],
      description:
        `Ollama models to download and keep ready. Defaults to ${DEFAULT_MODEL} ` +
        "(~2.0 GB download) so Ollama is usable out of the box; add others " +
        "(e.g. qwen2.5:7b, ~4.7 GB) or clear the list to run a bare server " +
        "and pull models yourself instead (ollama pull, or another " +
        "service's API calls). Ollama cannot answer chat/generate requests " +
        "for a model until its pull finishes — watch the status above or " +
        'use "Pull now". Browse models and their sizes at ' +
        "https://ollama.com/library.",
    },
    imageTag: {
      type: "string",
      title: "Image tag",
      default: "auto",
      description:
        `Docker image tag for ${IMAGE}. 'auto' runs the pinned, tested ` +
        `release (${PINNED_TAG}) and follows this plugin's updates. Set an ` +
        "explicit tag only if you need to pin a different upstream " +
        "version. Ignored (a -rocm variant is used instead) when GPU mode " +
        "is set to amd.",
    },
    port: {
      type: "number",
      title: "Host port",
      default: DEFAULT_PORT,
      description:
        "Host TCP port for the Ollama API — only used with 'Bind address' " +
        "0.0.0.0, where the service is published on exactly this port. " +
        "With the default loopback networking this setting is ignored: " +
        "signalk-container assigns the host port automatically (normally " +
        "11434, the next free port if that is taken).",
    },
    advanced: {
      type: "object",
      title: "Advanced",
      properties: {
        bind: {
          type: "string",
          title: "Bind address",
          enum: ["127.0.0.1", "0.0.0.0"],
          default: "0.0.0.0",
          description:
            "0.0.0.0 (default) publishes Ollama on all interfaces so " +
            "other plugins (signalk-voice-llm, signalk-ai-bridge) and " +
            "other machines on the LAN can call it directly — the reason " +
            "this plugin exists. 127.0.0.1 restricts it to this machine " +
            "only. The Ollama API has no authentication: " +
            "only run it on trusted networks.",
        },
        memoryLimit: {
          type: "string",
          title: "Memory limit",
          default: "4g",
          description:
            "Hard container memory cap (docker syntax, e.g. 4g, 8192m). " +
            "Swap is capped to the same value. Size it to the largest " +
            "model you plan to run — a model that does not fit gets OOM " +
            "killed mid-generation.",
        },
        restartPolicy: {
          type: "string",
          title: "Restart policy",
          enum: ["no", "unless-stopped", "always"],
          default: "unless-stopped",
          description: "Container runtime restart policy.",
        },
        gpu: {
          type: "string",
          title: "GPU acceleration",
          enum: ["none", "amd", "nvidia"],
          default: "none",
          description:
            "'none' (default): CPU inference — fine for small models on a " +
            "Pi/NUC. 'amd': passes through /dev/kfd and /dev/dri and runs " +
            "the -rocm image variant (works from device nodes alone). " +
            "'nvidia': passes through the Nvidia device nodes, but full " +
            "CUDA acceleration usually also needs the host's container " +
            "runtime configured for Nvidia (nvidia-container-toolkit / " +
            "CDI) — signalk-container does not yet drive that itself, so " +
            "this is best-effort. See the README before relying on it.",
        },
      },
    },
    mcp: {
      type: "object",
      title: "MCP tool connections",
      properties: {
        enabled: {
          type: "boolean",
          title: "Enable MCP tools in chat",
          default: true,
          description:
            "When on, the playground (and any other caller of /api/chat) " +
            "offers the tools from the connections below to the model via " +
            "Ollama's tool-calling API, so it can call them mid-conversation " +
            "(e.g. read live SignalK data through the signalk-mcp plugin). " +
            "Only tool-calling-capable models actually use them; others " +
            "just ignore the tools.",
        },
        connections: {
          type: "array",
          title: "MCP servers",
          items: {
            type: "object",
            properties: {
              name: { type: "string", title: "Name" },
              url: { type: "string", title: "Streamable HTTP URL" },
              enabled: { type: "boolean", title: "Enabled", default: true },
              token: {
                type: "string",
                title: "Bearer token (optional)",
                description:
                  "Sent as an Authorization: Bearer header, for servers " +
                  "that require one. Leave empty for none. " +
                  MCP_TOKEN_HINT,
              },
            },
          },
          default: [
            {
              name: DEFAULT_MCP_CONNECTION_NAME,
              url: DEFAULT_MCP_URL,
              enabled: true,
            },
          ],
          description:
            "Model Context Protocol servers reachable over Streamable " +
            "HTTP. Defaults to the signalk-mcp plugin on this Signal K " +
            `server at ${DEFAULT_MCP_URL} (change the port if your server ` +
            "doesn't listen on 3000). Install and enable that plugin and set " +
            "a token on the connection to give models live SignalK data. " +
            "Add more MCP servers here if you run others.",
        },
      },
    },
    chat: {
      type: "object",
      title: "Chat",
      properties: {
        useSystemPrompt: {
          type: "boolean",
          title: "Use a system prompt",
          default: true,
          description:
            "Prepend a system prompt to /api/chat conversations that don't " +
            "start with their own. The built-in one teaches the model Signal " +
            "K's SI units and wind conventions, and to read live values with " +
            "the MCP tools.",
        },
        systemPrompt: {
          type: "string",
          title: "Custom system prompt",
          default: "",
          description:
            "Leave empty to use the built-in Signal K prompt. Keep it short: " +
            "it is sent on every turn, next to the MCP tool descriptions.",
        },
        snapshot: {
          type: "object",
          title: "Live data snapshot",
          properties: {
            enabled: {
              type: "boolean",
              title: "Send a live data snapshot with each question",
              default: true,
              description:
                "Before each chat turn, read the paths below through an MCP " +
                "server's get_values tool (signalk-mcp has one) and give the " +
                "model the values already converted to knots, degrees, °C " +
                "and so on. Small models then answer most questions about " +
                "the boat without a tool call.",
            },
            paths: {
              type: "array",
              title: "Signal K paths",
              items: { type: "string" },
              default: [...DEFAULT_SNAPSHOT_PATHS],
              description: `Up to ${MAX_SNAPSHOT_PATHS} paths. Unavailable ones are left out.`,
            },
            withTools: {
              type: "boolean",
              title: "Also offer MCP tools with a snapshot",
              default: false,
              description:
                "Off: when a snapshot was sent, the model answers from it " +
                "without tools. Small models such as llama3.2:3b otherwise " +
                "call a tool on every turn, even when the snapshot already " +
                "has the answer. Turn on for a larger model that should look " +
                "up anything the snapshot doesn't cover.",
            },
          },
        },
        warmup: {
          type: "boolean",
          title: "Warm up the prompt cache",
          default: true,
          description:
            "When Ollama is ready, process the system prompt and MCP tool " +
            "descriptions once, so the first question doesn't pay for them. " +
            "Ollama reuses that work while the prompt starts the same way " +
            "and the model stays loaded.",
        },
        keepAlive: {
          type: "string",
          title: "Keep model loaded for",
          default: DEFAULT_KEEP_ALIVE,
          description:
            'Ollama keep_alive for chat requests, e.g. "30m" or "24h"; ' +
            '"-1" keeps the model (and its prompt cache) loaded until Ollama ' +
            "restarts. The model's memory stays in use for that long.",
        },
      },
    },
  },
} as const;

export const UI_SCHEMA = {
  chat: {
    systemPrompt: { "ui:widget": "textarea" },
  },
  models: {
    "ui:options": { orderable: false },
  },
  mcp: {
    connections: {
      "ui:options": { orderable: false },
      items: {
        token: { "ui:widget": "password" },
      },
    },
  },
} as const;
