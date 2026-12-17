import { describe, expect, it } from "vitest";
import { moonlessWindows, nextPhase, previousPhase } from "../src/index.js";

describe("adversarial audit regressions", () => {
  it("C6: moonlessWindows does not drop an exact grid-sample zero crossing", () => {
    // At North Pole (lat=90), geometric altitude === declination - parallax!
    const tStartJd = 2460676.5;
    const linearProvider = (jdTt: number) => {
      const hours = (jdTt - tStartJd) * 24;
      const decDeg = -10 + 10 * hours;
      return {
        raDeg: 0,
        decDeg,
        eclipticLonDeg: 0,
        eclipticLatDeg: decDeg,
        distanceKm: 384400,
      };
    };
    const win = moonlessWindows(
      [{ startUtc: "2025-01-01T00:00:00Z", endUtc: "2025-01-01T02:00:00Z" }],
      { latitudeDeg: 90, longitudeDeg: 0 },
      {
        altitudeReference: "center_geometric",
        maxAltitudeDeg: 0,
        lunarStateProvider: linearProvider,
        scanStepMinutes: 30,
      },
    );
    expect(win.ok).toBe(true);
    if (!win.ok) return;
    // Moon crosses 0 deg around 01:00Z (hour 1 -> ~3600s, definitely NOT the full 7200s window!)
    expect(win.windows.length).toBe(1);
    expect(win.windows[0]!.durationSeconds).toBeGreaterThan(3300);
    expect(win.windows[0]!.durationSeconds).toBeLessThan(4000);
  });

  it("M6: nextPhase and previousPhase respect boundaryToleranceSeconds > 2.5 days (up to 10 days)", () => {
    // Full Moon on 2026-06-29T23:56Z; query 3 days later (2026-07-02T23:56Z) with 4-day tolerance!
    const queryIso = "2026-07-02T23:56:00Z";
    const inc = nextPhase(queryIso, "full_moon", {
      inclusive: true,
      boundaryToleranceSeconds: 4 * 86400,
    });
    expect(inc.ok).toBe(true);
    if (inc.ok) {
      expect(inc.instantUtc.startsWith("2026-06-29T23:5")).toBe(true);
    }

    // Exclusive previousPhase 3 days after Full Moon with 4-day exclusion tolerance should skip June 29 and return May 31!
    const excPrev = previousPhase(queryIso, "full_moon", {
      inclusive: false,
      boundaryToleranceSeconds: 4 * 86400,
    });
    expect(excPrev.ok).toBe(true);
    if (excPrev.ok) {
      expect(excPrev.instantUtc.startsWith("2026-05-31")).toBe(true);
    }
  });
});
