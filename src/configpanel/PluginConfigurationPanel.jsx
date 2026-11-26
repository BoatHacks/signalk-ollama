/**
 * Custom plugin-config panel for the Signal K Admin UI, built on the shared
 * signalk-container-helper/ui building blocks. Replaces the JSON-schema
 * auto-form (which remains the fallback on servers without panel support):
 * live container status card, image update check/apply, a Docker Hub
 * version dropdown fed by /api/versions, a model list editor with per-model
 * pull progress, and the port/advanced settings.
 *
 * Loaded as a webpack Module Federation remote; `react` resolves to the
 * Admin UI's shared singleton. The defaults mirror ../config.ts — the panel
 * bundle cannot import the Node-only server code.
 */

import React, { useState } from "react";
import {
  panelStyles as S,
  stateColors,
  SectionTitle,
  StatusCard,
  FieldRow,
  VersionSelect,
  UpdateControls,
  CollapsibleSection,
  ActionStatus,
  Button,
  useStatusPoll,
  useVersions,
} from "signalk-container-helper/ui";

const BASE = "/plugins/signalk-ollama";
const IMAGE = "ollama/ollama";
const DEFAULT_PORT = 11434;

/** Mirrors defaultSettings() in ../config.ts. */
const MCP_TOKEN_HINT =
  "Getting a token for signalk-mcp: it always needs one, even when guest " +
  "reads are allowed. Add a user with Read Only permissions under " +
  "Security > Users (e.g. mcp-agent), then on the Signal K server run " +
  "`signalk-generate-token -u mcp-agent -e 365d -s ~/.signalk/security.json` " +
  "as the account that runs Signal K, and paste the printed token into the " +
  "connection's token field. A 401 error from Test connections means the " +
  "token is missing or expired.";

const DEFAULTS = {
  imageTag: "auto",
  models: ["llama3.2:3b"],
  bind: "0.0.0.0",
  memoryLimit: "4g",
  restartPolicy: "unless-stopped",
  gpu: "none",
  mcpEnabled: true,
  mcpConnections: [
    {
      name: "signalk-mcp",
      url: "http://localhost:3000/plugins/signalk-mcp/mcp",
      enabled: true,
    },
  ],
};
/** ~2.0 GB download — shown so users know what they're about to pull. */
const DEFAULT_MODEL_SIZE = "~2.0 GB";

function modelStatusLabel(state) {
  if (!state) return "not pulled";
  if (state.status === "ready") return "ready";
  if (state.status === "error") return `error: ${state.error ?? "unknown"}`;
  if (state.status === "pulling") {
    const pct = typeof state.percent === "number" ? ` ${state.percent}%` : "";
    return `pulling${pct}${state.message ? ` — ${state.message}` : ""}`;
  }
  return "pending";
}

function modelStatusColor(state) {
  if (!state) return undefined;
  if (state.status === "ready") return stateColors.ok;
  if (state.status === "error") return stateColors.error;
  if (state.status === "pulling") return stateColors.warn;
  return undefined;
}

