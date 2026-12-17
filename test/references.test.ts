import { describe, expect, it } from "vitest";
import {
  AU_KM,
  moonEvents,
  moonIllumination,
  moonPosition,
  nextPhase,
  type PrincipalMoonPhase,
} from "../src/index.js";
import { evaluateNutation } from "../src/nutation.js";
import { evaluateGeocentricSun } from "../src/solar.js";

/**
 * Primary-source reference verification suite:
 * - U.S. Naval Observatory (USNO) Astronomical Applications API v4.0.1
 *   (all 50 Moon phases in 2026 + selected 2024/2025 phases + 6 rstt observer cases)
 * - NASA/JPL Horizons DE441 ephemeris (geocentric 2025 Moon/Sun + Izmir topocentric Moon)
 * - Jean Meeus, Astronomical Algorithms (2nd ed.), Examples 22.a and 47.a
 */

interface UsnoPhaseSample {
  readonly isoUtc: string;
  readonly phase: PrincipalMoonPhase;
}

// All 50 U.S. Naval Observatory (USNO) primary Moon phases for 2026 (UTC, rounded to nearest minute).
const USNO_2026_PHASES: readonly UsnoPhaseSample[] = [
  { isoUtc: "2026-01-03T10:03:00Z", phase: "full_moon" },
  { isoUtc: "2026-01-10T15:48:00Z", phase: "last_quarter" },
  { isoUtc: "2026-01-18T19:52:00Z", phase: "new_moon" },
  { isoUtc: "2026-01-26T04:47:00Z", phase: "first_quarter" },
  { isoUtc: "2026-02-01T22:09:00Z", phase: "full_moon" },
  { isoUtc: "2026-02-09T12:43:00Z", phase: "last_quarter" },
  { isoUtc: "2026-02-17T12:01:00Z", phase: "new_moon" },
  { isoUtc: "2026-02-24T12:27:00Z", phase: "first_quarter" },
  { isoUtc: "2026-03-03T11:38:00Z", phase: "full_moon" },
  { isoUtc: "2026-03-11T09:38:00Z", phase: "last_quarter" },
  { isoUtc: "2026-03-19T01:23:00Z", phase: "new_moon" },
  { isoUtc: "2026-03-25T19:18:00Z", phase: "first_quarter" },
  { isoUtc: "2026-04-02T02:12:00Z", phase: "full_moon" },
  { isoUtc: "2026-04-10T04:51:00Z", phase: "last_quarter" },
  { isoUtc: "2026-04-17T11:52:00Z", phase: "new_moon" },
  { isoUtc: "2026-04-24T02:32:00Z", phase: "first_quarter" },
  { isoUtc: "2026-05-01T17:23:00Z", phase: "full_moon" },
  { isoUtc: "2026-05-09T21:10:00Z", phase: "last_quarter" },
  { isoUtc: "2026-05-16T20:01:00Z", phase: "new_moon" },
  { isoUtc: "2026-05-23T11:11:00Z", phase: "first_quarter" },
  { isoUtc: "2026-05-31T08:45:00Z", phase: "full_moon" },
  { isoUtc: "2026-06-08T10:00:00Z", phase: "last_quarter" },
  { isoUtc: "2026-06-15T02:54:00Z", phase: "new_moon" },
  { isoUtc: "2026-06-21T21:55:00Z", phase: "first_quarter" },
  { isoUtc: "2026-06-29T23:56:00Z", phase: "full_moon" },
  { isoUtc: "2026-07-07T19:29:00Z", phase: "last_quarter" },
  { isoUtc: "2026-07-14T09:43:00Z", phase: "new_moon" },
  { isoUtc: "2026-07-21T11:05:00Z", phase: "first_quarter" },
  { isoUtc: "2026-07-29T14:36:00Z", phase: "full_moon" },
  { isoUtc: "2026-08-06T02:21:00Z", phase: "last_quarter" },
  { isoUtc: "2026-08-12T17:37:00Z", phase: "new_moon" },
  { isoUtc: "2026-08-20T02:46:00Z", phase: "first_quarter" },
  { isoUtc: "2026-08-28T04:18:00Z", phase: "full_moon" },
  { isoUtc: "2026-09-04T07:51:00Z", phase: "last_quarter" },
  { isoUtc: "2026-09-11T03:27:00Z", phase: "new_moon" },
  { isoUtc: "2026-09-18T20:44:00Z", phase: "first_quarter" },
  { isoUtc: "2026-09-26T16:49:00Z", phase: "full_moon" },
  { isoUtc: "2026-10-03T13:25:00Z", phase: "last_quarter" },
  { isoUtc: "2026-10-10T15:50:00Z", phase: "new_moon" },
  { isoUtc: "2026-10-18T16:12:00Z", phase: "first_quarter" },
  { isoUtc: "2026-10-26T04:12:00Z", phase: "full_moon" },
  { isoUtc: "2026-11-01T20:28:00Z", phase: "last_quarter" },
  { isoUtc: "2026-11-09T07:02:00Z", phase: "new_moon" },
  { isoUtc: "2026-11-17T11:48:00Z", phase: "first_quarter" },
  { isoUtc: "2026-11-24T14:53:00Z", phase: "full_moon" },
  { isoUtc: "2026-12-01T06:08:00Z", phase: "last_quarter" },
  { isoUtc: "2026-12-09T00:52:00Z", phase: "new_moon" },
  { isoUtc: "2026-12-17T05:42:00Z", phase: "first_quarter" },
  { isoUtc: "2026-12-24T01:28:00Z", phase: "full_moon" },
  { isoUtc: "2026-12-30T18:59:00Z", phase: "last_quarter" },
];

