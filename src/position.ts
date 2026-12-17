import {
  angularSeparationDeg,
  degToRad,
  eclipticToEquatorial,
  normalizeDegrees,
  radToDeg,
} from "@selimcan/sky-geometry";
import {
  MOON_MEAN_RADIUS_KM,
  WGS84_EQUATORIAL_RADIUS_KM,
} from "./constants.js";
import { evaluateElp2000Moon, type Elp2000GeocentricMoon } from "./elp2000.js";
import { evaluateNutation } from "./nutation.js";
import { evaluateGeocentricSun } from "./solar.js";
import { buildLunarMetadata, resolveInstant } from "./time.js";
import {
  computeTopocentricMoon,
  validateObserver,
  validateRefractionOption,
} from "./topocentric.js";
import type {
  LunarErrorResult,
  LunarInstant,
  LunarObserver,
  LunarStateProvider,
  MoonIlluminationOptions,
  MoonIlluminationResult,
  MoonPhaseName,
  MoonPositionGeocentricResult,
  MoonPositionOptions,
  MoonPositionResult,
  MoonPositionWithObserverResult,
} from "./types.js";

export interface EvaluatedLunarState extends Elp2000GeocentricMoon {
  readonly customModel?: string;
}

/**
 * Evaluate geocentric lunar coordinates using either the built-in ELP-2000/82 model
 * or a caller-supplied `lunarStateProvider`, strictly validating custom provider outputs.
 */
export function evaluateGeocentricMoonState(
  jdTt: number,
  lunarStateProvider?: LunarStateProvider,
): { readonly ok: true; readonly value: EvaluatedLunarState } | LunarErrorResult {
  if (lunarStateProvider === undefined) {
    return { ok: true, value: evaluateElp2000Moon(jdTt) };
  }

  if (typeof lunarStateProvider !== "function") {
    return {
      ok: false,
      code: "invalid_options",
      message: "Expected options.lunarStateProvider to be a function.",
    };
  }

  let raw: ReturnType<LunarStateProvider>;
  try {
    raw = lunarStateProvider(jdTt);
  } catch (error) {
    return {
      ok: false,
      code: "invalid_state_provider_result",
      message: `Custom lunarStateProvider threw an error: ${error instanceof Error ? error.message : String(error)}`,
    };
  }

  if (typeof raw !== "object" || raw === null) {
    return {
      ok: false,
      code: "invalid_state_provider_result",
      message: "Custom lunarStateProvider must return an object.",
    };
  }

  const { eclipticLonDeg, eclipticLatDeg, distanceKm, raDeg, decDeg, model } =
    raw;

  if (
    typeof eclipticLonDeg !== "number" ||
    !Number.isFinite(eclipticLonDeg)
  ) {
    return {
      ok: false,
      code: "invalid_state_provider_result",
      message: `Custom lunarStateProvider eclipticLonDeg must be finite; received ${String(eclipticLonDeg)}.`,
    };
  }

  if (
    typeof eclipticLatDeg !== "number" ||
    !Number.isFinite(eclipticLatDeg) ||
    eclipticLatDeg < -90 ||
    eclipticLatDeg > 90
  ) {
    return {
      ok: false,
      code: "invalid_state_provider_result",
      message: `Custom lunarStateProvider eclipticLatDeg must be finite in [-90, 90]; received ${String(eclipticLatDeg)}.`,
    };
  }

  if (
    typeof distanceKm !== "number" ||
    !Number.isFinite(distanceKm) ||
    distanceKm <= WGS84_EQUATORIAL_RADIUS_KM
  ) {
    return {
      ok: false,
      code: "invalid_state_provider_result",
      message: `Custom lunarStateProvider distanceKm must be finite and greater than Earth's equatorial radius (${WGS84_EQUATORIAL_RADIUS_KM} km); received ${String(distanceKm)}.`,
    };
  }

  if (raDeg !== undefined && (typeof raDeg !== "number" || !Number.isFinite(raDeg))) {
    return {
      ok: false,
      code: "invalid_state_provider_result",
      message: `Custom lunarStateProvider raDeg must be finite when provided; received ${String(raDeg)}.`,
    };
  }

  if (
    decDeg !== undefined &&
    (typeof decDeg !== "number" ||
      !Number.isFinite(decDeg) ||
      decDeg < -90 ||
      decDeg > 90)
  ) {
    return {
      ok: false,
      code: "invalid_state_provider_result",
      message: `Custom lunarStateProvider decDeg must be finite in [-90, 90] when provided; received ${String(decDeg)}.`,
    };
  }

  const nutation = evaluateNutation(jdTt);
  const normLonDeg = normalizeDegrees(eclipticLonDeg);
  const meanEclipticLonDeg = normalizeDegrees(
    normLonDeg - nutation.deltaPsiDeg,
  );

  let resolvedRaDeg: number;
  let resolvedDecDeg: number;
  if (raDeg !== undefined && decDeg !== undefined) {
    resolvedRaDeg = normalizeDegrees(raDeg);
    resolvedDecDeg = decDeg;
  } else {
    const eq = eclipticToEquatorial(
      { lonDeg: normLonDeg, latDeg: eclipticLatDeg },
      nutation.trueObliquityDeg,
    );
    resolvedRaDeg = raDeg !== undefined ? normalizeDegrees(raDeg) : (eq.raDeg ?? 0);
    resolvedDecDeg = decDeg !== undefined ? decDeg : eq.decDeg;
  }

  return {
    ok: true,
    value: {
      meanEclipticLonDeg,
      eclipticLonDeg: normLonDeg,
      eclipticLatDeg,
      distanceKm,
      distanceEarthRadii: distanceKm / WGS84_EQUATORIAL_RADIUS_KM,
      horizontalParallaxDeg: radToDeg(
        Math.asin(Math.min(1, WGS84_EQUATORIAL_RADIUS_KM / distanceKm)),
      ),
      angularSemidiameterDeg: radToDeg(
        Math.asin(Math.min(1, MOON_MEAN_RADIUS_KM / distanceKm)),
      ),
      raDeg: resolvedRaDeg,
      decDeg: resolvedDecDeg,
      nutation,
      customModel:
        typeof model === "string" && model.trim().length > 0
          ? model
          : "custom-lunar-state-provider",
    },
  };
}

