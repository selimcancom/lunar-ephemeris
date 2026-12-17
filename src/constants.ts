/** IAU 2015 / JPL DE441 mean volumetric radius of the Moon in kilometers. */
export const MOON_MEAN_RADIUS_KM = 1737.4;

/** WGS-84 Earth equatorial radius in kilometers. */
export const WGS84_EQUATORIAL_RADIUS_KM = 6378.137;

/** WGS-84 Earth flattening factor (1 / 298.257223563). */
export const WGS84_FLATTENING = 1 / 298.257223563;

/** WGS-84 Earth polar radius in kilometers. */
export const WGS84_POLAR_RADIUS_KM =
  WGS84_EQUATORIAL_RADIUS_KM * (1 - WGS84_FLATTENING);

/** WGS-84 first eccentricity squared: f * (2 - f). */
export const WGS84_ECCENTRICITY_SQ =
  WGS84_FLATTENING * (2 - WGS84_FLATTENING);

/** IAU 2012 exact astronomical unit in kilometers. */
export const AU_KM = 149597870.7;

/** Mean synodic month (New Moon to New Moon) in Julian days at J2000.0. */
export const MEAN_SYNODIC_MONTH_DAYS = 29.530588861;

/** Standard atmospheric refraction at the astronomical horizon in arcminutes. */
export const DEFAULT_HORIZON_REFRACTION_ARCMIN = 34;

/** Minimum allowed observer elevation in meters (below Mariana Trench). */
export const MIN_OBSERVER_ELEVATION_METERS = -12000;

/** Maximum allowed observer elevation in meters (Karman line). */
export const MAX_OBSERVER_ELEVATION_METERS = 100000;

/** Maximum allowed scan duration in days for event and window queries. */
export const MAX_SCAN_INTERVAL_DAYS = 400;

/** Nominal validity range (Julian years) for the truncated ELP-2000/82 model. */
export const NOMINAL_YEAR_RANGE: readonly [number, number] = [1800, 2200];

/** Extended validity range (Julian years) before secular terms degrade further. */
export const EXTENDED_YEAR_RANGE: readonly [number, number] = [-1000, 3000];
