import { DAYS_PER_JULIAN_CENTURY, J2000_JD } from "@selimcan/astronomy-calendar";
import {
  eclipticToEquatorial,
  normalizeDegrees,
  radToDeg,
} from "@selimcan/sky-geometry";
import { AU_KM } from "./constants.js";
import type { NutationResult } from "./nutation.js";

/**
 * Compact truncated VSOP87D Earth heliocentric spherical series
 * (Bretagnon & Francou 1988, Bureau des Longitudes / IMCCE; dynamical equinox
 * and ecliptic of date, Julian millennia tau = (jdTt - 2451545) / 365250).
 *
 * Includes all L terms >= 5e-7 rad (~0.1 arcsec), B terms >= 5e-7 rad,
 * and R terms >= 5e-6 AU, yielding ~0.5 arcsecond geocentric apparent solar
 * longitude accuracy across 1800 to 2200 CE.
 */
type VsopTerm = readonly [a: number, b: number, c: number];

const EARTH_L0: readonly VsopTerm[] = [
  [1.75347045673, 0, 0],
  [0.03341656456, 4.66925680417, 6283.0758499914],
  [0.00034894275, 4.62610241759, 12566.1516999828],
  [0.00003417571, 2.82886579606, 3.523118349],
  [0.00003497056, 2.74411800971, 5753.3848848968],
  [0.00003135896, 3.62767041758, 77713.7714681205],
  [0.00002676218, 4.41808351397, 7860.4193924392],
  [0.00002342687, 6.13516237631, 3930.2096962196],
  [0.00001273166, 2.03709655772, 529.6909650946],
  [0.00001324292, 0.74246356352, 11506.7697697936],
  [0.00000901855, 2.04505443513, 26.2983197998],
  [0.00001199167, 1.10962944315, 1577.3435424478],
  [0.00000857223, 3.50849156957, 398.1490034082],
  [0.00000779786, 1.17882652114, 5223.6939198022],
  [0.0000099025, 5.23268129594, 5884.9268465832],
  [0.00000753141, 2.53339053818, 5507.5532386674],
  [0.00000505264, 4.58292563052, 18849.2275499742],
  [0.00000492379, 4.20506639861, 775.522611324],
  [0.00000356655, 2.91954116867, 0.0673103028],
  [0.00000284125, 1.89869034186, 796.2980068164],
  [0.0000024281, 0.34481140906, 5486.777843175],
  [0.00000317087, 5.84901952218, 11790.6290886588],
  [0.00000271039, 0.31488607649, 10977.078804699],
  [0.0000020616, 4.80646606059, 2544.3144198834],
  [0.00000205385, 1.86947813692, 5573.1428014331],
  [0.00000202261, 2.45767795458, 6069.7767545534],
  [0.00000126184, 1.0830263021, 20.7753954924],
  [0.00000155516, 0.83306073807, 213.299095438],
  [0.00000115132, 0.64544911683, 0.9803210682],
  [0.00000102851, 0.63599846727, 4694.0029547076],
  [0.00000101724, 4.26679821365, 7.1135470008],
  [9.9206e-7, 6.20992940258, 2146.1654164752],
  [0.00000132212, 3.41118275555, 2942.4634232916],
  [9.7607e-7, 0.6810127227, 155.4203994342],
  [8.5128e-7, 1.29870743025, 6275.9623029906],
  [7.4651e-7, 1.75508916159, 5088.6288397668],
  [0.00000101895, 0.97569221824, 15720.8387848784],
  [8.4711e-7, 3.67080093025, 71430.69561812909],
  [7.3547e-7, 4.67926565481, 801.8209311238],
  [7.3874e-7, 3.50319443167, 3154.6870848956],
  [7.8756e-7, 3.03698313141, 12036.4607348882],
  [7.9637e-7, 1.807913307, 17260.1546546904],
  [8.5803e-7, 5.98322631256, 161000.6857376741],
  [5.6963e-7, 2.78430398043, 6286.5989683404],
  [6.1148e-7, 1.81839811024, 7084.8967811152],
  [6.9627e-7, 0.83297596966, 9437.762934887],
  [5.6116e-7, 4.38694880779, 14143.4952424306],
  [6.2449e-7, 3.97763880587, 8827.3902698748],
  [5.1145e-7, 0.28306864501, 5856.4776591154],
  [5.5577e-7, 3.47006009062, 6279.5527316424],
  [5.1605e-7, 1.33282746983, 1748.016413067],
  [5.1992e-7, 0.18914945834, 12139.5535091068],
];

const EARTH_L1: readonly VsopTerm[] = [
  [6283.31966747491, 0, 0],
  [0.00206058863, 2.67823455584, 6283.0758499914],
  [0.0000430343, 2.63512650414, 12566.1516999828],
  [0.00000425264, 1.59046980729, 3.523118349],
  [0.00000108977, 2.96618001993, 1577.3435424478],
  [9.3478e-7, 2.59212835365, 18849.2275499742],
  [0.00000119261, 5.79557487799, 26.2983197998],
  [7.2122e-7, 1.13846158196, 529.6909650946],
  [6.7768e-7, 1.87472304791, 398.1490034082],
  [6.7327e-7, 4.40918235168, 5507.5532386674],
  [5.9027e-7, 2.8879703846, 5223.6939198022],
  [5.5976e-7, 2.17471680261, 155.4203994342],
];

const EARTH_L2: readonly VsopTerm[] = [
  [0.0005291887, 0, 0],
  [0.00008719837, 1.07209665242, 6283.0758499914],
  [0.00000309125, 0.86728818832, 12566.1516999828],
];

