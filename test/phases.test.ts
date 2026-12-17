import { describe, expect, it } from "vitest";
import { nextPhase, previousPhase } from "../src/index.js";

describe("nextPhase and previousPhase root-finding and boundary rules", () => {
  it("enforces inclusive: false (default) vs inclusive: true at exact phase boundaries", () => {
    const full = nextPhase("2026-01-01T00:00:00Z", "full_moon");
    expect(full.ok).toBe(true);
    if (!full.ok) return;

    // Default inclusive: false strictly advances to next month's Full Moon (~29.5 days later).
    const strictlyNext = nextPhase(full.instantUtc, "full_moon");
    expect(strictlyNext.ok).toBe(true);
    if (!strictlyNext.ok) return;
    const gapNextDays = strictlyNext.jdTt - full.jdTt;
    expect(gapNextDays).toBeGreaterThan(29.2);
    expect(gapNextDays).toBeLessThan(29.9);

    // inclusive: true at the exact phase returns the same phase within tolerance.
    const inclusiveNext = nextPhase(full.instantUtc, "full_moon", {
      inclusive: true,
    });
    expect(inclusiveNext.ok).toBe(true);
    if (!inclusiveNext.ok) return;
    expect(Math.abs(inclusiveNext.jdTt - full.jdTt) * 86400).toBeLessThan(0.01);

    // Default inclusive: false on previousPhase strictly steps back to December 2025 Full Moon.
    const strictlyPrev = previousPhase(full.instantUtc, "full_moon");
    expect(strictlyPrev.ok).toBe(true);
    if (!strictlyPrev.ok) return;
    const gapPrevDays = full.jdTt - strictlyPrev.jdTt;
    expect(gapPrevDays).toBeGreaterThan(29.2);
    expect(gapPrevDays).toBeLessThan(29.9);

    // inclusive: true on previousPhase returns the same phase.
    const inclusivePrev = previousPhase(full.instantUtc, "full_moon", {
      inclusive: true,
    });
    expect(inclusivePrev.ok).toBe(true);
    if (!inclusivePrev.ok) return;
    expect(Math.abs(inclusivePrev.jdTt - full.jdTt) * 86400).toBeLessThan(0.01);

    // 5 seconds before exact phase: both inclusive: false and inclusive: true find the upcoming phase.
    const fiveSecBefore = new Date(Date.parse(full.instantUtc) - 5000).toISOString();
    const justBeforeNext = nextPhase(fiveSecBefore, "full_moon", {
      inclusive: false,
      boundaryToleranceSeconds: 1,
    });
    expect(justBeforeNext.ok).toBe(true);
    if (!justBeforeNext.ok) return;
    expect(Math.abs(justBeforeNext.jdTt - full.jdTt) * 86400).toBeLessThan(0.01);

    // 5 seconds after exact phase: previousPhase finds it and nextPhase advances to next lunation.
    const fiveSecAfter = new Date(Date.parse(full.instantUtc) + 5000).toISOString();
    const justAfterPrev = previousPhase(fiveSecAfter, "full_moon", {
      inclusive: false,
      boundaryToleranceSeconds: 1,
    });
    const justAfterNext = nextPhase(fiveSecAfter, "full_moon", {
      inclusive: false,
      boundaryToleranceSeconds: 1,
    });
    expect(justAfterPrev.ok && justAfterNext.ok).toBe(true);
    if (!justAfterPrev.ok || !justAfterNext.ok) return;
    expect(Math.abs(justAfterPrev.jdTt - full.jdTt) * 86400).toBeLessThan(0.01);
    expect(justAfterNext.jdTt - full.jdTt).toBeGreaterThan(29.2);

    // Custom wider boundaryToleranceSeconds (e.g., 10 s): 5 s before is treated as on boundary.
    const tolSkip = nextPhase(fiveSecBefore, "full_moon", {
      inclusive: false,
      boundaryToleranceSeconds: 10,
    });
    const tolInclude = previousPhase(fiveSecBefore, "full_moon", {
      inclusive: true,
      boundaryToleranceSeconds: 10,
    });
    expect(tolSkip.ok && tolInclude.ok).toBe(true);
    if (!tolSkip.ok || !tolInclude.ok) return;
    expect(tolSkip.jdTt - full.jdTt).toBeGreaterThan(29.2);
    expect(Math.abs(tolInclude.jdTt - full.jdTt) * 86400).toBeLessThan(0.01);
  });

  it("supports arbitrary targetCycleAngleDeg including wrapped and negative angles", () => {
    const start = "2026-03-01T00:00:00Z";
    const waxing45 = nextPhase(start, { targetCycleAngleDeg: 45 });
    const waning315 = previousPhase(start, { targetCycleAngleDeg: -45 });
    const eqQuarter = nextPhase(start, { targetCycleAngleDeg: 450 }); // normalizes to 90 (first_quarter)
    const eqNew = nextPhase(start, { targetCycleAngleDeg: 360 }); // normalizes to 0 (new_moon)

    expect(waxing45.ok && waning315.ok && eqQuarter.ok && eqNew.ok).toBe(true);
    if (!waxing45.ok || !waning315.ok || !eqQuarter.ok || !eqNew.ok) return;

    expect(waxing45.targetCycleAngleDeg).toBe(45);
    expect(waxing45.principalPhase).toBeNull();
    expect(waxing45.phaseCycleAngleDeg).toBeCloseTo(45, 5);

    expect(waning315.targetCycleAngleDeg).toBe(315);
    expect(waning315.principalPhase).toBeNull();
    expect(waning315.phaseCycleAngleDeg).toBeCloseTo(315, 5);

    expect(eqQuarter.targetCycleAngleDeg).toBe(90);
    expect(eqQuarter.principalPhase).toBe("first_quarter");
    expect(eqNew.targetCycleAngleDeg).toBe(0);
    expect(eqNew.principalPhase).toBe("new_moon");
  });

  it("chains 13 consecutive lunations forward and back, exhibiting true variable synodic month length", () => {
    let cur = "2026-01-01T00:00:00Z";
    const forwardJds: number[] = [];
    for (let i = 0; i < 13; i++) {
      const res = nextPhase(cur, "new_moon");
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      forwardJds.push(res.jdTt);
      cur = res.instantUtc;
    }

    // Verify true synodic month varies significantly (not fixed 29.530589 days).
    const durations: number[] = [];
    for (let i = 1; i < forwardJds.length; i++) {
      const prev = forwardJds[i - 1];
      const curr = forwardJds[i];
      if (prev !== undefined && curr !== undefined) {
        durations.push(curr - prev);
      }
    }
    const minLunation = Math.min(...durations);
    const maxLunation = Math.max(...durations);
    expect(minLunation).toBeGreaterThan(29.2);
    expect(maxLunation).toBeLessThan(29.9);
    expect(maxLunation - minLunation).toBeGreaterThan(0.35);

    // Step backward from the 13th New Moon back to the 1st and verify exact match.
    for (let i = forwardJds.length - 2; i >= 0; i--) {
      const res = previousPhase(cur, "new_moon");
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      const expected = forwardJds[i];
      if (expected !== undefined) {
        expect(Math.abs(res.jdTt - expected) * 86400).toBeLessThan(0.05);
      }
      cur = res.instantUtc;
    }
  });

  it("handles exact zero residual at root and reports convergence_failed for stalled custom providers", () => {
    const fm = nextPhase("2026-01-01T00:00:00Z", "full_moon");
    expect(fm.ok).toBe(true);
    if (!fm.ok) return;

    // Pass exact jdTt with inclusive: true so initial residual is ~0.
    const exactMatch = nextPhase({ scale: "TT", jd: fm.jdTt }, "full_moon", {
      inclusive: true,
    });
    expect(exactMatch.ok).toBe(true);
    if (exactMatch.ok) {
      expect(Math.abs(exactMatch.jdTt - fm.jdTt) * 86400).toBeLessThan(0.01);
    }

    // Stalled custom provider where Moon never moves away from eclipticLon = 0 (never catches Sun moving at 1 deg/day in 15-day bracket).
    const stalled = nextPhase("2026-06-21T00:00:00Z", "new_moon", {
      lunarStateProvider: () => ({
        eclipticLonDeg: 0,
        eclipticLatDeg: 0,
        distanceKm: 384400,
      }),
    });
    expect(stalled.ok).toBe(false);
    if (!stalled.ok) {
      expect(stalled.code).toBe("convergence_failed");
    }
  });
});