export default function PluginConfigurationPanel({ configuration, save }) {
  const cfg = configuration || {};
  const adv = cfg.advanced || {};

  const [models, setModels] = useState(
    Array.isArray(cfg.models) ? cfg.models : DEFAULTS.models,
  );
  const [newModel, setNewModel] = useState("");
  const [imageTag, setImageTag] = useState(cfg.imageTag || DEFAULTS.imageTag);
  const [port, setPort] = useState(String(cfg.port ?? DEFAULT_PORT));
  const [bind, setBind] = useState(
    adv.bind === "0.0.0.0" ? "0.0.0.0" : DEFAULTS.bind,
  );
  const [memoryLimit, setMemoryLimit] = useState(
    adv.memoryLimit || DEFAULTS.memoryLimit,
  );
  const [restartPolicy, setRestartPolicy] = useState(
    adv.restartPolicy || DEFAULTS.restartPolicy,
  );
  const [gpu, setGpu] = useState(adv.gpu || DEFAULTS.gpu);
  const [saved, setSaved] = useState("");
  const [pulling, setPulling] = useState("");

  const mcp = cfg.mcp || {};
  const [mcpEnabled, setMcpEnabled] = useState(
    mcp.enabled !== undefined ? mcp.enabled : DEFAULTS.mcpEnabled,
  );
  const [mcpConnections, setMcpConnections] = useState(
    Array.isArray(mcp.connections) ? mcp.connections : DEFAULTS.mcpConnections,
  );
  const [newMcpName, setNewMcpName] = useState("");
  const [newMcpUrl, setNewMcpUrl] = useState("");
  const [newMcpToken, setNewMcpToken] = useState("");
  const [mcpTesting, setMcpTesting] = useState(false);
  const [mcpTestResults, setMcpTestResults] = useState(null);

  const chat = cfg.chat || {};
  const [useSystemPrompt, setUseSystemPrompt] = useState(
    chat.useSystemPrompt !== undefined ? chat.useSystemPrompt : true,
  );
  const [systemPrompt, setSystemPrompt] = useState(chat.systemPrompt || "");
  const snap = chat.snapshot || {};
  const [snapshotEnabled, setSnapshotEnabled] = useState(
    snap.enabled !== undefined ? snap.enabled : true,
  );
  // One path per line; empty keeps the plugin's default path list.
  const [snapshotPaths, setSnapshotPaths] = useState(
    Array.isArray(snap.paths) ? snap.paths.join("\n") : "",
  );
  const [snapshotWithTools, setSnapshotWithTools] = useState(
    snap.withTools === true,
  );
  const [warmup, setWarmup] = useState(
    chat.warmup !== undefined ? chat.warmup : true,
  );
  const [keepAlive, setKeepAlive] = useState(chat.keepAlive || "30m");

  const { status, loading, refresh } = useStatusPoll(`${BASE}/api/status`, {
    fallback: { status: "not_running" },
  });
  const versions = useVersions(`${BASE}/api/versions`);

  const st =
    status && typeof status.status === "string" ? status.status : "not_running";
  const state = st === "ready" ? "ok" : st === "starting" ? "warn" : "error";
  const meta = loading
    ? "Checking..."
    : st === "ready"
      ? `${IMAGE}:${status.tag} at ${status.uri}`
      : st === "starting"
        ? "Starting..."
        : st === "error"
          ? `Not answering${status && status.uri ? ` at ${status.uri}` : ""}`
          : "Not running";

  const modelStates = (status && status.models) || {};

  const addModel = () => {
    const name = newModel.trim();
    if (name === "" || models.includes(name)) return;
    setModels([...models, name]);
    setNewModel("");
  };

  const removeModel = (name) => {
    setModels(models.filter((m) => m !== name));
  };

  const pullNow = async (name) => {
    setPulling(name);
    try {
      const res = await fetch(`${BASE}/api/models/pull`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ model: name }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `HTTP ${res.status}`);
      }
      void refresh();
    } catch {
      // Surfaced via the model's own status on the next poll; nothing more
      // to do here than stop the busy spinner.
    } finally {
      setPulling("");
    }
  };

  const addMcpConnection = () => {
    const name = newMcpName.trim();
    const url = newMcpUrl.trim();
    const token = newMcpToken.trim();
    if (url === "" || mcpConnections.some((c) => c.url === url)) return;
    setMcpConnections([
      ...mcpConnections,
      { name: name || url, url, enabled: true, ...(token ? { token } : {}) },
    ]);
    setNewMcpName("");
    setNewMcpUrl("");
    setNewMcpToken("");
  };

  const setMcpConnectionToken = (url, value) => {
    setMcpConnections(
      mcpConnections.map((c) => {
        if (c.url !== url) return c;
        const next = { ...c };
        if (value.trim()) next.token = value.trim();
        else delete next.token;
        return next;
      }),
    );
  };

  const removeMcpConnection = (url) => {
    setMcpConnections(mcpConnections.filter((c) => c.url !== url));
  };

  const toggleMcpConnection = (url) => {
    setMcpConnections(
      mcpConnections.map((c) =>
        c.url === url ? { ...c, enabled: !c.enabled } : c,
      ),
    );
  };

  const testMcpConnections = async () => {
    setMcpTesting(true);
    setMcpTestResults(null);
    try {
      const res = await fetch(`${BASE}/api/mcp/status`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setMcpTestResults(data.connections || []);
    } catch (err) {
      setMcpTestResults({ error: err.message || String(err) });
    } finally {
      setMcpTesting(false);
    }
  };

  const doSave = () => {
    const portNumber = Number(port);
    save({
      ...cfg,
      models,
      imageTag,
      port:
        port !== "" && Number.isFinite(portNumber) ? portNumber : DEFAULT_PORT,
      advanced: { bind, memoryLimit, restartPolicy, gpu },
      mcp: { enabled: mcpEnabled, connections: mcpConnections },
      chat: {
        useSystemPrompt,
        systemPrompt: systemPrompt.trim(),
        snapshot: {
          enabled: snapshotEnabled,
          withTools: snapshotWithTools,
          ...(snapshotPaths.trim() !== ""
            ? {
                paths: snapshotPaths
                  .split("\n")
                  .map((p) => p.trim())
                  .filter((p) => p !== ""),
              }
            : {}),
        },
        warmup,
        keepAlive: keepAlive.trim() || "30m",
      },
    });
    setSaved("Saved. Signal K restarts the plugin with the new configuration.");
  };

  return (
    <div style={S.root}>
      <SectionTitle>Ollama status</SectionTitle>
      <StatusCard
        icon="O"
        iconBackground={st === "ready" ? "#0ea5e9" : undefined}
        title="Ollama"
        meta={meta}
        state={state}
        stateTitle={st}
      />

      {st !== "not_running" && st !== "stopped" && (
        <UpdateControls
          checkUrl={`${BASE}/api/update/check`}
          applyUrl={`${BASE}/api/update/apply`}
          tag={imageTag}
          onApplied={() => void refresh()}
        />
      )}

      <SectionTitle>Models</SectionTitle>
      {models.length === 0 && (
        <div style={S.hint}>
          No models configured — Ollama runs bare and other services can
          pull/use models via its API directly.
        </div>
      )}
      {models.length > 0 &&
        !models.some((name) => modelStates[name]?.status === "ready") && (
          <div style={{ ...S.hint, color: stateColors.warn }}>
            Ollama is not usable yet — no model has finished pulling. Models
            download automatically on start, or click "Pull now" below to start
            immediately. The default model, llama3.2:3b, is a{" "}
            {DEFAULT_MODEL_SIZE} download; larger models can take a while
            depending on your connection.
          </div>
        )}
      {models.map((name) => {
        const st2 = modelStates[name];
        return (
          <FieldRow key={name} label={name}>
            <span style={{ color: modelStatusColor(st2) }}>
              {modelStatusLabel(st2)}
            </span>
            <Button
              onClick={() => pullNow(name)}
              disabled={pulling === name}
              style={{ marginLeft: 12 }}
            >
              {pulling === name ? "Pulling..." : "Pull now"}
            </Button>
            <Button onClick={() => removeModel(name)} style={{ marginLeft: 8 }}>
              Remove
            </Button>
          </FieldRow>
        );
      })}
      <FieldRow
        label="Add model"
        hint="e.g. llama3.2:3b (~2.0 GB) — sizes vary by model, browse ollama.com/library"
      >
        <input
          style={{ ...S.input, width: 220 }}
          value={newModel}
          onChange={(e) => setNewModel(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              addModel();
            }
          }}
          placeholder="llama3.2:3b"
        />
        <Button onClick={addModel} style={{ marginLeft: 8 }}>
          Add
        </Button>
      </FieldRow>

      <SectionTitle>MCP tool connections</SectionTitle>
      <FieldRow
        label="Enable MCP tools"
        hint="lets chat models call tools from the connections below (e.g. read live SignalK data via the signalk-mcp plugin)"
      >
        <input
          type="checkbox"
          checked={mcpEnabled}
          onChange={(e) => setMcpEnabled(e.target.checked)}
        />
      </FieldRow>
      <div style={S.hint}>{MCP_TOKEN_HINT}</div>
      {mcpConnections.length === 0 && (
        <div style={S.hint}>
          No MCP connections configured — chat runs without tools.
        </div>
      )}
      {mcpConnections.map((conn) => {
        const result = Array.isArray(mcpTestResults)
          ? mcpTestResults.find((r) => r.url === conn.url)
          : null;
        return (
          <FieldRow
            key={conn.url}
            label={conn.name}
            hint={
              result
                ? result.error
                  ? `error: ${result.error}`
                  : `${result.toolCount} tool${result.toolCount === 1 ? "" : "s"} available`
                : `${conn.url}${conn.token ? " (token set)" : ""}`
            }
            hintColor={result && result.error ? stateColors.error : undefined}
          >
            <label style={{ marginRight: 12 }}>
              <input
                type="checkbox"
                checked={conn.enabled}
                onChange={() => toggleMcpConnection(conn.url)}
              />{" "}
              enabled
            </label>
            <input
              style={{ ...S.input, width: 160 }}
              type="password"
              autoComplete="off"
              value={conn.token || ""}
              onChange={(e) => setMcpConnectionToken(conn.url, e.target.value)}
              placeholder="Bearer token (optional)"
            />
            <Button
              onClick={() => removeMcpConnection(conn.url)}
              style={{ marginLeft: 8 }}
            >
              Remove
            </Button>
          </FieldRow>
        );
      })}
      <FieldRow
        label="Add MCP server"
        hint="Streamable HTTP endpoint, e.g. http://localhost:3000/plugins/signalk-mcp/mcp, plus an optional bearer token for servers that require one"
      >
        <input
          style={{ ...S.input, width: 140 }}
          value={newMcpName}
          onChange={(e) => setNewMcpName(e.target.value)}
          placeholder="Name"
        />
        <input
          style={{ ...S.input, width: 220, marginLeft: 8 }}
          value={newMcpUrl}
          onChange={(e) => setNewMcpUrl(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              addMcpConnection();
            }
          }}
          placeholder="http://localhost:3000/plugins/signalk-mcp/mcp"
        />
        <input
          style={{ ...S.input, width: 160, marginLeft: 8 }}
          type="password"
          autoComplete="off"
          value={newMcpToken}
          onChange={(e) => setNewMcpToken(e.target.value)}
          placeholder="Bearer token (optional)"
        />
        <Button onClick={addMcpConnection} style={{ marginLeft: 8 }}>
          Add
        </Button>
      </FieldRow>
      <FieldRow label="">
        <Button
          onClick={testMcpConnections}
          disabled={mcpTesting || mcpConnections.length === 0}
        >
          {mcpTesting ? "Testing..." : "Test connections"}
        </Button>
        {mcpTestResults && !Array.isArray(mcpTestResults) && (
          <span style={{ ...S.hint, color: stateColors.error, marginLeft: 12 }}>
            {mcpTestResults.error}
          </span>
        )}
      </FieldRow>

      <SectionTitle>Chat</SectionTitle>
      <FieldRow
        label="Use a system prompt"
        hint="prepended to chats that don't bring their own; the built-in one teaches Signal K's SI units and wind conventions"
      >
        <input
          type="checkbox"
          checked={useSystemPrompt}
          onChange={(e) => setUseSystemPrompt(e.target.checked)}
        />
      </FieldRow>
      <FieldRow
        label="Custom system prompt"
        hint="leave empty for the built-in Signal K prompt; keep it short, it is sent on every turn"
      >
        <textarea
          style={{ ...S.input, width: 420, height: 120, fontFamily: "inherit" }}
          value={systemPrompt}
          disabled={!useSystemPrompt}
          onChange={(e) => setSystemPrompt(e.target.value)}
          placeholder="(built-in Signal K prompt)"
        />
      </FieldRow>
      <FieldRow
        label="Live data snapshot"
        hint="read these paths through the MCP get_values tool before each question and give the model the values in knots, degrees, °C"
      >
        <input
          type="checkbox"
          checked={snapshotEnabled}
          onChange={(e) => setSnapshotEnabled(e.target.checked)}
        />
      </FieldRow>
      <FieldRow
        label="Snapshot paths"
        hint="one Signal K path per line; leave empty for the default set (position, speed, heading, wind, depth, weather, house battery)"
      >
        <textarea
          style={{
            ...S.input,
            width: 420,
            height: 100,
            fontFamily: "monospace",
          }}
          value={snapshotPaths}
          disabled={!snapshotEnabled}
          onChange={(e) => setSnapshotPaths(e.target.value)}
          placeholder={"navigation.position\nenvironment.wind.speedApparent"}
        />
      </FieldRow>
      <FieldRow
        label="Tools with a snapshot"
        hint="off: answer from the snapshot without tools (small models misuse them); on: also offer the MCP tools, for larger models"
      >
        <input
          type="checkbox"
          checked={snapshotWithTools}
          disabled={!snapshotEnabled}
          onChange={(e) => setSnapshotWithTools(e.target.checked)}
        />
      </FieldRow>
      <FieldRow
        label="Warm up prompt cache"
        hint="when Ollama is ready, process the system prompt and tool list once so the first question is faster"
      >
        <input
          type="checkbox"
          checked={warmup}
          onChange={(e) => setWarmup(e.target.checked)}
        />
      </FieldRow>
      <FieldRow
        label="Keep model loaded"
        hint="e.g. 30m or 24h; -1 keeps it (and its prompt cache) loaded until Ollama restarts"
      >
        <input
          style={{ ...S.input, width: 90 }}
          value={keepAlive}
          onChange={(e) => setKeepAlive(e.target.value)}
          placeholder="30m"
        />
      </FieldRow>

      <SectionTitle>Settings</SectionTitle>
      <FieldRow label="Image version">
        <VersionSelect
          value={imageTag}
          onChange={setImageTag}
          versions={versions.versions}
          floatingOptions={[
            { tag: "auto", label: "auto (pinned release, recommended)" },
          ]}
          loading={versions.loading}
          error={versions.versionsError}
          onRefresh={versions.refresh}
        />
      </FieldRow>
      <FieldRow label="Port" hint="leave at 11434 unless it collides">
        <input
          style={{ ...S.input, width: 90 }}
          type="number"
          value={port}
          onChange={(e) => setPort(e.target.value)}
        />
      </FieldRow>

      <CollapsibleSection title="Advanced">
        <FieldRow
          label="Bind address"
          hint={
            bind === "0.0.0.0"
              ? "reachable by other plugins and the LAN — the Ollama API has no authentication, only run this on trusted networks"
              : "restricted to this machine only — other plugins (signalk-voice-llm, signalk-ai-bridge) will not be able to reach it"
          }
          hintColor={bind === "0.0.0.0" ? undefined : stateColors.warn}
        >
          <select
            style={S.select}
            value={bind}
            onChange={(e) => setBind(e.target.value)}
          >
            <option value="0.0.0.0">
              0.0.0.0 (recommended — all interfaces)
            </option>
            <option value="127.0.0.1">127.0.0.1 (this machine only)</option>
          </select>
        </FieldRow>
        <FieldRow
          label="Memory limit"
          hint='hard cap, e.g. "4g" — size to your largest model'
        >
          <input
            style={{ ...S.input, width: 90 }}
            value={memoryLimit}
            onChange={(e) => setMemoryLimit(e.target.value)}
          />
        </FieldRow>
        <FieldRow label="Restart policy">
          <select
            style={S.select}
            value={restartPolicy}
            onChange={(e) => setRestartPolicy(e.target.value)}
          >
            <option value="unless-stopped">unless-stopped</option>
            <option value="always">always</option>
            <option value="no">no</option>
          </select>
        </FieldRow>
        <FieldRow
          label="GPU acceleration"
          hint={
            gpu === "nvidia"
              ? "best-effort — usually also needs the host's runtime configured for Nvidia; see README"
              : gpu === "amd"
                ? "passes through /dev/kfd + /dev/dri and runs the -rocm image variant"
                : "CPU inference"
          }
          hintColor={gpu === "nvidia" ? stateColors.warn : undefined}
        >
          <select
            style={S.select}
            value={gpu}
            onChange={(e) => setGpu(e.target.value)}
          >
            <option value="none">none (CPU)</option>
            <option value="amd">amd (ROCm)</option>
            <option value="nvidia">nvidia (best-effort)</option>
          </select>
        </FieldRow>
      </CollapsibleSection>

      <div style={{ marginTop: 24 }}>
        <Button onClick={doSave}>Save Configuration</Button>
      </div>
      <ActionStatus message={saved} />
    </div>
  );
}
