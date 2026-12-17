import { describe, expect, it } from "vitest";
import { brentExtremum, brentRoot } from "../src/brent.js";
import {
  moonEvents,
  moonIllumination,
  moonlessWindows,
  moonPosition,
  nextPhase,
  previousPhase,
  type GeocentricLunarState,
  type LunarInstant,
  type LunarObserver,
} from "../src/index.js";

/**
 * Deterministic Mulberry32 PRNG for reproducible property-based tests.
 */
function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("Property-based invariants (deterministic seeded sampling)", () => {
  it("satisfies physical bounds and zero NaN/Infinity across 200 random epochs and observers (1800-2200)", () => {
    const rng = createRng(20261217);
    const minJd = 2378496.5; // 1800-01-01 TT
    const maxJd = 2524593.5; // 2200-01-01 TT

    for (let i = 0; i < 200; i++) {
      const jdTt = minJd + rng() * (maxJd - minJd);
      const observer: LunarObserver = {
        latitudeDeg: -90 + rng() * 180,
        longitudeDeg: -180 + rng() * 360,
        elevationMeters: -400 + rng() * 5400,
      };

      const pos = moonPosition({ scale: "TT", jd: jdTt }, observer);
      const ill = moonIllumination({ scale: "TT", jd: jdTt });

      expect(pos.ok).toBe(true);
      expect(ill.ok).toBe(true);
      if (!pos.ok || !ill.ok) continue;

      expect(Number.isFinite(pos.raDeg)).toBe(true);
      expect(pos.raDeg).toBeGreaterThanOrEqual(0);
      expect(pos.raDeg).toBeLessThan(360);
      expect(pos.decDeg).toBeGreaterThanOrEqual(-30);
      expect(pos.decDeg).toBeLessThanOrEqual(30);
      expect(pos.eclipticLonDeg).toBeGreaterThanOrEqual(0);
      expect(pos.eclipticLonDeg).toBeLessThan(360);
      expect(pos.eclipticLatDeg).toBeGreaterThan(-6);
      expect(pos.eclipticLatDeg).toBeLessThan(6);
      expect(pos.distanceKm).toBeGreaterThan(350000);
      expect(pos.distanceKm).toBeLessThan(412000);
      expect(pos.horizontalParallaxDeg).toBeGreaterThan(0.88);
      expect(pos.horizontalParallaxDeg).toBeLessThan(1.06);
      expect(pos.angularSemidiameterDeg).toBeGreaterThan(0.24);
      expect(pos.angularSemidiameterDeg).toBeLessThan(0.29);

      const topo = pos.topocentric;
      expect(Number.isFinite(topo.topocentricDistanceKm)).toBe(true);
      expect(topo.topocentricDistanceKm).toBeGreaterThan(343000);
      expect(topo.topocentricDistanceKm).toBeLessThan(419000);
      expect(topo.geometricAltitudeDeg).toBeGreaterThanOrEqual(-90);
      expect(topo.geometricAltitudeDeg).toBeLessThanOrEqual(90);
      expect(topo.apparentAltitudeDeg).toBeGreaterThanOrEqual(
        topo.geometricAltitudeDeg - 1e-12,
      );
      if (topo.azimuthDeg !== null) {
        expect(topo.azimuthDeg).toBeGreaterThanOrEqual(0);
        expect(topo.azimuthDeg).toBeLessThan(360);
      }

      expect(ill.physicalPhaseAngleDeg).toBeGreaterThanOrEqual(0);
      expect(ill.physicalPhaseAngleDeg).toBeLessThanOrEqual(180);
      expect(ill.phaseCycleAngleDeg).toBeGreaterThanOrEqual(0);
      expect(ill.phaseCycleAngleDeg).toBeLessThan(360);
      expect(ill.elongationDeg).toBeGreaterThanOrEqual(0);
      expect(ill.elongationDeg).toBeLessThanOrEqual(180);
      expect(ill.illuminatedFraction).toBeGreaterThanOrEqual(0);
      expect(ill.illuminatedFraction).toBeLessThanOrEqual(1);
      expect(ill.brightLimbPositionAngleDeg).toBeGreaterThanOrEqual(0);
      expect(ill.brightLimbPositionAngleDeg).toBeLessThan(360);
    }
  });

  it("satisfies previousPhase < t < nextPhase bracket invariant across 40 random instants and cycle angles", () => {
    const rng = createRng(987654321);
    const baseMs = Date.UTC(2020, 0, 1, 0, 0, 0);
    const spanMs = 10 * 365.25 * 86400_000;

    for (let i = 0; i < 40; i++) {
      const iso = new Date(baseMs + rng() * spanMs).toISOString();
      const targetAngle = rng() * 360;
      const prev = previousPhase(iso, { targetCycleAngleDeg: targetAngle });
      const next = nextPhase(iso, { targetCycleAngleDeg: targetAngle });
      expect(prev.ok && next.ok).toBe(true);
      if (!prev.ok || !next.ok) continue;

      const tMs = Date.parse(iso);
      expect(Date.parse(prev.instantUtc)).toBeLessThan(tMs);
      expect(Date.parse(next.instantUtc)).toBeGreaterThan(tMs);
      const synodicDays = next.jdTt - prev.jdTt;
      expect(synodicDays).toBeGreaterThan(29.1);
      expect(synodicDays).toBeLessThan(30.0);
    }
  });

  it("preserves exact half-open interval additivity when splitting moonEvents intervals", () => {
    const rng = createRng(424242);
    const baseMs = Date.UTC(2025, 0, 1, 0, 0, 0);

    for (let i = 0; i < 15; i++) {
      const startMs = baseMs + Math.floor(rng() * 350) * 86400_000;
      const splitMs = startMs + Math.floor((6 + rng() * 36) * 3600_000);
      const endMs = startMs + 48 * 3600_000;
      const obs: LunarObserver = {
        latitudeDeg: -65 + rng() * 130,
        longitudeDeg: -180 + rng() * 360,
      };

      const startUtc = new Date(startMs).toISOString();
      const splitUtc = new Date(splitMs).toISOString();
      const endUtc = new Date(endMs).toISOString();

      const full = moonEvents({ startUtc, endUtc }, obs);
      const left = moonEvents({ startUtc, endUtc: splitUtc }, obs);
      const right = moonEvents({ startUtc: splitUtc, endUtc }, obs);
      expect(full.ok && left.ok && right.ok).toBe(true);
      if (!full.ok || !left.ok || !right.ok) continue;

      expect(left.rises.length + right.rises.length).toBe(full.rises.length);
      expect(left.sets.length + right.sets.length).toBe(full.sets.length);
      expect(left.upperTransits.length + right.upperTransits.length).toBe(
        full.upperTransits.length,
      );
      expect(left.lowerTransits.length + right.lowerTransits.length).toBe(
        full.lowerTransits.length,
      );
    }
  });
});

