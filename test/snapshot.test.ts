import { describe, expect, it } from "vitest";
import {
  DEFAULT_SNAPSHOT_PATHS,
  formatSnapshot,
  formatValue,
  isValidSnapshotPath,
  snapshotPreamble,
} from "../src/snapshot.js";

describe("formatValue", () => {
  it("converts Signal K SI units", () => {
    expect(formatValue("navigation.speedOverGround", 2.5, "m/s")).toBe(
      "4.9 kn",
    );
    expect(formatValue("environment.outside.temperature", 286.15, "K")).toBe(
      "13 °C",
    );
    expect(formatValue("environment.outside.pressure", 101620, "Pa")).toBe(
      "1016.2 hPa",
    );
    expect(
      formatValue(
        "electrical.batteries.house.capacity.stateOfCharge",
        0.69,
        "ratio",
      ),
    ).toBe("69 %");
  });

  it("shows bearings as 0-360 degrees", () => {
    expect(formatValue("environment.wind.directionTrue", 5.693935, "rad")).toBe(
      "326°",
    );
    expect(formatValue("navigation.headingTrue", -Math.PI / 2, "rad")).toBe(
      "270°",
    );
  });

  it("shows bow-relative angles with port or starboard", () => {
    expect(formatValue("environment.wind.angleApparent", 1.62285, "rad")).toBe(
      "93° starboard",
    );
    expect(formatValue("environment.wind.angleApparent", -0.7, "rad")).toBe(
      "40° port",
    );
    expect(formatValue("environment.wind.angleTrueWater", 0, "rad")).toBe(
      "0° (dead ahead)",
    );
  });

  it("formats a position and skips missing values", () => {
    expect(
      formatValue(
        "navigation.position",
        { latitude: 40.616657, longitude: 0.59644 },
        null,
      ),
    ).toBe("40.61666, 0.59644");
    expect(formatValue("environment.depth.belowKeel", null, null)).toBeNull();
  });
});

describe("formatSnapshot", () => {
  it("lists available values and leaves out unavailable ones", () => {
    const text = JSON.stringify({
      context: "vessels.self",
      measurements: [
        {
          path: "environment.wind.speedApparent",
          value: 2.1,
          unit: "m/s",
          status: "ok",
          ageSeconds: 0.4,
        },
        {
          path: "environment.wind.speedTrue",
          value: null,
          unit: null,
          status: "unavailable",
          ageSeconds: null,
        },
        {
          path: "environment.outside.pressure",
          value: 101620,
          unit: "Pa",
          status: "ok",
          ageSeconds: 900,
        },
      ],
    });
    expect(formatSnapshot(text)).toBe(
      "- environment.wind.speedApparent: 4.1 kn\n" +
        "- environment.outside.pressure: 1016.2 hPa (stale, 15 min old)",
    );
  });

  it("returns null when nothing is available", () => {
    expect(
      formatSnapshot(
        JSON.stringify({
          measurements: [{ path: "a.b", value: null, status: "unavailable" }],
        }),
      ),
    ).toBeNull();
    expect(formatSnapshot("  ")).toBeNull();
  });

  it("passes an unknown result shape through as truncated text", () => {
    expect(formatSnapshot("wind 4 kn")).toBe("wind 4 kn");
    expect(formatSnapshot("x".repeat(3000))?.length).toBe(2001);
  });
});

describe("snapshot helpers", () => {
  it("ships only valid default paths", () => {
    expect(DEFAULT_SNAPSHOT_PATHS.every(isValidSnapshotPath)).toBe(true);
    expect(isValidSnapshotPath("environment.wind")).toBe(true);
    expect(isValidSnapshotPath("bad path")).toBe(false);
    expect(isValidSnapshotPath("a..b")).toBe(false);
  });

  it("puts the snapshot before the question", () => {
    const text = snapshotPreamble("- a.b: 1") + "what's the wind?";
    expect(text).toMatch(/^Current boat data/);
    expect(text).toMatch(/- a\.b: 1\n\nQuestion: what's the wind\?$/);
  });
});