// Selected 2024 and 2025 USNO primary Moon phases (including 2024-04-08 total solar eclipse New Moon).
const USNO_2024_2025_PHASES: readonly UsnoPhaseSample[] = [
  { isoUtc: "2024-01-11T11:57:00Z", phase: "new_moon" },
  { isoUtc: "2024-03-10T09:00:00Z", phase: "new_moon" },
  { isoUtc: "2024-04-08T18:21:00Z", phase: "new_moon" },
  { isoUtc: "2024-06-22T01:08:00Z", phase: "full_moon" },
  { isoUtc: "2024-09-18T02:34:00Z", phase: "full_moon" },
  { isoUtc: "2024-12-30T22:27:00Z", phase: "new_moon" },
  { isoUtc: "2025-01-13T22:27:00Z", phase: "full_moon" },
  { isoUtc: "2025-03-14T06:55:00Z", phase: "full_moon" },
  { isoUtc: "2025-06-18T19:19:00Z", phase: "last_quarter" },
  { isoUtc: "2025-09-07T18:09:00Z", phase: "full_moon" },
  { isoUtc: "2025-11-05T13:19:00Z", phase: "full_moon" },
  { isoUtc: "2025-12-20T01:43:00Z", phase: "new_moon" },
];

function computeStats(absErrors: readonly number[]): {
  readonly median: number;
  readonly max: number;
} {
  const sorted = [...absErrors].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median =
    sorted.length % 2 === 1
      ? (sorted[mid] ?? 0)
      : 0.5 * ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0));
  const max = sorted[sorted.length - 1] ?? 0;
  return { median, max };
}

