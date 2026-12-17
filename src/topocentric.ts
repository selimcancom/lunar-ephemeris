import {
  angularSeparationDeg,
  DEFAULT_PRESSURE_HPA,
  DEFAULT_TEMPERATURE_C,
  degToRad,
  equatorialToHorizontal,
  gmstIau2006Deg,
  localSiderealTimeDeg,
  normalizeDegrees,
  POLE_TOLERANCE_DEG,
  radToDeg,
  type RefractionOption,
} from "@selimcan/sky-geometry";
import {
  MAX_OBSERVER_ELEVATION_METERS,
  MIN_OBSERVER_ELEVATION_METERS,
  MOON_MEAN_RADIUS_KM,
  WGS84_ECCENTRICITY_SQ,
  WGS84_EQUATORIAL_RADIUS_KM,
} from "./constants.js";
import type {
  LunarErrorResult,
  LunarObserver,
  TopocentricMoonPosition,
} from "./types.js";

export interface ValidatedObserver {
  readonly latitudeDeg: number;
  readonly longitudeDeg: number;
  readonly elevationMeters: number;
  /** Observer equatorial cylindrical radius Dxy = (N + H) * cos(phi) in kilometers. */
  readonly rXyKm: number;
  /** Observer polar cylindrical coordinate Dz = (N * (1 - e^2) + H) * sin(phi) in kilometers. */
  readonly rZKm: number;
}

export interface NormalizedRefractionConfig {
  readonly model: "none" | "saemundsson" | "bennett";
  readonly pressureHpa: number;
  readonly temperatureC: number;
  readonly atmosphericScale: number;
}

/**
 * Validate observer coordinates and precompute WGS-84 ellipsoid cylindrical coordinates.
 */
export function validateObserver(
  observer: LunarObserver,
): { readonly ok: true; readonly value: ValidatedObserver } | LunarErrorResult {
  if (typeof observer !== "object" || observer === null) {
    return {
      ok: false,
      code: "invalid_observer",
      message: "Expected observer to be an object with latitudeDeg and longitudeDeg.",
    };
  }

  const { latitudeDeg, longitudeDeg, elevationMeters = 0 } = observer;

  if (
    typeof latitudeDeg !== "number" ||
    !Number.isFinite(latitudeDeg) ||
    latitudeDeg < -90 ||
    latitudeDeg > 90
  ) {
    return {
      ok: false,
      code: "invalid_observer",
      message: `Observer latitudeDeg must be a finite number in [-90, 90]; received ${String(latitudeDeg)}.`,
    };
  }

  if (
    typeof longitudeDeg !== "number" ||
    !Number.isFinite(longitudeDeg) ||
    longitudeDeg < -180 ||
    longitudeDeg > 180
  ) {
    return {
      ok: false,
      code: "invalid_observer",
      message: `Observer longitudeDeg must be a finite number in [-180, 180]; received ${String(longitudeDeg)}.`,
    };
  }

  if (
    typeof elevationMeters !== "number" ||
    !Number.isFinite(elevationMeters) ||
    elevationMeters < MIN_OBSERVER_ELEVATION_METERS ||
    elevationMeters > MAX_OBSERVER_ELEVATION_METERS
  ) {
    return {
      ok: false,
      code: "invalid_observer",
      message: `Observer elevationMeters must be a finite number in [${MIN_OBSERVER_ELEVATION_METERS}, ${MAX_OBSERVER_ELEVATION_METERS}]; received ${String(elevationMeters)}.`,
    };
  }

  const phiRad = degToRad(latitudeDeg);
  const sinPhi = Math.sin(phiRad);
  const cosPhi = Math.cos(phiRad);
  const nKm =
    WGS84_EQUATORIAL_RADIUS_KM /
    Math.sqrt(1 - WGS84_ECCENTRICITY_SQ * sinPhi * sinPhi);
  const hKm = elevationMeters / 1000;
  const rXyKm = (nKm + hKm) * cosPhi;
  const rZKm = (nKm * (1 - WGS84_ECCENTRICITY_SQ) + hKm) * sinPhi;

  return {
    ok: true,
    value: {
      latitudeDeg,
      longitudeDeg,
      elevationMeters,
      rXyKm,
      rZKm,
    },
  };
}

/**
 * Validate and normalize an optional `RefractionOption` so invalid options produce
 * a clean `{ ok: false, code: "invalid_options" }` result without throwing.
 */
