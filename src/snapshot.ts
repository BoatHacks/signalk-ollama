/**
 * Live data snapshot for /api/chat: the plugin reads a fixed set of Signal K
 * paths through an MCP server's `get_values` tool before the model runs, and
 * hands the model the values already converted to the units people use on
 * a boat. Small models then answer most "what's the wind / where are we"
 * questions without a tool call at all, which is where they fail most.
 *
 * The shape parsed here is signalk-mcp's measurement list
 * (`{measurements: [{path, value, unit, status, ageSeconds}]}`). Anything
 * else is passed through as truncated raw text rather than dropped.
 */

/** Paths read by default: navigation, wind, depth, weather, house battery. */
export const DEFAULT_SNAPSHOT_PATHS = [
  "navigation.position",
  "navigation.speedOverGround",
  "navigation.courseOverGroundTrue",
  "navigation.headingTrue",
  "environment.wind.speedApparent",
  "environment.wind.angleApparent",
  "environment.wind.directionTrue",
  "environment.wind.speedTrue",
  "environment.wind.speedOverGround",
  "environment.depth.belowKeel",
  "environment.outside.temperature",
  "environment.outside.pressure",
  "electrical.batteries.house.capacity.stateOfCharge",
] as const;

/** The MCP tool the snapshot is read with. */
export const SNAPSHOT_TOOL = "get_values";

/** Readings older than this are flagged as stale in the snapshot. */
const STALE_AFTER_SECONDS = 300;
const RAW_FALLBACK_LIMIT = 2_000;

/** signalk-mcp's get_values limits: 1 to 64 dotted paths. */
const PATH_PATTERN = /^[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*$/;
export const MAX_SNAPSHOT_PATHS = 64;

export function isValidSnapshotPath(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.trim().length > 0 &&
    value.trim().length <= 256 &&
    PATH_PATTERN.test(value.trim())
  );
}

interface Measurement {
  path?: unknown;
  value?: unknown;
  unit?: unknown;
  status?: unknown;
  ageSeconds?: unknown;
}

function round(n: number, digits: number): string {
  const fixed = n.toFixed(digits);
  // Strip trailing zeros of the fraction only ("4.50" -> "4.5", "270" stays).
  return digits > 0 ? fixed.replace(/\.?0+$/, "") : fixed;
}

/** Degrees in 0..360 for a bearing in radians. */
function bearingDeg(rad: number): string {
  const deg = ((((rad * 180) / Math.PI) % 360) + 360) % 360;
  return `${round(deg, 0)}°`;
}

/** Bow-relative angle in radians, as "75° starboard" / "40° port". */
function relativeDeg(rad: number): string {
  let deg = (rad * 180) / Math.PI;
  deg = ((((deg + 180) % 360) + 360) % 360) - 180;
  if (Math.abs(deg) < 0.5) return "0° (dead ahead)";
  return `${round(Math.abs(deg), 0)}° ${deg > 0 ? "starboard" : "port"}`;
}

function isBowRelative(path: string): boolean {
  return /\.angle[A-Z]/.test(path) || path.endsWith(".angle");
}

/** One value in human units, or null if it can't be shown. */
export function formatValue(
  path: string,
  value: unknown,
  unit: unknown,
): string | null {
  if (value === null || value === undefined) return null;
  if (
    typeof value === "object" &&
    "latitude" in value &&
    "longitude" in value
  ) {
    const { latitude, longitude } = value as {
      latitude: unknown;
      longitude: unknown;
    };
    if (typeof latitude === "number" && typeof longitude === "number") {
      return `${round(latitude, 5)}, ${round(longitude, 5)}`;
    }
  }
  if (typeof value !== "number") {
    return typeof value === "string" ? value : JSON.stringify(value);
  }
  switch (unit) {
    case "m/s":
      return `${round(value * 1.943844, 1)} kn`;
    case "rad":
      return isBowRelative(path) ? relativeDeg(value) : bearingDeg(value);
    case "K":
      return `${round(value - 273.15, 1)} °C`;
    case "Pa":
      return `${round(value / 100, 1)} hPa`;
    case "ratio":
      return `${round(value * 100, 0)} %`;
    case "m":
      return `${round(value, 1)} m`;
    case "V":
      return `${round(value, 2)} V`;
    case "A":
      return `${round(value, 1)} A`;
    default:
      return unit ? `${value} ${String(unit)}` : String(value);
  }
}

/**
 * Turn a get_values result into a short block for the model. Unavailable
 * paths are left out (a model can't do anything with them), stale ones are
 * marked. Returns null when there is nothing worth sending.
 */
export function formatSnapshot(resultText: string): string | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(resultText);
  } catch {
    parsed = undefined;
  }
  const measurements =
    parsed &&
    typeof parsed === "object" &&
    Array.isArray((parsed as { measurements?: unknown }).measurements)
      ? ((parsed as { measurements: Measurement[] }).measurements ?? [])
      : null;
  if (measurements === null) {
    const raw = resultText.trim();
    if (raw === "") return null;
    return raw.length > RAW_FALLBACK_LIMIT
      ? `${raw.slice(0, RAW_FALLBACK_LIMIT)}…`
      : raw;
  }
  const lines: string[] = [];
  for (const m of measurements) {
    if (typeof m.path !== "string") continue;
    if (m.status !== undefined && m.status !== "ok") continue;
    const shown = formatValue(m.path, m.value, m.unit);
    if (shown === null) continue;
    const stale =
      typeof m.ageSeconds === "number" && m.ageSeconds > STALE_AFTER_SECONDS
        ? ` (stale, ${round(m.ageSeconds / 60, 0)} min old)`
        : "";
    lines.push(`- ${m.path}: ${shown}${stale}`);
  }
  return lines.length === 0 ? null : lines.join("\n");
}

/**
 * The text put in front of the user's question. It goes into the latest
 * user message, not a system message: chat templates put the system prompt
 * and tool list first, and anything that changes every turn has to come
 * after them or it breaks Ollama's prompt cache.
 */
export function snapshotPreamble(snapshot: string): string {
  return (
    "Current boat data, read just now and already converted " +
    "(answer from these values when they cover the question; use the tools " +
    "for anything else):\n" +
    `${snapshot}\n\nQuestion: `
  );
}