/**
 * Classify apparent ecliptic longitude difference `phaseCycleAngleDeg` in `[0, 360)`
 * into an eight-part phase name. Principal phases span +/- 6 degrees (~12 hours)
 * around exact syzygy/quadrature (0, 90, 180, 270 degrees).
 */
export function classifyMoonPhaseName(
  phaseCycleAngleDeg: number,
): MoonPhaseName {
  const angle = normalizeDegrees(phaseCycleAngleDeg);
  if (angle < 6 || angle >= 354) {
    return "new_moon";
  }
  if (angle < 84) {
    return "waxing_crescent";
  }
  if (angle < 96) {
    return "first_quarter";
  }
  if (angle < 174) {
    return "waxing_gibbous";
  }
  if (angle < 186) {
    return "full_moon";
  }
  if (angle < 264) {
    return "waning_gibbous";
  }
  if (angle < 276) {
    return "last_quarter";
  }
  return "waning_crescent";
}

export interface IlluminationCoreMetrics {
  readonly physicalPhaseAngleDeg: number;
  readonly phaseCycleAngleDeg: number;
  readonly elongationDeg: number;
  readonly illuminatedFraction: number;
  readonly waxing: boolean;
  readonly phaseName: MoonPhaseName;
  readonly brightLimbPositionAngleDeg: number;
  readonly distanceKm: number;
  readonly sunDistanceAu: number;
}

/**
 * Compute lunar illumination geometry directly from a validated geocentric lunar state.
 */
export function computeIlluminationCore(
  jdTt: number,
  moon: EvaluatedLunarState,
): IlluminationCoreMetrics {
  const sun = evaluateGeocentricSun(jdTt, moon.nutation);

  const phaseCycleAngleDeg = normalizeDegrees(
    moon.eclipticLonDeg - sun.eclipticLonDeg,
  );
  const elongationDeg = angularSeparationDeg(
    { lonDeg: moon.eclipticLonDeg, latDeg: moon.eclipticLatDeg },
    { lonDeg: sun.eclipticLonDeg, latDeg: sun.eclipticLatDeg },
  );

  // Exact Sun-Moon-Earth physical phase angle i in [0, 180] deg:
  // atan2(r_sun * sin(psi), r_moon - r_sun * cos(psi))
  const psiRad = degToRad(elongationDeg);
  const physicalPhaseAngleDeg = radToDeg(
    Math.atan2(
      sun.distanceKm * Math.sin(psiRad),
      moon.distanceKm - sun.distanceKm * Math.cos(psiRad),
    ),
  );

  const rawFraction =
    0.5 * (1 + Math.cos(degToRad(physicalPhaseAngleDeg)));
  const illuminatedFraction = Math.min(1, Math.max(0, rawFraction));
  const waxing = phaseCycleAngleDeg < 180;
  const phaseName = classifyMoonPhaseName(phaseCycleAngleDeg);

  // Position angle of the Moon's bright limb measured eastward from Celestial North (Meeus Eq. 48.5).
  const dRaRad = degToRad(sun.raDeg - moon.raDeg);
  const decSunRad = degToRad(sun.decDeg);
  const decMoonRad = degToRad(moon.decDeg);
  const chiY = Math.cos(decSunRad) * Math.sin(dRaRad);
  const chiX =
    Math.sin(decSunRad) * Math.cos(decMoonRad) -
    Math.cos(decSunRad) * Math.sin(decMoonRad) * Math.cos(dRaRad);
  const brightLimbPositionAngleDeg = normalizeDegrees(
    radToDeg(Math.atan2(chiY, chiX)),
  );

  return {
    physicalPhaseAngleDeg,
    phaseCycleAngleDeg,
    elongationDeg,
    illuminatedFraction,
    waxing,
    phaseName,
    brightLimbPositionAngleDeg,
    distanceKm: moon.distanceKm,
    sunDistanceAu: sun.distanceAu,
  };
}