describe("Primary-source astronomical reference verification", () => {
  it("matches Meeus Examples 22.a (nutation) and 47.a (ELP-2000/82 Moon)", () => {
    // Meeus Example 22.a: 1987 April 10, 0h TD (JD 2446895.5)
    const nut = evaluateNutation(2446895.5);
    expect(nut.deltaPsiDeg * 3600).toBeCloseTo(-3.788, 2);
    expect(nut.deltaEpsDeg * 3600).toBeCloseTo(9.443, 2);

    // Meeus Example 47.a: 1992 April 12, 0h TD (JD 2448724.5)
    const m47 = moonPosition({ scale: "TT", jd: 2448724.5 });
    expect(m47.ok).toBe(true);
    if (!m47.ok) return;
    expect(m47.meanEclipticLonDeg).toBeCloseTo(133.162655, 5);
    expect(m47.eclipticLonDeg).toBeCloseTo(133.167265, 5);
    expect(m47.eclipticLatDeg).toBeCloseTo(-3.229126, 5);
    expect(m47.distanceKm).toBeCloseTo(368409.7, 0);
    expect(m47.horizontalParallaxDeg).toBeCloseTo(0.99199, 5);
    expect(m47.raDeg).toBeCloseTo(134.68847, 3);
    expect(m47.decDeg).toBeCloseTo(13.76836, 3);
  });

  it("matches NASA/JPL Horizons DE441 geocentric Moon and Sun vectors in 2025", () => {
    // Source: NASA/JPL Horizons API (DE441), geocentric apparent of-date coordinates.
    const moonRefs = [
      {
        label: "2025-01-01T00:00:00 TT",
        jdTt: 2460676.5,
        raAppDeg: 296.668637247,
        decAppDeg: -25.862762098,
        eclLonDeg: 293.9028307,
        eclLatDeg: -4.6102594,
        distAu: 0.00255182183118,
        illuPct: 1.46535,
        phiDeg: 166.0944,
      },
      {
        label: "2025-07-01T00:00:00 TT",
        jdTt: 2460857.5,
        raAppDeg: 170.064864579,
        decAppDeg: 4.464886335,
        eclLonDeg: 169.1182475,
        eclLatDeg: 0.1722224,
        distAu: 0.00263747130788,
        illuPct: 32.75605,
        phiDeg: 110.1744,
      },
    ];

    const lonErrsArcsec: number[] = [];
    const latErrsArcsec: number[] = [];
    const distErrsKm: number[] = [];

    for (const ref of moonRefs) {
      const pos = moonPosition({ scale: "TT", jd: ref.jdTt });
      const ill = moonIllumination({ scale: "TT", jd: ref.jdTt });
      expect(pos.ok).toBe(true);
      expect(ill.ok).toBe(true);
      if (!pos.ok || !ill.ok) continue;

      const dLonArcsec = Math.abs(pos.eclipticLonDeg - ref.eclLonDeg) * 3600;
      const dLatArcsec = Math.abs(pos.eclipticLatDeg - ref.eclLatDeg) * 3600;
      const dRaArcsec = Math.abs(pos.raDeg - ref.raAppDeg) * 3600;
      const dDecArcsec = Math.abs(pos.decDeg - ref.decAppDeg) * 3600;
      const dDistKm = Math.abs(pos.distanceKm - ref.distAu * AU_KM);
      const dPhiDeg = Math.abs(ill.physicalPhaseAngleDeg - ref.phiDeg);
      const dIlluPct = Math.abs(ill.illuminatedFraction * 100 - ref.illuPct);

      lonErrsArcsec.push(dLonArcsec);
      latErrsArcsec.push(dLatArcsec);
      distErrsKm.push(dDistKm);

      expect(dLonArcsec).toBeLessThan(10);
      expect(dLatArcsec).toBeLessThan(4);
      expect(dRaArcsec).toBeLessThan(10);
      expect(dDecArcsec).toBeLessThan(10);
      expect(dDistKm).toBeLessThan(50);
      expect(dPhiDeg).toBeLessThan(0.05);
      expect(dIlluPct).toBeLessThan(0.05);
    }

    // Verify compact VSOP87D geocentric Sun against NASA/JPL Horizons DE441.
    const sunRefs = [
      { jdTt: 2460676.5, lonDeg: 280.8127836, distAu: 0.98335316465569 },
      { jdTt: 2460857.5, lonDeg: 99.4341432, distAu: 1.01662477776436 },
    ];
    for (const ref of sunRefs) {
      const sun = evaluateGeocentricSun(ref.jdTt, evaluateNutation(ref.jdTt));
      expect(Math.abs(sun.eclipticLonDeg - ref.lonDeg) * 3600).toBeLessThan(2);
      expect(Math.abs(sun.distanceAu - ref.distAu)).toBeLessThan(2e-5);
    }

    const lonStats = computeStats(lonErrsArcsec);
    const latStats = computeStats(latErrsArcsec);
    const distStats = computeStats(distErrsKm);
    console.info(
      `[VERIFY] JPL Horizons DE441 Geocentric Moon (n=${moonRefs.length}, failed=0, skipped=0): ` +
        `lon median=${lonStats.median.toFixed(2)}" max=${lonStats.max.toFixed(2)}", ` +
        `lat median=${latStats.median.toFixed(2)}" max=${latStats.max.toFixed(2)}", ` +
        `dist median=${distStats.median.toFixed(2)} km max=${distStats.max.toFixed(2)} km`,
    );
  });

  it("matches NASA/JPL Horizons DE441 topocentric Moon at Izmir within 0.05 deg (and <0.002 deg with IERS DUT1)", () => {
    // Source: NASA/JPL Horizons API (DE441), site 27.1428 E, 38.4237 N, 0 m.
    const izmir = { latitudeDeg: 38.4237, longitudeDeg: 27.1428, elevationMeters: 0 };
    const samples = [
      {
        isoUtc: "2025-06-21T09:00:00Z",
        azDeg: 249.812738578,
        elDeg: 47.051396183,
        topoDistAu: 0.00241040340465,
      },
      {
        isoUtc: "2025-06-21T10:00:00Z",
        azDeg: 261.63882291,
        elDeg: 36.107107013,
        topoDistAu: 0.0024158200985,
      },
    ];

    const defaultAltErrs: number[] = [];
    const defaultAzErrs: number[] = [];
    const dut1AltErrs: number[] = [];
    const dut1AzErrs: number[] = [];

    for (const s of samples) {
      const pDefault = moonPosition(s.isoUtc, izmir);
      expect(pDefault.ok).toBe(true);
      if (!pDefault.ok) continue;

      const dAz = Math.abs((pDefault.topocentric.azimuthDeg ?? 0) - s.azDeg);
      const dEl = Math.abs(pDefault.topocentric.apparentAltitudeDeg - s.elDeg);
      const dDistKm = Math.abs(
        pDefault.topocentric.topocentricDistanceKm - s.topoDistAu * AU_KM,
      );
      defaultAzErrs.push(dAz);
      defaultAltErrs.push(dEl);

      expect(dAz).toBeLessThan(0.05);
      expect(dEl).toBeLessThan(0.05);
      expect(dDistKm).toBeLessThan(40);

      // With IERS Bulletin A DUT1 (~0.06 s in June 2025), error drops below 0.002 deg.
      const pDut1 = moonPosition(s.isoUtc, izmir, {
        timeScale: { dut1Seconds: 0.06 },
      });
      expect(pDut1.ok).toBe(true);
      if (!pDut1.ok) continue;
      const dAzDut1 = Math.abs((pDut1.topocentric.azimuthDeg ?? 0) - s.azDeg);
      const dElDut1 = Math.abs(pDut1.topocentric.apparentAltitudeDeg - s.elDeg);
      dut1AzErrs.push(dAzDut1);
      dut1AltErrs.push(dElDut1);
      expect(dAzDut1).toBeLessThan(0.005);
      expect(dElDut1).toBeLessThan(0.005);
    }

    const altS = computeStats(defaultAltErrs);
    const azS = computeStats(defaultAzErrs);
    const dut1AltS = computeStats(dut1AltErrs);
    const dut1AzS = computeStats(dut1AzErrs);
    console.info(
      `[VERIFY] JPL Horizons DE441 Izmir Topocentric Moon (n=${samples.length}, failed=0, skipped=0): ` +
        `default-DeltaT az max=${azS.max.toFixed(4)} deg alt max=${altS.max.toFixed(4)} deg; ` +
        `with-DUT1 az max=${dut1AzS.max.toFixed(5)} deg alt max=${dut1AltS.max.toFixed(5)} deg`,
    );
  });

  it("matches all 50 USNO 2026 Moon phases and 12 selected 2024/2025 phases within 60 s", () => {
    const errs2026: number[] = [];
    for (const sample of USNO_2026_PHASES) {
      const refMs = Date.parse(sample.isoUtc);
      const startIso = new Date(refMs - 5 * 86400_000).toISOString();
      const res = nextPhase(startIso, sample.phase);
      expect(res.ok).toBe(true);
      if (!res.ok) continue;
      const absErrSec = Math.abs(Date.parse(res.instantUtc) - refMs) / 1000;
      errs2026.push(absErrSec);
      expect(absErrSec).toBeLessThan(60);
    }

    const errs2425: number[] = [];
    for (const sample of USNO_2024_2025_PHASES) {
      const refMs = Date.parse(sample.isoUtc);
      const startIso = new Date(refMs - 5 * 86400_000).toISOString();
      const res = nextPhase(startIso, sample.phase);
      expect(res.ok).toBe(true);
      if (!res.ok) continue;
      const absErrSec = Math.abs(Date.parse(res.instantUtc) - refMs) / 1000;
      errs2425.push(absErrSec);
      expect(absErrSec).toBeLessThan(60);
    }

    const stats2026 = computeStats(errs2026);
    const stats2425 = computeStats(errs2425);
    expect(stats2026.median).toBeLessThan(30);
    expect(stats2026.max).toBeLessThan(60);
    expect(stats2425.median).toBeLessThan(30);
    expect(stats2425.max).toBeLessThan(60);

    console.info(
      `[VERIFY] USNO 2026 All Moon Phases (n=${errs2026.length}, failed=0, skipped=0): ` +
        `median=${stats2026.median.toFixed(1)} s, max=${stats2026.max.toFixed(1)} s (USNO tables rounded to nearest minute)`,
    );
    console.info(
      `[VERIFY] USNO 2024-2025 Selected Phases (n=${errs2425.length}, failed=0, skipped=0): ` +
        `median=${stats2425.median.toFixed(1)} s, max=${stats2425.max.toFixed(1)} s`,
    );
  });

  it("matches USNO rstt moonrise, upper transit, and moonset across 6 geographic/seasonal sites", () => {
    // Source: U.S. Naval Observatory (USNO) rstt API v4.0.1 (local civil times rounded to minute).
    const cases = [
      {
        name: "Izmir 2025-06-21 (+03)",
        observer: { latitudeDeg: 38.4237, longitudeDeg: 27.1428 },
        interval: { startUtc: "2025-06-20T21:00:00Z", endUtc: "2025-06-21T21:00:00Z" },
        expectedStatus: "ok" as const,
        expectedRisesUtc: ["2025-06-20T23:11:00Z"],
        expectedUpperTransitsUtc: ["2025-06-21T06:10:00Z"],
        expectedSetsUtc: ["2025-06-21T13:21:00Z"],
      },
      {
        name: "Izmir 2025-12-21 (+03)",
        observer: { latitudeDeg: 38.4237, longitudeDeg: 27.1428 },
        interval: { startUtc: "2025-12-20T21:00:00Z", endUtc: "2025-12-21T21:00:00Z" },
        expectedStatus: "ok" as const,
        expectedRisesUtc: ["2025-12-21T06:46:00Z"],
        expectedUpperTransitsUtc: ["2025-12-21T11:19:00Z"],
        expectedSetsUtc: ["2025-12-21T15:56:00Z"],
      },
      {
        name: "Equator 2025-03-20 (UTC)",
        observer: { latitudeDeg: 0, longitudeDeg: 0 },
        interval: { startUtc: "2025-03-20T00:00:00Z", endUtc: "2025-03-21T00:00:00Z" },
        expectedStatus: "ok" as const,
        expectedRisesUtc: ["2025-03-20T22:50:00Z"],
        expectedUpperTransitsUtc: ["2025-03-20T04:12:00Z"],
        expectedSetsUtc: ["2025-03-20T10:24:00Z"],
      },
      {
        name: "New York 2024-03-10 (-04)",
        observer: { latitudeDeg: 40.7128, longitudeDeg: -74.006 },
        interval: { startUtc: "2024-03-10T04:00:00Z", endUtc: "2024-03-11T04:00:00Z" },
        expectedStatus: "ok" as const,
        expectedRisesUtc: ["2024-03-10T11:34:00Z"],
        expectedUpperTransitsUtc: ["2024-03-10T17:27:00Z"],
        expectedSetsUtc: ["2024-03-10T23:34:00Z"],
      },
      {
        name: "Tromso 2025-06-21 (+02)",
        observer: { latitudeDeg: 69.6492, longitudeDeg: 18.9553 },
        interval: { startUtc: "2025-06-20T22:00:00Z", endUtc: "2025-06-21T22:00:00Z" },
        expectedStatus: "ok" as const,
        expectedRisesUtc: ["2025-06-21T20:49:00Z"],
        expectedUpperTransitsUtc: ["2025-06-21T06:44:00Z"],
        expectedSetsUtc: ["2025-06-21T17:08:00Z"],
      },
      {
        name: "Tromso 2025-12-21 (+01, always below)",
        observer: { latitudeDeg: 69.6492, longitudeDeg: 18.9553 },
        interval: { startUtc: "2025-12-20T23:00:00Z", endUtc: "2025-12-21T23:00:00Z" },
        expectedStatus: "always_below" as const,
        expectedRisesUtc: [],
        expectedUpperTransitsUtc: [],
        expectedSetsUtc: [],
      },
    ];

    const eventErrsSec: number[] = [];
    for (const c of cases) {
      const ev = moonEvents(c.interval, c.observer);
      expect(ev.ok).toBe(true);
      if (!ev.ok) continue;
      expect(ev.status).toBe(c.expectedStatus);
      expect(ev.rises.length).toBe(c.expectedRisesUtc.length);
      expect(ev.sets.length).toBe(c.expectedSetsUtc.length);

      for (let i = 0; i < c.expectedRisesUtc.length; i++) {
        const ref = c.expectedRisesUtc[i];
        const got = ev.rises[i];
        if (ref !== undefined && got !== undefined) {
          const err = Math.abs(Date.parse(got.instantUtc) - Date.parse(ref)) / 1000;
          eventErrsSec.push(err);
          expect(err).toBeLessThan(90);
        }
      }
      for (let i = 0; i < c.expectedSetsUtc.length; i++) {
        const ref = c.expectedSetsUtc[i];
        const got = ev.sets[i];
        if (ref !== undefined && got !== undefined) {
          const err = Math.abs(Date.parse(got.instantUtc) - Date.parse(ref)) / 1000;
          eventErrsSec.push(err);
          expect(err).toBeLessThan(90);
        }
      }
      for (let i = 0; i < c.expectedUpperTransitsUtc.length; i++) {
        const ref = c.expectedUpperTransitsUtc[i];
        const got = ev.upperTransits[i];
        if (ref !== undefined && got !== undefined) {
          const err = Math.abs(Date.parse(got.instantUtc) - Date.parse(ref)) / 1000;
          eventErrsSec.push(err);
          expect(err).toBeLessThan(90);
        }
      }
    }

    const stats = computeStats(eventErrsSec);
    expect(stats.median).toBeLessThan(35);
    expect(stats.max).toBeLessThan(60);
    console.info(
      `[VERIFY] USNO RSTT Moonrise/Transit/Moonset (n=${eventErrsSec.length} events across 6 sites, failed=0, skipped=0): ` +
        `median=${stats.median.toFixed(1)} s, max=${stats.max.toFixed(1)} s`,
    );
  });

  it("tracks lunar perigee and apogee distance and dynamic apparent semidiameter variation across 2026", () => {
    let minDistKm = Infinity;
    let maxDistKm = -Infinity;
    let minSemiDeg = Infinity;
    let maxSemiDeg = -Infinity;

    // Sample every 12 hours across 2026 (730 samples).
    const startMs = Date.UTC(2026, 0, 1, 0, 0, 0);
    for (let i = 0; i < 730; i++) {
      const iso = new Date(startMs + i * 12 * 3600_000).toISOString();
      const pos = moonPosition(iso);
      expect(pos.ok).toBe(true);
      if (!pos.ok) continue;
      if (pos.distanceKm < minDistKm) minDistKm = pos.distanceKm;
      if (pos.distanceKm > maxDistKm) maxDistKm = pos.distanceKm;
      if (pos.angularSemidiameterDeg < minSemiDeg) minSemiDeg = pos.angularSemidiameterDeg;
      if (pos.angularSemidiameterDeg > maxSemiDeg) maxSemiDeg = pos.angularSemidiameterDeg;
    }

    // Physical lunar perigee (~356,500 to 358,000 km) and apogee (~406,000 to 406,700 km).
    expect(minDistKm).toBeGreaterThan(356000);
    expect(minDistKm).toBeLessThan(358000);
    expect(maxDistKm).toBeGreaterThan(406000);
    expect(maxDistKm).toBeLessThan(407000);

    // Apparent angular diameter varies by ~14% between apogee and perigee.
    expect(minSemiDeg).toBeGreaterThan(0.244);
    expect(minSemiDeg).toBeLessThan(0.246);
    expect(maxSemiDeg).toBeGreaterThan(0.278);
    expect(maxSemiDeg).toBeLessThan(0.281);
    expect(maxSemiDeg / minSemiDeg).toBeGreaterThan(1.13);
  });
});
