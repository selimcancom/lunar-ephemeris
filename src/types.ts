import type {
  CivilDate,
  ConvertTimeScaleOptions,
  TimeScaleInput,
  TimeScaleWarning,
} from "@selimcan/astronomy-calendar";
import type { RefractionOption } from "@selimcan/sky-geometry";

/**
 * Instant accepted by all lunar ephemeris functions:
 * - ISO-8601 UTC string (e.g. `"2026-01-03T10:03:00Z"` or explicit UTC offset)
 * - JavaScript `Date` instance (interpreted strictly in UTC)
 * - Explicit `TimeScaleInput` from `@selimcan/astronomy-calendar` (`UTC`, `TAI`, `TT`, `UT1`, `TDB`)
 */
export type LunarInstant = string | Date | TimeScaleInput;

/**
 * Geographic observer position on the WGS-84 reference ellipsoid.
 */
export interface LunarObserver {
  /** Geodetic latitude in degrees in `[-90, 90]` (North positive). */
  readonly latitudeDeg: number;
  /** Geodetic longitude in degrees in `[-180, 180]` (East positive). */
  readonly longitudeDeg: number;
  /** Height above the WGS-84 ellipsoid in meters. Default `0`. Range `[-12000, 100000]`. */
  readonly elevationMeters?: number;
}

/**
 * Geocentric apparent lunar state returned by a custom `LunarStateProvider`.
 */
export interface GeocentricLunarState {
  /** Apparent geocentric ecliptic longitude of date in degrees. */
  readonly eclipticLonDeg: number;
  /** Apparent geocentric ecliptic latitude of date in degrees in `[-90, 90]`. */
  readonly eclipticLatDeg: number;
  /** Geocentric center-to-center Earth-Moon distance in kilometers (`> 0`). */
  readonly distanceKm: number;
  /**
   * Optional apparent geocentric right ascension of date in degrees.
   * When omitted, derived from `(eclipticLonDeg, eclipticLatDeg)` using true obliquity of date.
   */
  readonly raDeg?: number;
  /**
   * Optional apparent geocentric declination of date in degrees in `[-90, 90]`.
   * When omitted, derived from `(eclipticLonDeg, eclipticLatDeg)` using true obliquity of date.
   */
  readonly decDeg?: number;
  /** Optional model identifier propagated into `metadata.model`. */
  readonly model?: string;
}

/**
 * Pluggable callback supplying high-precision geocentric lunar states (e.g. from JPL SPK kernels)
 * as a function of Terrestrial Time Julian Date `jdTt`.
 */
export type LunarStateProvider = (jdTt: number) => GeocentricLunarState;

/**
 * Domain error codes returned via discriminated union `{ ok: false, code, message }`.
 */
export type LunarErrorCode =
  | "invalid_instant"
  | "invalid_observer"
  | "invalid_options"
  | "invalid_phase_target"
  | "invalid_interval"
  | "interval_too_large"
  | "invalid_state_provider_result"
  | "time_scale_error"
  | "convergence_failed";

/**
 * Standard error result returned by all fallible functions.
 */
export interface LunarErrorResult {
  readonly ok: false;
  readonly code: LunarErrorCode;
  readonly message: string;
}

/**
 * Ephemeris validity classification for the evaluated epoch.
 */
export type LunarCoverage =
  | "nominal"
  | "extended"
  | "out_of_nominal_range"
  | "custom";

/**
 * Warning codes emitted in `metadata.warnings` without aborting computation.
 */
export type LunarWarningCode =
  | "extended_epoch_accuracy_degraded"
  | "outside_nominal_epoch_range"
  | "custom_state_provider_unverified_accuracy"
  | "time_scale_warning";

/**
 * Structured non-fatal warning included in ephemeris metadata.
 */
export interface LunarWarning {
  readonly code: LunarWarningCode;
  readonly message: string;
  readonly timeScaleWarning?: TimeScaleWarning;
}

/**
 * Declared numerical accuracy envelope for the active lunar ephemeris model.
 */
export interface LunarAccuracyEnvelope {
  /** Approximate geocentric ecliptic longitude accuracy in arcseconds (`null` for custom provider). */
  readonly longitudeArcsec: number | null;
  /** Approximate geocentric ecliptic latitude accuracy in arcseconds (`null` for custom provider). */
  readonly latitudeArcsec: number | null;
  /** Approximate geocentric Earth-Moon distance accuracy in kilometers (`null` for custom provider). */
  readonly distanceKm: number | null;
  /** Approximate topocentric altitude/azimuth accuracy in degrees (`null` when geocentric-only or custom). */
  readonly topocentricAltitudeDeg: number | null;
}