const EARTH_L3: readonly VsopTerm[] = [
  [0.00000289226, 5.84384198723, 6283.0758499914],
];

const EARTH_L4: readonly VsopTerm[] = [
  [0.00000114084, 3.14159265359, 0],
];

const EARTH_B0: readonly VsopTerm[] = [
  [0.0000027962, 3.19870156017, 84334.66158130829],
  [0.00000101643, 5.42248619256, 5507.5532386674],
  [8.0445e-7, 3.88013204458, 5223.6939198022],
];

const EARTH_R0: readonly VsopTerm[] = [
  [1.00013988799, 0, 0],
  [0.01670699626, 3.09846350771, 6283.0758499914],
  [0.00013956023, 3.0552460962, 12566.1516999828],
  [0.0000308372, 5.19846674381, 77713.7714681205],
  [0.00001628461, 1.17387749012, 5753.3848848968],
  [0.00001575568, 2.84685245825, 7860.4193924392],
  [0.00000924799, 5.45292234084, 11506.7697697936],
  [0.00000542444, 4.56409149777, 3930.2096962196],
];

const EARTH_R1: readonly VsopTerm[] = [
  [0.00103018608, 1.10748969588, 6283.0758499914],
  [0.00001721238, 1.06442301418, 12566.1516999828],
  [0.00000702215, 3.14159265359, 0],
];

const EARTH_R2: readonly VsopTerm[] = [
  [0.00004359385, 5.78455133738, 6283.0758499914],
];

function evalSeries(terms: readonly VsopTerm[], tau: number): number {
  let sum = 0;
  for (const term of terms) {
    sum += term[0] * Math.cos(term[1] + term[2] * tau);
  }
  return sum;
}

export interface GeocentricSunState {
  /** Apparent geocentric ecliptic longitude of date in degrees `[0, 360)`. */
  readonly eclipticLonDeg: number;
  /** Apparent geocentric ecliptic latitude of date in degrees. */
  readonly eclipticLatDeg: number;
  /** Geocentric Earth-Sun distance in astronomical units. */
  readonly distanceAu: number;
  /** Geocentric Earth-Sun distance in kilometers. */
  readonly distanceKm: number;
  /** Apparent geocentric right ascension of date in degrees `[0, 360)`. */
  readonly raDeg: number;
  /** Apparent geocentric declination of date in degrees `[-90, 90]`. */
  readonly decDeg: number;
}

/**
 * Evaluate geocentric apparent solar position from the compact truncated VSOP87D
 * Earth series plus IAU 1980 nutation and annual aberration.
 *
 * Includes full Earth-Moon barycenter and planetary perturbations natively in VSOP87D,
 * achieving sub-arcsecond solar longitude accuracy across 1800 to 2200 CE.
 */
export function evaluateGeocentricSun(
  jdTt: number,
  nutation: NutationResult,
): GeocentricSunState {
  const tCenturies = (jdTt - J2000_JD) / DAYS_PER_JULIAN_CENTURY;
  const tau = tCenturies / 10; // Julian millennia from J2000.0
  const tau2 = tau * tau;
  const tau3 = tau2 * tau;
  const tau4 = tau2 * tau2;

  const lRad =
    evalSeries(EARTH_L0, tau) +
    evalSeries(EARTH_L1, tau) * tau +
    evalSeries(EARTH_L2, tau) * tau2 +
    evalSeries(EARTH_L3, tau) * tau3 +
    evalSeries(EARTH_L4, tau) * tau4;

  const bRad = evalSeries(EARTH_B0, tau);

  const distanceAu =
    evalSeries(EARTH_R0, tau) +
    evalSeries(EARTH_R1, tau) * tau +
    evalSeries(EARTH_R2, tau) * tau2;

  // Geocentric geometric ecliptic coordinates of the Sun (mean equinox of date):
  // Sun longitude = Earth heliocentric longitude + 180 deg; Sun latitude = -Earth latitude.
  const sunGeometricLonDeg = normalizeDegrees(radToDeg(lRad) + 180);
  const sunGeometricLatDeg = -radToDeg(bRad);

  // Convert from VSOP87 dynamical equinox to FK5/ICRF equinox (-0.09033" at J2000, Meeus Eq. 25.9).
  const lpDeg =
    sunGeometricLonDeg - 1.397 * tCenturies - 0.00031 * tCenturies * tCenturies;
  const lpRad = (lpDeg * Math.PI) / 180;
  const deltaLonFk5Deg = -0.09033 / 3600;
  const deltaLatFk5Deg =
    (0.03916 * (Math.cos(lpRad) - Math.sin(lpRad))) / 3600;

  // Annual aberration (-20.4898" / R) + nutation in longitude (Delta psi).
  const aberrationDeg = -(20.4898 / 3600) / distanceAu;
  const eclipticLonDeg = normalizeDegrees(
    sunGeometricLonDeg + deltaLonFk5Deg + nutation.deltaPsiDeg + aberrationDeg,
  );
  const eclipticLatDeg = sunGeometricLatDeg + deltaLatFk5Deg;
  const distanceKm = distanceAu * AU_KM;

  const eq = eclipticToEquatorial(
    { lonDeg: eclipticLonDeg, latDeg: eclipticLatDeg },
    nutation.trueObliquityDeg,
  );

  return {
    eclipticLonDeg,
    eclipticLatDeg,
    distanceAu,
    distanceKm,
    raDeg: eq.raDeg ?? 0,
    decDeg: eq.decDeg,
  };
}