/**
 * Compute geocentric (and, when `observer` is provided, exact WGS-84 topocentric)
 * lunar position, distance, parallax, apparent semidiameter, and horizontal coordinates.
 */
export function moonPosition(
  instant: LunarInstant,
  observer: LunarObserver,
  options?: MoonPositionOptions,
): MoonPositionWithObserverResult;
export function moonPosition(
  instant: LunarInstant,
  observer?: undefined,
  options?: MoonPositionOptions,
): MoonPositionGeocentricResult;
export function moonPosition(
  instant: LunarInstant,
  observer?: LunarObserver,
  options?: MoonPositionOptions,
): MoonPositionResult;
export function moonPosition(
  instant: LunarInstant,
  observer?: LunarObserver,
  options?: MoonPositionOptions,
): MoonPositionResult {
  if (
    options !== undefined &&
    (typeof options !== "object" || options === null)
  ) {
    return {
      ok: false,
      code: "invalid_options",
      message: "Expected options to be an object when provided.",
    };
  }

  const hasObserver = observer !== undefined;
  let validatedObs = null;
  if (hasObserver) {
    const obsRes = validateObserver(observer);
    if (!obsRes.ok) {
      return obsRes;
    }
    validatedObs = obsRes.value;
  }

  const refractionRes = validateRefractionOption(options?.refraction);
  if (!refractionRes.ok) {
    return refractionRes;
  }

  const resolved = resolveInstant(instant, options?.timeScale, hasObserver);
  if (!resolved.ok) {
    return resolved;
  }

  const moonRes = evaluateGeocentricMoonState(
    resolved.value.jdTt,
    options?.lunarStateProvider,
  );
  if (!moonRes.ok) {
    return moonRes;
  }

  const moon = moonRes.value;
  const topocentric =
    validatedObs !== null && resolved.value.jdUt1 !== null
      ? computeTopocentricMoon(
          {
            raDeg: moon.raDeg,
            decDeg: moon.decDeg,
            distanceKm: moon.distanceKm,
            equationOfEquinoxesDeg: moon.nutation.equationOfEquinoxesDeg,
          },
          validatedObs,
          resolved.value.jdUt1,
          resolved.value.jdTt,
          refractionRes.value,
        )
      : null;

  const metadata = buildLunarMetadata({
    jdTt: resolved.value.jdTt,
    hasObserver,
    customModel: moon.customModel,
    timeScaleWarnings: resolved.value.timeScaleWarnings,
  });

  return {
    ok: true,
    instantUtc: resolved.value.instantUtc,
    jdTt: resolved.value.jdTt,
    jdUt1: resolved.value.jdUt1,
    raDeg: moon.raDeg,
    decDeg: moon.decDeg,
    eclipticLonDeg: moon.eclipticLonDeg,
    eclipticLatDeg: moon.eclipticLatDeg,
    meanEclipticLonDeg: moon.meanEclipticLonDeg,
    nutationLonDeg: moon.nutation.deltaPsiDeg,
    trueObliquityDeg: moon.nutation.trueObliquityDeg,
    distanceKm: moon.distanceKm,
    distanceEarthRadii: moon.distanceEarthRadii,
    horizontalParallaxDeg: moon.horizontalParallaxDeg,
    angularSemidiameterDeg: moon.angularSemidiameterDeg,
    topocentric,
    metadata,
  };
}

/**
 * Compute lunar illumination, explicitly distinguishing `physicalPhaseAngleDeg`
 * (Sun-Moon-Earth angle in `[0, 180]`) from `phaseCycleAngleDeg`
 * (apparent ecliptic longitude difference `lonMoon - lonSun` in `[0, 360)`).
 */
export function moonIllumination(
  instant: LunarInstant,
  options?: MoonIlluminationOptions,
): MoonIlluminationResult {
  if (
    options !== undefined &&
    (typeof options !== "object" || options === null)
  ) {
    return {
      ok: false,
      code: "invalid_options",
      message: "Expected options to be an object when provided.",
    };
  }

  const resolved = resolveInstant(instant, options?.timeScale, false);
  if (!resolved.ok) {
    return resolved;
  }

  const moonRes = evaluateGeocentricMoonState(
    resolved.value.jdTt,
    options?.lunarStateProvider,
  );
  if (!moonRes.ok) {
    return moonRes;
  }

  const moon = moonRes.value;
  const metrics = computeIlluminationCore(resolved.value.jdTt, moon);
  const metadata = buildLunarMetadata({
    jdTt: resolved.value.jdTt,
    hasObserver: false,
    customModel: moon.customModel,
    timeScaleWarnings: resolved.value.timeScaleWarnings,
  });

  return {
    ok: true,
    instantUtc: resolved.value.instantUtc,
    jdTt: resolved.value.jdTt,
    ...metrics,
    metadata,
  };
}
