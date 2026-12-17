import { describe, expect, it } from "vitest";
import {
  MOON_MEAN_RADIUS_KM,
  moonIllumination,
  moonPosition,
  nextPhase,
  WGS84_EQUATORIAL_RADIUS_KM,
  type GeocentricLunarState,
} from "../src/index.js";
import { classifyMoonPhaseName } from "../src/position.js";

describe("moonPosition and topocentric WGS-84 parallax", () => {
  it("computes geocentric coordinates without observer and sets topocentric to null", () => {
    const res = moonPosition("2026-01-03T10:03:00Z");
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.topocentric).toBeNull();
    expect(res.jdUt1).toBeNull();
    expect(res.instantUtc).toBe("2026-01-03T10:03:00Z");
    expect(res.metadata.parallaxModel).toBe("geocentric-only");
    expect(res.metadata.radiusModelKm).toBe(MOON_MEAN_RADIUS_KM);
    expect(res.metadata.coverage).toBe("nominal");
    expect(res.distanceEarthRadii).toBeCloseTo(
      res.distanceKm / WGS84_EQUATORIAL_RADIUS_KM,
      10,
    );
    expect(res.horizontalParallaxDeg).toBeGreaterThan(0.9);
    expect(res.horizontalParallaxDeg).toBeLessThan(1.03);
    expect(res.angularSemidiameterDeg).toBeGreaterThan(0.24);
    expect(res.angularSemidiameterDeg).toBeLessThan(0.29);
  });

  it("computes exact topocentric parallax shift (~0.9-1.0 deg near horizon) and zenith enlargement", () => {
    const izmir = { latitudeDeg: 38.4237, longitudeDeg: 27.1428, elevationMeters: 0 };
    // Near moonrise on 2025-06-20T23:12:00Z at Izmir (Moon right at the horizon).
    const horizonPos = moonPosition("2025-06-20T23:12:00Z", izmir);
    expect(horizonPos.ok).toBe(true);
    if (!horizonPos.ok) return;

    expect(horizonPos.metadata.parallaxModel).toBe("wgs84-ellipsoid");
    expect(horizonPos.topocentric.parallaxShiftDeg).toBeGreaterThan(0.9);
    expect(horizonPos.topocentric.parallaxShiftDeg).toBeLessThan(1.05);
    expect(horizonPos.topocentric.refractionDeg).toBeGreaterThan(0.45);
    expect(horizonPos.topocentric.apparentAltitudeDeg).toBeGreaterThan(
      horizonPos.topocentric.geometricAltitudeDeg,
    );

    // Near upper culmination when Moon is high: topocentric distance is smaller and semidiameter is larger.
    const highPos = moonPosition("2025-06-21T06:10:00Z", izmir);
    expect(highPos.ok).toBe(true);
    if (!highPos.ok) return;
    expect(highPos.topocentric.topocentricDistanceKm).toBeLessThan(
      highPos.distanceKm - 4000,
    );
    expect(highPos.topocentric.topocentricSemidiameterDeg).toBeGreaterThan(
      highPos.angularSemidiameterDeg * 1.01,
    );
  });

  it("returns azimuthDeg: null at exact zenith without NaN", () => {
    // At the equator, geocentric and geodetic latitudes coincide (0 deg), so ra = LAST and dec = 0
    // places the Moon directly on the local WGS-84 zenith vector.
    const observer = { latitudeDeg: 0, longitudeDeg: 25.0, elevationMeters: 0 };
    const probe = moonPosition("2026-06-15T12:00:00Z", observer);
    expect(probe.ok).toBe(true);
    if (!probe.ok) return;

    const lastDeg = probe.topocentric.localApparentSiderealTimeDeg;
    const zenithProvider = (): GeocentricLunarState => ({
      eclipticLonDeg: 0,
      eclipticLatDeg: 0,
      distanceKm: 384400,
      raDeg: lastDeg,
      decDeg: 0,
      model: "synthetic-zenith-moon",
    });

    const res = moonPosition("2026-06-15T12:00:00Z", observer, {
      lunarStateProvider: zenithProvider,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.metadata.coverage).toBe("custom");
    expect(res.metadata.model).toBe("synthetic-zenith-moon");
    expect(res.topocentric.geometricAltitudeDeg).toBeCloseTo(90, 9);
    expect(res.topocentric.apparentAltitudeDeg).toBeCloseTo(90, 9);
    expect(res.topocentric.refractionDeg).toBe(0);
    expect(res.topocentric.azimuthDeg).toBeNull();
    // At equatorial zenith, observer is closer by exact WGS-84 equatorial radius (6378.137 km).
    expect(res.distanceKm - res.topocentric.topocentricDistanceKm).toBeCloseTo(
      WGS84_EQUATORIAL_RADIUS_KM,
      6,
    );
  });

  it("supports refraction models (none, saemundsson, bennett) and custom atmospheric conditions", () => {
    const obs = { latitudeDeg: 38.4237, longitudeDeg: 27.1428, elevationMeters: 500 };
    const iso = "2025-06-21T01:00:00Z";

    const pNone = moonPosition(iso, obs, { refraction: "none" });
    const pSaem = moonPosition(iso, obs, {
      refraction: { model: "saemundsson", pressureHpa: 1010, temperatureC: 10 },
    });
    const pBenn = moonPosition(iso, obs, {
      refraction: { model: "bennett", pressureHpa: 950, temperatureC: -5 },
    });

    expect(pNone.ok && pSaem.ok && pBenn.ok).toBe(true);
    if (!pNone.ok || !pSaem.ok || !pBenn.ok) return;

    expect(pNone.topocentric.refractionDeg).toBe(0);
    expect(pNone.topocentric.apparentAltitudeDeg).toBe(
      pNone.topocentric.geometricAltitudeDeg,
    );
    expect(pSaem.topocentric.refractionDeg).toBeGreaterThan(0);
    expect(pBenn.topocentric.refractionDeg).toBeGreaterThan(0);
    expect(pSaem.topocentric.geometricAltitudeDeg).toBeCloseTo(
      pNone.topocentric.geometricAltitudeDeg,
      12,
    );
  });

  it("supports Date, ISO strings with UTC offsets, leap seconds, TimeScaleInput, and historical coverage warnings", () => {
    const dRes = moonPosition(new Date("2026-01-03T10:03:00.000Z"));
    const sRes = moonPosition("2026-01-03T13:03:00+03:00");
    expect(dRes.ok && sRes.ok).toBe(true);
    if (!dRes.ok || !sRes.ok) return;
    expect(dRes.jdTt).toBeCloseTo(sRes.jdTt, 12);
    expect(dRes.eclipticLonDeg).toBeCloseTo(sRes.eclipticLonDeg, 12);

    // Verified UTC leap second 2016-12-31T23:59:60.5Z
    const leapRes = moonPosition("2016-12-31T23:59:60.5Z");
    expect(leapRes.ok).toBe(true);
    if (!leapRes.ok) return;
    expect(leapRes.instantUtc).toContain("23:59:60");

    // Pre-1972 UTC (Apollo 11 landing) works with pre-1972 approximation warning
    const apollo = moonPosition("1969-07-20T20:17:40Z");
    expect(apollo.ok).toBe(true);
    if (!apollo.ok) return;
    expect(apollo.metadata.coverage).toBe("nominal");
    expect(
      apollo.metadata.warnings.some((w) => w.code === "time_scale_warning"),
    ).toBe(true);

    // Extended coverage (year 1500) and out_of_nominal_range (year -1500)
    const extRes = moonPosition({
      scale: "TT",
      dateTime: { year: 1500, month: 6, day: 15, hour: 12, minute: 0, second: 0 },
    });
    expect(extRes.ok).toBe(true);
    if (!extRes.ok) return;
    expect(extRes.metadata.coverage).toBe("extended");
    expect(
      extRes.metadata.warnings.some(
        (w) => w.code === "extended_epoch_accuracy_degraded",
      ),
    ).toBe(true);

    const farRes = moonPosition({
      scale: "TT",
      dateTime: { year: -1500, month: 6, day: 15, hour: 12, minute: 0, second: 0 },
    });
    expect(farRes.ok).toBe(true);
    if (!farRes.ok) return;
    expect(farRes.metadata.coverage).toBe("out_of_nominal_range");
    expect(
      farRes.metadata.warnings.some(
        (w) => w.code === "outside_nominal_epoch_range",
      ),
    ).toBe(true);
  });

  it("supports custom lunarStateProvider deriving RA/Dec from ecliptic coordinates", () => {
    const provider = (): GeocentricLunarState => ({
      eclipticLonDeg: 120.5,
      eclipticLatDeg: 2.25,
      distanceKm: 390000,
    });
    const res = moonPosition("2026-03-01T00:00:00Z", undefined, {
      lunarStateProvider: provider,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.eclipticLonDeg).toBeCloseTo(120.5, 10);
    expect(res.eclipticLatDeg).toBeCloseTo(2.25, 10);
    expect(res.distanceKm).toBe(390000);
    expect(res.raDeg).toBeGreaterThan(120);
    expect(res.raDeg).toBeLessThan(125);
    expect(res.decDeg).toBeGreaterThan(20);
    expect(res.decDeg).toBeLessThan(25);
    expect(res.metadata.model).toBe("custom-lunar-state-provider");
  });
});

describe("moonIllumination physicalPhaseAngleDeg vs phaseCycleAngleDeg", () => {
  it("explicitly distinguishes physicalPhaseAngleDeg [0,180] from phaseCycleAngleDeg [0,360) across all 4 principal phases", () => {
    const nm = nextPhase("2026-01-15T00:00:00Z", "new_moon");
    const fq = nextPhase("2026-01-20T00:00:00Z", "first_quarter");
    const fm = nextPhase("2026-01-01T00:00:00Z", "full_moon");
    const lq = nextPhase("2026-01-05T00:00:00Z", "last_quarter");
    expect(nm.ok && fq.ok && fm.ok && lq.ok).toBe(true);
    if (!nm.ok || !fq.ok || !fm.ok || !lq.ok) return;

    const iNm = moonIllumination(nm.instantUtc);
    const iFq = moonIllumination(fq.instantUtc);
    const iFm = moonIllumination(fm.instantUtc);
    const iLq = moonIllumination(lq.instantUtc);
    expect(iNm.ok && iFq.ok && iFm.ok && iLq.ok).toBe(true);
    if (!iNm.ok || !iFq.ok || !iFm.ok || !iLq.ok) return;

    // New Moon: cycle angle ~0 deg, physical phase angle ~175-180 deg, illuminated ~0.
    const nmCycleDist = Math.min(iNm.phaseCycleAngleDeg, 360 - iNm.phaseCycleAngleDeg);
    expect(nmCycleDist).toBeLessThan(0.01);
    expect(iNm.physicalPhaseAngleDeg).toBeGreaterThan(174);
    expect(iNm.physicalPhaseAngleDeg).toBeLessThanOrEqual(180);
    expect(iNm.illuminatedFraction).toBeLessThan(0.005);
    expect(iNm.phaseName).toBe("new_moon");

    // First Quarter: cycle angle ~90 deg, physical phase angle ~89.85 deg, illuminated ~0.501, waxing = true, bright limb West (~250-290 deg).
    expect(iFq.phaseCycleAngleDeg).toBeCloseTo(90, 2);
    expect(iFq.physicalPhaseAngleDeg).toBeGreaterThan(89.5);
    expect(iFq.physicalPhaseAngleDeg).toBeLessThan(90.5);
    expect(iFq.illuminatedFraction).toBeCloseTo(0.501, 2);
    expect(iFq.waxing).toBe(true);
    expect(iFq.phaseName).toBe("first_quarter");
    expect(iFq.brightLimbPositionAngleDeg).toBeGreaterThan(230);
    expect(iFq.brightLimbPositionAngleDeg).toBeLessThan(310);

    // Full Moon: cycle angle ~180 deg, physical phase angle ~0-5 deg, illuminated > 0.997.
    expect(iFm.phaseCycleAngleDeg).toBeCloseTo(180, 2);
    expect(iFm.physicalPhaseAngleDeg).toBeLessThan(6);
    expect(iFm.illuminatedFraction).toBeGreaterThan(0.997);
    expect(iFm.phaseName).toBe("full_moon");

    // Last Quarter: cycle angle ~270 deg, physical phase angle ~89.85 deg, illuminated ~0.501, waxing = false, bright limb East (~60-130 deg).
    expect(iLq.phaseCycleAngleDeg).toBeCloseTo(270, 2);
    expect(iLq.physicalPhaseAngleDeg).toBeGreaterThan(89.5);
    expect(iLq.physicalPhaseAngleDeg).toBeLessThan(90.5);
    expect(iLq.illuminatedFraction).toBeCloseTo(0.501, 2);
    expect(iLq.waxing).toBe(false);
    expect(iLq.phaseName).toBe("last_quarter");
    expect(iLq.brightLimbPositionAngleDeg).toBeGreaterThan(60);
    expect(iLq.brightLimbPositionAngleDeg).toBeLessThan(140);
  });

  it("classifies all 8 phaseName regions consistently", () => {
    expect(classifyMoonPhaseName(0)).toBe("new_moon");
    expect(classifyMoonPhaseName(359.5)).toBe("new_moon");
    expect(classifyMoonPhaseName(45)).toBe("waxing_crescent");
    expect(classifyMoonPhaseName(90)).toBe("first_quarter");
    expect(classifyMoonPhaseName(135)).toBe("waxing_gibbous");
    expect(classifyMoonPhaseName(180)).toBe("full_moon");
    expect(classifyMoonPhaseName(225)).toBe("waning_gibbous");
    expect(classifyMoonPhaseName(270)).toBe("last_quarter");
    expect(classifyMoonPhaseName(315)).toBe("waning_crescent");
  });
});