/**
 * Ephemeris model provenance, coverage, accuracy envelope, and warnings.
 */
export interface LunarMetadata {
  readonly model: string;
  readonly parallaxModel: "wgs84-ellipsoid" | "geocentric-only";
  readonly radiusModelKm: number;
  readonly coverage: LunarCoverage;
  readonly accuracy: LunarAccuracyEnvelope;
  readonly warnings: readonly LunarWarning[];
}

/**
 * Common options shared across lunar ephemeris calls.
 */
export interface LunarCommonOptions {
  /** Optional pluggable geocentric lunar state provider (e.g. JPL SPK bridge). */
  readonly lunarStateProvider?: LunarStateProvider;
  /** Optional time-scale conversion options forwarded to `@selimcan/astronomy-calendar`. */
  readonly timeScale?: ConvertTimeScaleOptions;
}

/**
 * Options for `moonPosition`.
 */
export interface MoonPositionOptions extends LunarCommonOptions {
  /** Atmospheric refraction model applied to topocentric altitude. Default Saemundsson (1010 hPa, 10 C). */
  readonly refraction?: RefractionOption;
}

/**
 * Topocentric lunar coordinates and horizontal angles computed on the WGS-84 ellipsoid.
 */
export interface TopocentricMoonPosition {
  /** Topocentric apparent right ascension of date in degrees `[0, 360)`, or `null` at celestial poles. */
  readonly raDeg: number | null;
  /** Topocentric apparent declination of date in degrees `[-90, 90]`. */
  readonly decDeg: number;
  /** Topocentric distance from observer to Moon center in kilometers. */
  readonly topocentricDistanceKm: number;
  /** Dynamic topocentric apparent angular semidiameter `asin(1737.4 / topocentricDistanceKm)` in degrees. */
  readonly topocentricSemidiameterDeg: number;
  /** Geometric (airless) topocentric altitude above the astronomical horizon in degrees `[-90, 90]`. */
  readonly geometricAltitudeDeg: number;
  /** Apparent (refracted) topocentric altitude in degrees `[-90, 90]`. */
  readonly apparentAltitudeDeg: number;
  /** Atmospheric refraction shift (`apparentAltitudeDeg - geometricAltitudeDeg`) in degrees. */
  readonly refractionDeg: number;
  /** Topocentric azimuth clockwise from true North in `[0, 360)`, or `null` at zenith or nadir. */
  readonly azimuthDeg: number | null;
  /** Topocentric local hour angle in `[-180, 180)`, or `null` when `raDeg` is `null`. */
  readonly hourAngleDeg: number | null;
  /** Local Apparent Sidereal Time in degrees `[0, 360)`. */
  readonly localApparentSiderealTimeDeg: number;
  /** Angular parallax displacement between geocentric and topocentric directions in degrees. */
  readonly parallaxShiftDeg: number;
}

/**
 * Successful output of `moonPosition`.
 */
export interface MoonPositionSuccess {
  readonly ok: true;
  /** ISO-8601 UTC timestamp string when UTC conversion is available, otherwise `null`. */
  readonly instantUtc: string | null;
  /** Terrestrial Time Julian Date. */
  readonly jdTt: number;
  /** UT1 Julian Date when computed (always populated when `observer` is provided). */
  readonly jdUt1: number | null;
  /** Apparent geocentric right ascension of date in degrees `[0, 360)`. */
  readonly raDeg: number;
  /** Apparent geocentric declination of date in degrees `[-90, 90]`. */
  readonly decDeg: number;
  /** Apparent geocentric ecliptic longitude of date in degrees `[0, 360)`. */
  readonly eclipticLonDeg: number;
  /** Apparent geocentric ecliptic latitude of date in degrees `[-90, 90]`. */
  readonly eclipticLatDeg: number;
  /** Geocentric ecliptic longitude referred to mean equinox of date in degrees `[0, 360)`. */
  readonly meanEclipticLonDeg: number;
  /** Nutation in longitude (Delta psi) in degrees. */
  readonly nutationLonDeg: number;
  /** True obliquity of the ecliptic of date in degrees. */
  readonly trueObliquityDeg: number;
  /** Geocentric Earth-Moon center-to-center distance in kilometers. */
  readonly distanceKm: number;
  /** Geocentric Earth-Moon distance expressed in WGS-84 Earth equatorial radii. */
  readonly distanceEarthRadii: number;
  /** Equatorial horizontal parallax `asin(6378.137 / distanceKm)` in degrees. */
  readonly horizontalParallaxDeg: number;
  /** Geocentric angular semidiameter `asin(1737.4 / distanceKm)` in degrees. */
  readonly angularSemidiameterDeg: number;
  /** Topocentric coordinates and horizontal angles when `observer` is supplied, otherwise `null`. */
  readonly topocentric: TopocentricMoonPosition | null;
  readonly metadata: LunarMetadata;
}