describe("Error handling and validation across all public APIs", () => {
  const validObs = { latitudeDeg: 38.4237, longitudeDeg: 27.1428 };
  const validInstant = "2026-01-03T10:03:00Z";
  const validInterval = {
    startUtc: "2026-01-03T00:00:00Z",
    endUtc: "2026-01-04T00:00:00Z",
  };

  it("rejects invalid instants cleanly without throwing", () => {
    const badInstants: unknown[] = [
      "",
      "   ",
      "not-a-date",
      "2026-01-03T10:03:00", // missing UTC designator
      new Date(Number.NaN),
      null,
      42,
      { scale: "UNKNOWN", jd: 2451545 },
      { scale: "TT", jd: Number.NaN },
    ];
    for (const bad of badInstants) {
      const r1 = moonPosition(bad as LunarInstant);
      const r2 = moonIllumination(bad as LunarInstant);
      const r3 = nextPhase(bad as LunarInstant, "full_moon");
      expect(r1.ok).toBe(false);
      expect(r2.ok).toBe(false);
      expect(r3.ok).toBe(false);
    }

    // Strict pre-1972 rejection when user explicitly disables approximation.
    const strictPre1972 = moonPosition("1969-07-20T20:17:40Z", undefined, {
      timeScale: { allowPre1972Ut1Approximation: false },
    });
    expect(strictPre1972.ok).toBe(false);
    if (!strictPre1972.ok) {
      expect(strictPre1972.code).toBe("time_scale_error");
    }
  });

  it("rejects invalid observers cleanly without throwing", () => {
    const badObservers: unknown[] = [
      null,
      { latitudeDeg: 95, longitudeDeg: 0 },
      { latitudeDeg: Number.NaN, longitudeDeg: 0 },
      { latitudeDeg: 0, longitudeDeg: 185 },
      { latitudeDeg: 0, longitudeDeg: -181 },
      { latitudeDeg: 0, longitudeDeg: 0, elevationMeters: -20000 },
      { latitudeDeg: 0, longitudeDeg: 0, elevationMeters: 200000 },
      { latitudeDeg: 0, longitudeDeg: 0, elevationMeters: Number.POSITIVE_INFINITY },
    ];
    for (const bad of badObservers) {
      const r1 = moonPosition(validInstant, bad as LunarObserver);
      const r2 = moonEvents(validInterval, bad as LunarObserver);
      const r3 = moonlessWindows([validInterval], bad as LunarObserver);
      expect(r1.ok).toBe(false);
      expect(r2.ok).toBe(false);
      expect(r3.ok).toBe(false);
      if (!r1.ok) expect(r1.code).toBe("invalid_observer");
    }
  });

  it("rejects invalid options, phase targets, intervals, and custom state providers", () => {
    // Invalid phase targets
    expect(nextPhase(validInstant, "blue_moon" as never).ok).toBe(false);
    expect(nextPhase(validInstant, { targetCycleAngleDeg: Number.NaN }).ok).toBe(false);
    expect(nextPhase(validInstant, null as never).ok).toBe(false);

    // Invalid phase search options
    expect(nextPhase(validInstant, "full_moon", null as never).ok).toBe(false);
    expect(nextPhase(validInstant, "full_moon", { inclusive: "yes" as never }).ok).toBe(false);
    expect(nextPhase(validInstant, "full_moon", { boundaryToleranceSeconds: -1 }).ok).toBe(false);

    // Invalid refraction & options on moonPosition / moonIllumination
    expect(moonPosition(validInstant, validObs, null as never).ok).toBe(false);
    expect(moonIllumination(validInstant, null as never).ok).toBe(false);
    expect(moonPosition(validInstant, validObs, { refraction: "invalid" as never }).ok).toBe(false);
    expect(moonPosition(validInstant, validObs, { refraction: null as never }).ok).toBe(false);
    expect(
      moonPosition(validInstant, validObs, {
        refraction: { model: "invalid" as never },
      }).ok,
    ).toBe(false);
    expect(
      moonPosition(validInstant, validObs, {
        refraction: { model: "saemundsson", pressureHpa: -10 },
      }).ok,
    ).toBe(false);
    expect(
      moonPosition(validInstant, validObs, {
        refraction: { model: "saemundsson", temperatureC: 200 },
      }).ok,
    ).toBe(false);
    expect(
      moonPosition(validInstant, validObs, { timeScale: "bad" as never }).ok,
    ).toBe(false);

    // Invalid intervals on moonEvents and moonlessWindows
    expect(moonEvents(null as never, validObs).ok).toBe(false);
    expect(moonEvents({ utcDate: "2026-13-40" }, validObs).ok).toBe(false);
    expect(moonEvents({ utcDate: "bad-date" }, validObs).ok).toBe(false);
    expect(moonEvents({ year: 2026, month: 2, day: 30 }, validObs).ok).toBe(false);
    expect(
      moonEvents(
        { startUtc: "2026-01-04T00:00:00Z", endUtc: "2026-01-03T00:00:00Z" },
        validObs,
      ).ok,
    ).toBe(false);
    const tooLarge = moonEvents(
      { startUtc: "2025-01-01T00:00:00Z", endUtc: "2027-01-01T00:00:00Z" },
      validObs,
    );
    expect(tooLarge.ok).toBe(false);
    if (!tooLarge.ok) expect(tooLarge.code).toBe("interval_too_large");

    // Invalid moonEvents options
    expect(moonEvents(validInterval, validObs, null as never).ok).toBe(false);
    expect(moonEvents(validInterval, validObs, { limb: "side" as never }).ok).toBe(false);
    expect(moonEvents(validInterval, validObs, { horizonAltitudeDeg: 100 }).ok).toBe(false);
    expect(moonEvents(validInterval, validObs, { refractionAtHorizonArcmin: -5 }).ok).toBe(false);
    expect(moonEvents(validInterval, validObs, { includeHorizonDip: "true" as never }).ok).toBe(false);
    expect(moonEvents(validInterval, validObs, { scanStepMinutes: 0.1 }).ok).toBe(false);

    // Invalid moonlessWindows inputs and options
    expect(moonlessWindows("not-array" as never, validObs).ok).toBe(false);
    expect(moonlessWindows([null as never], validObs).ok).toBe(false);
    expect(moonlessWindows([validInterval], validObs, null as never).ok).toBe(false);
    expect(moonlessWindows([validInterval], validObs, { maxAltitudeDeg: 95 }).ok).toBe(false);
    expect(moonlessWindows([validInterval], validObs, { altitudeReference: "bad" as never }).ok).toBe(false);
    expect(moonlessWindows([validInterval], validObs, { maxIlluminatedFraction: 1.5 }).ok).toBe(false);
    expect(moonlessWindows([validInterval], validObs, { illuminationMode: "xor" as never }).ok).toBe(false);
    expect(moonlessWindows([validInterval], validObs, { minDurationSeconds: -5 }).ok).toBe(false);
    expect(moonlessWindows([validInterval], validObs, { refractionAtHorizonArcmin: 200 }).ok).toBe(false);
    expect(moonlessWindows([validInterval], validObs, { scanStepMinutes: 120 }).ok).toBe(false);

    // Invalid custom lunarStateProvider results
    expect(
      moonPosition(validInstant, undefined, { lunarStateProvider: 123 as never }).ok,
    ).toBe(false);
    const badProviders: (() => unknown)[] = [
      () => {
        throw new Error("boom");
      },
      () => null,
      () => ({ eclipticLonDeg: Number.NaN, eclipticLatDeg: 0, distanceKm: 384400 }),
      () => ({ eclipticLonDeg: 0, eclipticLatDeg: 95, distanceKm: 384400 }),
      () => ({ eclipticLonDeg: 0, eclipticLatDeg: 0, distanceKm: 1000 }),
      () => ({ eclipticLonDeg: 0, eclipticLatDeg: 0, distanceKm: 384400, raDeg: Number.NaN }),
      () => ({ eclipticLonDeg: 0, eclipticLatDeg: 0, distanceKm: 384400, decDeg: -95 }),
    ];
    for (const bp of badProviders) {
      const r = moonPosition(validInstant, undefined, {
        lunarStateProvider: bp as () => GeocentricLunarState,
      });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.code).toBe("invalid_state_provider_result");
    }

    // Custom provider returning error inside illumination, phase search, events, and moonlessWindows
    const throwingProvider = (): GeocentricLunarState => {
      throw new Error("kernel unavailable");
    };
    expect(moonIllumination(validInstant, { lunarStateProvider: throwingProvider }).ok).toBe(false);
    expect(nextPhase(validInstant, "full_moon", { lunarStateProvider: throwingProvider }).ok).toBe(false);
    expect(moonEvents(validInterval, validObs, { lunarStateProvider: throwingProvider }).ok).toBe(false);
    expect(moonlessWindows([validInterval], validObs, { lunarStateProvider: throwingProvider }).ok).toBe(false);

    // Combined candidate intervals exceeding MAX_SCAN_INTERVAL_DAYS in moonlessWindows
    const tooManyCandidates = moonlessWindows(
      [
        { startUtc: "2025-01-01T00:00:00Z", endUtc: "2025-09-01T00:00:00Z" },
        { startUtc: "2025-09-01T00:00:00Z", endUtc: "2026-06-01T00:00:00Z" },
      ],
      validObs,
    );
    expect(tooManyCandidates.ok).toBe(false);
    if (!tooManyCandidates.ok) {
      expect(tooManyCandidates.code).toBe("interval_too_large");
    }

    // Invalid candidate interval start/end inside moonlessWindows
    expect(
      moonlessWindows(
        [{ startUtc: "invalid", endUtc: "2026-01-04T00:00:00Z" }],
        validObs,
      ).ok,
    ).toBe(false);
    expect(
      moonlessWindows(
        [{ startUtc: "2026-01-03T00:00:00Z", endUtc: "invalid" }],
        validObs,
      ).ok,
    ).toBe(false);

    // Also test empty candidateIntervals with custom lunarStateProvider
    const emptyCustom = moonlessWindows([], validObs, {
      lunarStateProvider: throwingProvider,
    });
    expect(emptyCustom.ok).toBe(true);
    if (emptyCustom.ok) {
      expect(emptyCustom.metadata.coverage).toBe("custom");
    }
  });

  it("handles Brent root-finding and extremum edge cases cleanly", () => {
    expect(brentRoot((x) => x * x + 1, -1, 1)).toBeNull();
    expect(brentRoot(() => Number.NaN, -1, 1)).toBeNull();
    expect(brentRoot((x) => x - 2, 2, 5)).toBe(2);
    expect(brentRoot((x) => x - 5, 2, 5)).toBe(5);
    const root = brentRoot((x) => x * x * x - x - 2, 1, 2, { tolerance: 1e-12 });
    expect(root).not.toBeNull();
    expect(root!).toBeCloseTo(1.5213797068, 9);

    const minRes = brentExtremum((x) => (x - 0.37) ** 2 + 4, 0, 1, "min");
    expect(minRes.x).toBeCloseTo(0.37, 6);
    expect(minRes.value).toBeCloseTo(4, 6);

    const maxRes = brentExtremum((x) => -((x - 0.62) ** 2) + 9, 0, 1, "max");
    expect(maxRes.x).toBeCloseTo(0.62, 6);
    expect(maxRes.value).toBeCloseTo(9, 6);
  });
});
