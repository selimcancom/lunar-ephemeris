import { describe, expect, it } from "vitest";
import {
  moonEvents,
  moonlessWindows,
  moonPosition,
  type GeocentricLunarState,
} from "../src/index.js";

describe("moonEvents: rises, sets, upper/lower transits, polar and DST edge cases", () => {
  const izmir = { latitudeDeg: 38.4237, longitudeDeg: 27.1428, elevationMeters: 0 };
  const tromso = { latitudeDeg: 69.6492, longitudeDeg: 18.9553, elevationMeters: 0 };

  it("accepts utcDate and CivilDate shorthands as well as half-open UTC intervals", () => {
    const byStr = moonEvents({ utcDate: "2026-01-10" }, izmir);
    const byObj = moonEvents({ year: 2026, month: 1, day: 10 }, izmir);
    const byInt = moonEvents(
      { startUtc: "2026-01-10T00:00:00Z", endUtc: "2026-01-11T00:00:00Z" },
      izmir,
    );
    expect(byStr.ok && byObj.ok && byInt.ok).toBe(true);
    if (!byStr.ok || !byObj.ok || !byInt.ok) return;

    expect(byStr.rises.map((e) => e.instantUtc)).toEqual(
      byInt.rises.map((e) => e.instantUtc),
    );
    expect(byObj.sets.map((e) => e.instantUtc)).toEqual(
      byInt.sets.map((e) => e.instantUtc),
    );
    expect(byStr.upperTransits.map((e) => e.instantUtc)).toEqual(
      byObj.upperTransits.map((e) => e.instantUtc),
    );
    expect(byStr.lowerTransits.map((e) => e.instantUtc)).toEqual(
      byInt.lowerTransits.map((e) => e.instantUtc),
    );
  });

  it("handles 0 moonrises in a 24h day, 2 moonrises in a single day, and 25h DST fall-back days", () => {
    // 0 rises in Izmir on 2026-01-12 (1 set, 1 upper transit, 0 rises).
    const zeroRise = moonEvents({ utcDate: "2026-01-12" }, izmir);
    expect(zeroRise.ok).toBe(true);
    if (!zeroRise.ok) return;
    expect(zeroRise.status).toBe("ok");
    expect(zeroRise.rises.length).toBe(0);
    expect(zeroRise.sets.length).toBe(1);

    // 2 moonrises inside a single 24h UTC day at Tromso (2025-06-16, rapid northward lunar motion).
    const twoRises24h = moonEvents({ utcDate: "2025-06-16" }, tromso);
    expect(twoRises24h.ok).toBe(true);
    if (!twoRises24h.ok) return;
    expect(twoRises24h.status).toBe("ok");
    expect(twoRises24h.rises.length).toBe(2);

    // 25-hour fall-back DST interval in New York (America/New_York 2024-11-03 04:00Z to 2024-11-04 05:00Z)
    const ny = { latitudeDeg: 40.7128, longitudeDeg: -74.006 };
    const dstFallBack = moonEvents(
      { startUtc: "2024-11-03T04:00:00Z", endUtc: "2024-11-04T05:00:00Z" },
      ny,
    );
    expect(dstFallBack.ok).toBe(true);
    if (!dstFallBack.ok) return;
    expect(dstFallBack.status).toBe("ok");
    expect(dstFallBack.rises.length).toBeGreaterThanOrEqual(1);
    expect(dstFallBack.sets.length).toBeGreaterThanOrEqual(1);

    // 25-hour window straddling two upper transits (when lunar day < 25h).
    const baseUt = dstFallBack.upperTransits[0];
    expect(baseUt).toBeDefined();
    if (baseUt !== undefined) {
      const start25 = new Date(Date.parse(baseUt.instantUtc) - 120_000).toISOString();
      const end25 = new Date(Date.parse(start25) + 25 * 3600_000).toISOString();
      const twoUts = moonEvents({ startUtc: start25, endUtc: end25 }, ny);
      expect(twoUts.ok).toBe(true);
      if (!twoUts.ok) return;
      expect(twoUts.upperTransits.length).toBe(2);
    }

    // 23-hour spring-forward DST day in New York (2024-03-10 05:00Z to 2024-03-11 04:00Z).
    const dstSpringForward = moonEvents(
      { startUtc: "2024-03-10T05:00:00Z", endUtc: "2024-03-11T04:00:00Z" },
      ny,
    );
    expect(dstSpringForward.ok).toBe(true);
    if (!dstSpringForward.ok) return;
    expect(dstSpringForward.status).toBe("ok");
    expect(dstSpringForward.rises.length).toBe(1);
    expect(dstSpringForward.sets.length).toBe(1);
  });

  it("reports distinct always_above, always_below, and no_crossing statuses cleanly", () => {
    // Circumpolar Moon in Tromso on 2025-06-22 (major lunar standstill high northern declination).
    const alwaysAbove = moonEvents({ utcDate: "2025-06-22" }, tromso);
    expect(alwaysAbove.ok).toBe(true);
    if (!alwaysAbove.ok) return;
    expect(alwaysAbove.status).toBe("always_above");
    expect(alwaysAbove.rises.length).toBe(0);
    expect(alwaysAbove.sets.length).toBe(0);
    expect(alwaysAbove.minHorizonResidualDeg).toBeGreaterThan(0);
    expect(alwaysAbove.upperTransits.length).toBe(1);
    expect(alwaysAbove.lowerTransits.length).toBe(1);
    expect(alwaysAbove.lowerTransits[0]?.aboveHorizon).toBe(true);

    // Moon continuously below horizon in Tromso on 2025-12-21.
    const alwaysBelow = moonEvents({ utcDate: "2025-12-21" }, tromso);
    expect(alwaysBelow.ok).toBe(true);
    if (!alwaysBelow.ok) return;
    expect(alwaysBelow.status).toBe("always_below");
    expect(alwaysBelow.rises.length).toBe(0);
    expect(alwaysBelow.sets.length).toBe(0);
    expect(alwaysBelow.maxHorizonResidualDeg).toBeLessThan(0);
    expect(alwaysBelow.upperTransits[0]?.aboveHorizon).toBe(false);

    // Tangent graze (no_crossing): set horizonAltitudeDeg equal to exact refined maximum residual.
    const shortWin = {
      startUtc: "2025-06-21T05:00:00Z",
      endUtc: "2025-06-21T07:30:00Z",
    };
    const probe = moonEvents(shortWin, izmir, {
      refraction: "none",
      limb: "center",
    });
    expect(probe.ok).toBe(true);
    if (!probe.ok) return;
    const tangent = moonEvents(shortWin, izmir, {
      refraction: "none",
      limb: "center",
      horizonAltitudeDeg: probe.maxHorizonResidualDeg,
    });
    expect(tangent.ok).toBe(true);
    if (!tangent.ok) return;
    expect(tangent.status).toBe("no_crossing");
    expect(tangent.rises.length).toBe(0);
    expect(tangent.sets.length).toBe(0);
  });

  it("detects grazing moonrise and moonset even with coarse scan step via extremum refinement", () => {
    // Use the known upper transit on 2025-06-21 at Izmir and set horizonAltitudeDeg 0.03 deg below peak.
    const win = {
      startUtc: "2025-06-21T05:30:00Z",
      endUtc: "2025-06-21T07:00:00Z",
    };
    const probe = moonEvents(win, izmir, {
      refraction: "none",
      limb: "center",
    });
    expect(probe.ok).toBe(true);
    if (!probe.ok) return;

    const peakDeg = probe.maxHorizonResidualDeg;
    const graze = moonEvents(win, izmir, {
      refraction: "none",
      limb: "center",
      horizonAltitudeDeg: peakDeg - 0.005,
      scanStepMinutes: 30, // Adjacent 22.5-min grid samples are strictly below peak!
    });
    expect(graze.ok).toBe(true);
    if (!graze.ok) return;
    expect(graze.status).toBe("ok");
    expect(graze.rises.length).toBe(1);
    expect(graze.sets.length).toBe(1);
    expect(
      Date.parse(graze.sets[0]?.instantUtc ?? "") -
        Date.parse(graze.rises[0]?.instantUtc ?? ""),
    ).toBeGreaterThan(0);

    // Also test downward grazing dip (minimum just below threshold between coarse samples).
    const lowWin = {
      startUtc: "2025-06-21T17:30:00Z",
      endUtc: "2025-06-21T19:30:00Z",
    };
    const lowProbe = moonEvents(lowWin, izmir, {
      refraction: "none",
      limb: "center",
    });
    expect(lowProbe.ok).toBe(true);
    if (!lowProbe.ok) return;
    const dipGraze = moonEvents(lowWin, izmir, {
      refraction: "none",
      limb: "center",
      horizonAltitudeDeg: lowProbe.minHorizonResidualDeg + 0.005,
      scanStepMinutes: 30,
    });
    expect(dipGraze.ok).toBe(true);
    if (!dipGraze.ok) return;
    expect(dipGraze.status).toBe("ok");
    expect(dipGraze.sets.length).toBe(1);
    expect(dipGraze.rises.length).toBe(1);

    // Also test exact grid-point zero crossing (r0 === 0) on both rising and setting intervals.
    const riseProbePos = moonPosition("2025-06-21T01:00:00Z", izmir, {
      refraction: "none",
    });
    const setProbePos = moonPosition("2025-06-21T10:00:00Z", izmir, {
      refraction: "none",
    });
    expect(riseProbePos.ok && setProbePos.ok).toBe(true);
    if (!riseProbePos.ok || !setProbePos.ok) return;

    const exactRiseGrid = moonEvents(
      { startUtc: "2025-06-21T01:00:00Z", endUtc: "2025-06-21T02:00:00Z" },
      izmir,
      {
        refraction: "none",
        limb: "center",
        horizonAltitudeDeg: riseProbePos.topocentric.geometricAltitudeDeg,
      },
    );
    const exactSetGrid = moonEvents(
      { startUtc: "2025-06-21T10:00:00Z", endUtc: "2025-06-21T11:00:00Z" },
      izmir,
      {
        refraction: "none",
        limb: "center",
        horizonAltitudeDeg: setProbePos.topocentric.geometricAltitudeDeg,
      },
    );
    expect(exactRiseGrid.ok && exactSetGrid.ok).toBe(true);
    if (!exactRiseGrid.ok || !exactSetGrid.ok) return;
    expect(exactRiseGrid.rises.length).toBe(1);
    expect(exactSetGrid.sets.length).toBe(1);
  });

  it("supports limb options (upper, center, lower), includeHorizonDip, and custom refractionAtHorizonArcmin", () => {
    const mountain = { latitudeDeg: 38.4237, longitudeDeg: 27.1428, elevationMeters: 2500 };
    const interval = { utcDate: "2026-01-03" };

    const upper = moonEvents(interval, mountain, { limb: "upper" });
    const center = moonEvents(interval, mountain, { limb: "center" });
    const lower = moonEvents(interval, mountain, { limb: "lower" });
    const withDip = moonEvents(interval, mountain, {
      limb: "upper",
      includeHorizonDip: true,
    });
    const noRefr = moonEvents(interval, mountain, {
      limb: "upper",
      refractionAtHorizonArcmin: 0,
    });

    expect(upper.ok && center.ok && lower.ok && withDip.ok && noRefr.ok).toBe(true);
    if (!upper.ok || !center.ok || !lower.ok || !withDip.ok || !noRefr.ok) return;

    const riseUpper = Date.parse(upper.rises[0]?.instantUtc ?? "");
    const riseCenter = Date.parse(center.rises[0]?.instantUtc ?? "");
    const riseLower = Date.parse(lower.rises[0]?.instantUtc ?? "");
    const riseDip = Date.parse(withDip.rises[0]?.instantUtc ?? "");
    const riseNoRefr = Date.parse(noRefr.rises[0]?.instantUtc ?? "");

    // Upper limb rises earliest, then center, then lower limb; horizon dip makes rise even earlier; zero refraction makes rise later.
    expect(riseDip).toBeLessThan(riseUpper);
    expect(riseUpper).toBeLessThan(riseCenter);
    expect(riseCenter).toBeLessThan(riseLower);
    expect(riseNoRefr).toBeGreaterThan(riseUpper);
  });
});