/** Narrowed `moonPosition` success when `observer` is provided. */
export interface MoonPositionWithObserverSuccess extends MoonPositionSuccess {
  readonly jdUt1: number;
  readonly topocentric: TopocentricMoonPosition;
}

/** Narrowed `moonPosition` success when `observer` is omitted. */
export interface MoonPositionGeocentricSuccess extends MoonPositionSuccess {
  readonly topocentric: null;
}

export type MoonPositionResult = MoonPositionSuccess | LunarErrorResult;
export type MoonPositionWithObserverResult =
  | MoonPositionWithObserverSuccess
  | LunarErrorResult;
export type MoonPositionGeocentricResult =
  | MoonPositionGeocentricSuccess
  | LunarErrorResult;

/** Eight-part named lunar phase classification. */
export type MoonPhaseName =
  | "new_moon"
  | "waxing_crescent"
  | "first_quarter"
  | "waxing_gibbous"
  | "full_moon"
  | "waning_gibbous"
  | "last_quarter"
  | "waning_crescent";

/** Four principal lunar phase identifiers. */
export type PrincipalMoonPhase =
  | "new_moon"
  | "first_quarter"
  | "full_moon"
  | "last_quarter";

/** Target phase accepted by `nextPhase` and `previousPhase`. */
export type MoonPhaseTarget =
  | PrincipalMoonPhase
  | { readonly targetCycleAngleDeg: number };

/** Options for `moonIllumination`. */
export type MoonIlluminationOptions = LunarCommonOptions;

/**
 * Successful output of `moonIllumination`.
 */
export interface MoonIlluminationSuccess {
  readonly ok: true;
  readonly instantUtc: string | null;
  readonly jdTt: number;
  /**
   * True physical Sun-Moon-Earth phase angle in `[0, 180]` degrees
   * (`0` at exact full illumination, `180` at exact new illumination).
   */
  readonly physicalPhaseAngleDeg: number;
  /**
   * Apparent geocentric ecliptic longitude difference `normalizeDegrees(lonMoon - lonSun)`
   * in `[0, 360)` degrees (`0` = New Moon, `90` = First Quarter, `180` = Full Moon, `270` = Last Quarter).
   */
  readonly phaseCycleAngleDeg: number;
  /** True geocentric Sun-Earth-Moon angular separation (elongation) in `[0, 180]` degrees. */
  readonly elongationDeg: number;
  /** Fraction of the lunar disk illuminated by the Sun in `[0, 1]`. */
  readonly illuminatedFraction: number;
  /** `true` when `phaseCycleAngleDeg < 180` (waxing from New to Full), `false` when waning. */
  readonly waxing: boolean;
  /** Eight-part lunar phase classification. */
  readonly phaseName: MoonPhaseName;
  /** Position angle of the Moon's bright limb measured eastward from Celestial North in `[0, 360)`. */
  readonly brightLimbPositionAngleDeg: number;
  /** Geocentric Earth-Moon distance in kilometers. */
  readonly distanceKm: number;
  /** Geocentric Earth-Sun distance in astronomical units. */
  readonly sunDistanceAu: number;
  readonly metadata: LunarMetadata;
}

export type MoonIlluminationResult = MoonIlluminationSuccess | LunarErrorResult;

/**
 * Options for `nextPhase` and `previousPhase`.
 */