export function validateRefractionOption(
  option?: RefractionOption,
):
  | { readonly ok: true; readonly value: NormalizedRefractionConfig }
  | LunarErrorResult {
  if (option === undefined) {
    return {
      ok: true,
      value: {
        model: "saemundsson",
        pressureHpa: DEFAULT_PRESSURE_HPA,
        temperatureC: DEFAULT_TEMPERATURE_C,
        atmosphericScale: 1,
      },
    };
  }

  if (typeof option === "string") {
    if (
      option !== "none" &&
      option !== "saemundsson" &&
      option !== "bennett"
    ) {
      return {
        ok: false,
        code: "invalid_options",
        message: `Unsupported refraction model "${String(option)}". Expected "none", "saemundsson", or "bennett".`,
      };
    }
    return {
      ok: true,
      value: {
        model: option,
        pressureHpa: DEFAULT_PRESSURE_HPA,
        temperatureC: DEFAULT_TEMPERATURE_C,
        atmosphericScale: 1,
      },
    };
  }

  if (typeof option !== "object" || option === null) {
    return {
      ok: false,
      code: "invalid_options",
      message:
        "Expected refraction option to be a model string or configuration object.",
    };
  }

  const { model } = option;
  if (model !== "none" && model !== "saemundsson" && model !== "bennett") {
    return {
      ok: false,
      code: "invalid_options",
      message: `Unsupported refraction model "${String(model)}". Expected "none", "saemundsson", or "bennett".`,
    };
  }

  const pressureHpa = option.pressureHpa ?? DEFAULT_PRESSURE_HPA;
  const temperatureC = option.temperatureC ?? DEFAULT_TEMPERATURE_C;

  if (
    typeof pressureHpa !== "number" ||
    !Number.isFinite(pressureHpa) ||
    pressureHpa < 0 ||
    pressureHpa > 2000
  ) {
    return {
      ok: false,
      code: "invalid_options",
      message: `Refraction pressureHpa must be finite in [0, 2000]; received ${String(pressureHpa)}.`,
    };
  }

  if (
    typeof temperatureC !== "number" ||
    !Number.isFinite(temperatureC) ||
    temperatureC < -100 ||
    temperatureC > 100
  ) {
    return {
      ok: false,
      code: "invalid_options",
      message: `Refraction temperatureC must be finite in [-100, 100]; received ${String(temperatureC)}.`,
    };
  }

  const atmosphericScale =
    (pressureHpa / DEFAULT_PRESSURE_HPA) * (283.15 / (273.15 + temperatureC));

  return {
    ok: true,
    value: {
      model,
      pressureHpa,
      temperatureC,
      atmosphericScale,
    },
  };
}

export interface GeocentricEquatorialForParallax {
  readonly raDeg: number;
  readonly decDeg: number;
  readonly distanceKm: number;
  readonly equationOfEquinoxesDeg: number;
}

/**
 * Compute exact topocentric lunar coordinates from geocentric apparent equatorial coordinates
 * using 3D Cartesian vector subtraction on the WGS-84 ellipsoid and Local Apparent Sidereal Time.
 */
export function computeTopocentricMoon(
  geocentric: GeocentricEquatorialForParallax,
  observer: ValidatedObserver,
  jdUt1: number,
  jdTt: number,
  refraction: NormalizedRefractionConfig,
): TopocentricMoonPosition {
  const gmstDeg = gmstIau2006Deg(jdUt1, jdTt);
  const gastDeg = normalizeDegrees(
    gmstDeg + geocentric.equationOfEquinoxesDeg,
  );
  const lastDeg = localSiderealTimeDeg(gastDeg, observer.longitudeDeg);
  const lastRad = degToRad(lastDeg);

  // Observer position vector in true-equator-and-equinox-of-date Cartesian frame (km).
  const ox = observer.rXyKm * Math.cos(lastRad);
  const oy = observer.rXyKm * Math.sin(lastRad);
  const oz = observer.rZKm;

  // Geocentric Moon position vector in the same frame (km).
  const raRad = degToRad(geocentric.raDeg);
  const decRad = degToRad(geocentric.decDeg);
  const cosDec = Math.cos(decRad);
  const mx = geocentric.distanceKm * cosDec * Math.cos(raRad);
  const my = geocentric.distanceKm * cosDec * Math.sin(raRad);
  const mz = geocentric.distanceKm * Math.sin(decRad);

  // Exact topocentric vector T = M - O.
  const tx = mx - ox;
  const ty = my - oy;
  const tz = mz - oz;

  const topocentricDistanceKm = Math.hypot(tx, ty, tz);
  const xyNorm = Math.hypot(tx, ty);
  const topocentricDecDeg = radToDeg(Math.atan2(tz, xyNorm));
  const topocentricRaDeg =
    Math.abs(topocentricDecDeg) >= 90 - POLE_TOLERANCE_DEG
      ? null
      : normalizeDegrees(radToDeg(Math.atan2(ty, tx)));

  const topocentricSemidiameterDeg = radToDeg(
    Math.asin(Math.min(1, MOON_MEAN_RADIUS_KM / topocentricDistanceKm)),
  );

  const horizontal = equatorialToHorizontal(
    { raDeg: topocentricRaDeg, decDeg: topocentricDecDeg },
    {
      latitudeDeg: observer.latitudeDeg,
      longitudeDeg: observer.longitudeDeg,
      localSiderealTimeDeg: lastDeg,
      refraction: {
        model: refraction.model,
        pressureHpa: refraction.pressureHpa,
        temperatureC: refraction.temperatureC,
      },
    },
  );

  const parallaxShiftDeg = angularSeparationDeg(
    { raDeg: geocentric.raDeg, decDeg: geocentric.decDeg },
    { raDeg: topocentricRaDeg, decDeg: topocentricDecDeg },
  );

  return {
    raDeg: topocentricRaDeg,
    decDeg: topocentricDecDeg,
    topocentricDistanceKm,
    topocentricSemidiameterDeg,
    geometricAltitudeDeg: horizontal.altitudeDeg,
    apparentAltitudeDeg: horizontal.apparentAltitudeDeg,
    refractionDeg: horizontal.refractionDeg,
    azimuthDeg: horizontal.azimuthDeg,
    hourAngleDeg: horizontal.hourAngleDeg,
    localApparentSiderealTimeDeg: lastDeg,
    parallaxShiftDeg,
  };
}