describe("moonlessWindows: intersecting dark intervals with lunar altitude and illumination", () => {
  const izmir = { latitudeDeg: 38.4237, longitudeDeg: 27.1428, elevationMeters: 0 };

  it("returns empty windows for empty candidateIntervals without throwing", () => {
    const res = moonlessWindows([], izmir);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.windows).toEqual([]);
    expect(res.totalDurationSeconds).toBe(0);
  });

  it("aligns moonless window boundaries with moonEvents moonset and moonrise timestamps", () => {
    // On 2025-06-20/21 at Izmir: Moon rises at 2025-06-20T23:11:18Z (2025-06-21 02:11 +03).
    const darkNight = [
      { startUtc: "2025-06-20T19:30:00Z", endUtc: "2025-06-21T01:30:00Z" },
    ];
    const events = moonEvents(darkNight[0]!, izmir);
    const windows = moonlessWindows(darkNight, izmir);

    expect(events.ok && windows.ok).toBe(true);
    if (!events.ok || !windows.ok) return;

    expect(events.rises.length).toBe(1);
    expect(windows.windows.length).toBe(1);

    const w = windows.windows[0]!;
    expect(w.startUtc).toBe("2025-06-20T19:30:00Z");
    const riseDiffSec =
      Math.abs(
        Date.parse(w.endUtc) - Date.parse(events.rises[0]!.instantUtc),
      ) / 1000;
    expect(riseDiffSec).toBeLessThan(0.5);
    expect(w.durationSeconds).toBeCloseTo(
      (Date.parse(w.endUtc) - Date.parse(w.startUtc)) / 1000,
      1,
    );
    expect(w.maxMoonAltitudeDeg).toBeLessThanOrEqual(0.05);
    expect(windows.totalDurationSeconds).toBeCloseTo(w.durationSeconds, 6);
  });

  it("merges unsorted, overlapping, and touching candidate intervals and enforces minDurationSeconds", () => {
    // Split the same dark night into unsorted overlapping/touching pieces plus a short separate sliver.
    const candidates = [
      { startUtc: "2025-06-20T21:00:00Z", endUtc: "2025-06-21T01:30:00Z" },
      { startUtc: "2025-06-20T19:30:00Z", endUtc: "2025-06-20T21:00:00Z" },
      { startUtc: "2025-06-20T20:00:00Z", endUtc: "2025-06-20T21:30:00Z" },
    ];

    const res = moonlessWindows(candidates, izmir, {
      minDurationSeconds: 3600,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.windows.length).toBe(1);
    expect(res.windows[0]?.startUtc).toBe("2025-06-20T19:30:00Z");

    // Demand a longer minDurationSeconds than the actual moonless span (~3h 41m = ~13278 s).
    const filtered = moonlessWindows(candidates, izmir, {
      minDurationSeconds: 15000,
    });
    expect(filtered.ok).toBe(true);
    if (!filtered.ok) return;
    expect(filtered.windows.length).toBe(0);
    expect(filtered.totalDurationSeconds).toBe(0);
  });

  it("supports maxAltitudeDeg, all altitudeReference modes, and maxIlluminatedFraction in and/or modes", () => {
    const night = [
      { startUtc: "2025-06-20T19:30:00Z", endUtc: "2025-06-21T01:30:00Z" },
    ];
    // On this night Moon illuminatedFraction is ~0.24 decreasing toward ~0.22.
    const centerGeom = moonlessWindows(night, izmir, {
      maxAltitudeDeg: -5,
      altitudeReference: "center_geometric",
    });
    const centerApp = moonlessWindows(night, izmir, {
      maxAltitudeDeg: 5,
      altitudeReference: "center_apparent",
    });
    const upperHigh = moonlessWindows(night, izmir, {
      maxAltitudeDeg: 10,
      altitudeReference: "upper_limb_apparent",
    });
    expect(centerGeom.ok && centerApp.ok && upperHigh.ok).toBe(true);
    if (!centerGeom.ok || !centerApp.ok || !upperHigh.ok) return;

    // Stricter maxAltitudeDeg (-5 deg) yields shorter window than +5 deg or +10 deg.
    expect(centerGeom.totalDurationSeconds).toBeLessThan(
      centerApp.totalDurationSeconds,
    );
    expect(centerApp.totalDurationSeconds).toBeLessThan(
      upperHigh.totalDurationSeconds,
    );

    // Mid-night illumination threshold: check exact transition across illuminatedFraction.
    // On 2025-07-01 18:00Z to 2025-07-02 04:00Z, Moon sets around 21:03Z while illuminatedFraction
    // increases smoothly from ~0.391 to ~0.431. Setting maxIlluminatedFraction = 0.415 trims the
    // moonless window mid-night in "and" mode where BOTH altitude and illumination spans overlap!
    const waxingNight = [
      { startUtc: "2025-07-01T18:00:00Z", endUtc: "2025-07-02T04:00:00Z" },
    ];
    const startPos = moonPosition(waxingNight[0]!.startUtc, izmir);
    expect(startPos.ok).toBe(true);

    const partialAnd = moonlessWindows(waxingNight, izmir, {
      maxAltitudeDeg: 0,
      maxIlluminatedFraction: 0.415,
      illuminationMode: "and",
    });
    const fullAltOnly = moonlessWindows(waxingNight, izmir, {
      maxAltitudeDeg: 0,
    });
    expect(partialAnd.ok && fullAltOnly.ok).toBe(true);
    if (!partialAnd.ok || !fullAltOnly.ok) return;
    expect(partialAnd.windows.length).toBe(1);
    expect(partialAnd.totalDurationSeconds).toBeGreaterThan(0);
    expect(partialAnd.totalDurationSeconds).toBeLessThan(
      fullAltOnly.totalDurationSeconds,
    );
    expect(partialAnd.windows[0]!.maxIlluminatedFraction).toBeLessThanOrEqual(
      0.4155,
    );

    // With maxIlluminatedFraction = 0.05 in "and" mode on a ~40%-lit night -> zero windows.
    const strictAnd = moonlessWindows(waxingNight, izmir, {
      maxAltitudeDeg: 0,
      maxIlluminatedFraction: 0.05,
      illuminationMode: "and",
    });
    expect(strictAnd.ok).toBe(true);
    if (!strictAnd.ok) return;
    expect(strictAnd.windows.length).toBe(0);

    // With maxIlluminatedFraction = 0.99 in "or" mode -> entire candidate interval qualifies.
    const looseOr = moonlessWindows(waxingNight, izmir, {
      maxAltitudeDeg: 0,
      maxIlluminatedFraction: 0.99,
      illuminationMode: "or",
    });
    expect(looseOr.ok).toBe(true);
    if (!looseOr.ok) return;
    expect(looseOr.windows.length).toBe(1);
    expect(looseOr.totalDurationSeconds).toBeCloseTo(10 * 3600, 1);

    // Grazing peak and grazing trough inside moonlessWindows with coarse scanStepMinutes: 30.
    const peakWin = [
      { startUtc: "2025-06-21T05:30:00Z", endUtc: "2025-06-21T07:00:00Z" },
    ];
    const peakProbe = moonEvents(peakWin[0]!, izmir, {
      refraction: "none",
      limb: "center",
    });
    expect(peakProbe.ok).toBe(true);
    if (!peakProbe.ok) return;
    const grazePeakWin = moonlessWindows(peakWin, izmir, {
      altitudeReference: "center_geometric",
      maxAltitudeDeg: peakProbe.maxHorizonResidualDeg - 0.005,
      scanStepMinutes: 30,
    });
    expect(grazePeakWin.ok).toBe(true);
    if (!grazePeakWin.ok) return;
    // Moon briefly pokes above threshold at culmination, splitting the candidate into 2 windows.
    expect(grazePeakWin.windows.length).toBe(2);

    const lowWin = [
      { startUtc: "2025-06-21T17:30:00Z", endUtc: "2025-06-21T19:30:00Z" },
    ];
    const lowProbe = moonEvents(lowWin[0]!, izmir, {
      refraction: "none",
      limb: "center",
    });
    expect(lowProbe.ok).toBe(true);
    if (!lowProbe.ok) return;
    const grazeDipWin = moonlessWindows(lowWin, izmir, {
      altitudeReference: "center_geometric",
      maxAltitudeDeg: lowProbe.minHorizonResidualDeg + 0.005,
      scanStepMinutes: 30,
    });
    expect(grazeDipWin.ok).toBe(true);
    if (!grazeDipWin.ok) return;
    // Moon briefly dips below threshold at lower culmination, yielding 1 short window.
    expect(grazeDipWin.windows.length).toBe(1);
    expect(grazeDipWin.totalDurationSeconds).toBeGreaterThan(0);

    // Custom provider testing moonlessWindows.
    const fixedState = (): GeocentricLunarState => ({
      eclipticLonDeg: 10,
      eclipticLatDeg: 0,
      distanceKm: 384400,
    });
    const customWin = moonlessWindows(night, izmir, {
      lunarStateProvider: fixedState,
    });
    expect(customWin.ok).toBe(true);
    if (!customWin.ok) return;
    expect(customWin.metadata.coverage).toBe("custom");
  });
});