export interface MoonPhaseSearchOptions extends LunarCommonOptions {
  /**
   * Boundary rule when `instant` already lies on the target phase within `boundaryToleranceSeconds`.
   * - `false` (default): strictly after `instant` for `nextPhase`, strictly before `instant` for `previousPhase`.
   * - `true`: returns the phase at `instant` if within `boundaryToleranceSeconds`.
   */
  readonly inclusive?: boolean;
  /**
   * Tolerance in seconds for treating `instant` as coinciding with the target phase boundary.
   * Default `1` second. Must be finite and `>= 0`.
   */
  readonly boundaryToleranceSeconds?: number;
}

/**
 * Successful output of `nextPhase` and `previousPhase`.
 */
export interface MoonPhaseSearchSuccess {
  readonly ok: true;
  /** Exact UTC timestamp of the target lunar phase. */
  readonly instantUtc: string;
  /** Terrestrial Time Julian Date of the target lunar phase. */
  readonly jdTt: number;
  /** Resolved principal phase name if `targetCycleAngleDeg` is `0`, `90`, `180`, or `270`, otherwise `null`. */
  readonly principalPhase: PrincipalMoonPhase | null;
  /** Requested target cycle angle normalized to `[0, 360)`. */
  readonly targetCycleAngleDeg: number;
  /** Verified `phaseCycleAngleDeg` evaluated at the converged root. */
  readonly phaseCycleAngleDeg: number;
  /** Physical Sun-Moon-Earth phase angle in `[0, 180]` degrees at the converged root. */
  readonly physicalPhaseAngleDeg: number;
  /** Illuminated disk fraction `[0, 1]` at the converged root. */
  readonly illuminatedFraction: number;
  /** Geocentric Earth-Moon distance in kilometers at the converged root. */
  readonly distanceKm: number;
  readonly metadata: LunarMetadata;
}

export type MoonPhaseSearchResult = MoonPhaseSearchSuccess | LunarErrorResult;

/** Half-open UTC interval `[startUtc, endUtc)`. */
export interface UtcIntervalInput {
  readonly startUtc: LunarInstant;
  readonly endUtc: LunarInstant;
}

/**
 * Interval input accepted by `moonEvents`:
 * - Explicit half-open UTC interval `{ startUtc, endUtc }` (supports 23h/25h DST civil days)
 * - UTC civil date string shorthand `{ utcDate: "YYYY-MM-DD" }`
 * - UTC `CivilDate` shorthand `{ year, month, day }`
 */
export type MoonEventsInterval =
  | UtcIntervalInput
  | { readonly utcDate: string }
  | CivilDate;

/** Lunar limb reference for horizon crossing calculations. */
export type LunarLimb = "upper" | "center" | "lower";

/**
 * Options for `moonEvents`.
 */
export interface MoonEventsOptions extends LunarCommonOptions {
  /** Which part of the lunar disk defines rise/set crossing. Default `"upper"`. */
  readonly limb?: LunarLimb;
  /**
   * Standard atmospheric refraction at the horizon in arcminutes used to set the crossing threshold.
   * Default `34` arcminutes (USNO / Astronomical Almanac convention). Ignored if `refraction: "none"`
   * and not explicitly overridden; scaled by pressure/temperature if `refraction` specifies them.
   */
  readonly refractionAtHorizonArcmin?: number;
  /**
   * Custom local horizon altitude threshold in degrees (positive for elevated terrain obstruction).
   * Default `0`.
   */
  readonly horizonAltitudeDeg?: number;
  /**
   * When `true`, subtracts standard observer elevation dip `1.76' * sqrt(max(0, elevationMeters))`
   * from the horizon threshold. Default `false` (matches standard USNO sea-level astronomical horizon).
   */
  readonly includeHorizonDip?: boolean;
  /** Atmospheric refraction model used for reported `apparentAltitudeDeg` and pressure/temperature scaling. */
  readonly refraction?: RefractionOption;
  /** Coarse scan step size in minutes before extremum refinement and Brent root-finding. Default `5`. */
  readonly scanStepMinutes?: number;
}

/** Single moonrise or moonset event inside an interval. */
export interface MoonHorizonEvent {
  readonly kind: "rise" | "set";
  readonly instantUtc: string;
  readonly jdTt: number;
  readonly azimuthDeg: number | null;
  readonly geometricAltitudeDeg: number;
  readonly apparentAltitudeDeg: number;
  readonly topocentricSemidiameterDeg: number;
  readonly illuminatedFraction: number;
}

/** Single upper or lower lunar meridian transit event inside an interval. */
export interface MoonTransitEvent {
  readonly kind: "upper_transit" | "lower_transit";
  readonly instantUtc: string;
  readonly jdTt: number;
  readonly geometricAltitudeDeg: number;
  readonly apparentAltitudeDeg: number;
  readonly azimuthDeg: number | null;
  readonly illuminatedFraction: number;
  /** `true` if the Moon's crossing residual is `>= 0` (limb above horizon threshold) at transit. */
  readonly aboveHorizon: boolean;
}

/** Horizon crossing classification for `moonEvents`. */
export type MoonEventsStatus =
  | "ok"
  | "always_above"
  | "always_below"
  | "no_crossing";

/**
 * Successful output of `moonEvents`.
 */
export interface MoonEventsSuccess {
  readonly ok: true;
  readonly status: MoonEventsStatus;
  readonly intervalStartUtc: string;
  readonly intervalEndUtc: string;
  readonly rises: readonly MoonHorizonEvent[];
  readonly sets: readonly MoonHorizonEvent[];
  readonly upperTransits: readonly MoonTransitEvent[];
  readonly lowerTransits: readonly MoonTransitEvent[];
  /** Minimum horizon residual (`> 0` means above horizon threshold) sampled/refined over the interval. */
  readonly minHorizonResidualDeg: number;
  /** Maximum horizon residual (`< 0` means below horizon threshold) sampled/refined over the interval. */
  readonly maxHorizonResidualDeg: number;
  readonly metadata: LunarMetadata;
}

export type MoonEventsResult = MoonEventsSuccess | LunarErrorResult;

/** Altitude reference used by `moonlessWindows`. */
export type MoonlessAltitudeReference =
  | "upper_limb_apparent"
  | "center_apparent"
  | "center_geometric";

/**
 * Options for `moonlessWindows`.
 */
export interface MoonlessWindowsOptions extends LunarCommonOptions {
  /** Maximum permitted Moon altitude in degrees. Default `0`. */
  readonly maxAltitudeDeg?: number;
  /**
   * Altitude reference compared against `maxAltitudeDeg`.
   * Default `"upper_limb_apparent"` (matches moonrise/moonset upper-limb horizon at `maxAltitudeDeg = 0`).
   */
  readonly altitudeReference?: MoonlessAltitudeReference;
  /**
   * Optional maximum permitted illuminated fraction in `[0, 1]`.
   * When provided, combined with the altitude constraint via `illuminationMode` (default `"and"`).
   */
  readonly maxIlluminatedFraction?: number;
  /**
   * How `maxIlluminatedFraction` combines with `maxAltitudeDeg`:
   * - `"and"` (default): both `altitude <= maxAltitudeDeg` and `illuminatedFraction <= maxIlluminatedFraction` must hold.
   * - `"or"`: either `altitude <= maxAltitudeDeg` or `illuminatedFraction <= maxIlluminatedFraction` holds.
   */
  readonly illuminationMode?: "and" | "or";
  /** Minimum contiguous window duration in seconds to include in output. Default `0`. */
  readonly minDurationSeconds?: number;
  /** Horizon refraction in arcminutes for `"upper_limb_apparent"` at `maxAltitudeDeg = 0`. Default `34`. */
  readonly refractionAtHorizonArcmin?: number;
  /** Atmospheric refraction model for apparent altitudes. Default Saemundsson (1010 hPa, 10 C). */
  readonly refraction?: RefractionOption;
  /** Coarse scan step size in minutes. Default `5`. */
  readonly scanStepMinutes?: number;
}

/** Single contiguous half-open moonless observing window `[startUtc, endUtc)`. */
export interface MoonlessWindow {
  readonly startUtc: string;
  readonly endUtc: string;
  readonly durationSeconds: number;
  readonly maxMoonAltitudeDeg: number;
  readonly minIlluminatedFraction: number;
  readonly maxIlluminatedFraction: number;
}

/**
 * Successful output of `moonlessWindows`.
 */
export interface MoonlessWindowsSuccess {
  readonly ok: true;
  readonly windows: readonly MoonlessWindow[];
  readonly totalDurationSeconds: number;
  readonly metadata: LunarMetadata;
}

export type MoonlessWindowsResult = MoonlessWindowsSuccess | LunarErrorResult;
