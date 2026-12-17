import { DAYS_PER_JULIAN_CENTURY, J2000_JD } from "@selimcan/astronomy-calendar";
import {
  degToRad,
  eclipticToEquatorial,
  normalizeDegrees,
  radToDeg,
} from "@selimcan/sky-geometry";
import {
  MOON_MEAN_RADIUS_KM,
  WGS84_EQUATORIAL_RADIUS_KM,
} from "./constants.js";
import { evaluateNutation, type NutationResult } from "./nutation.js";

/**
 * Truncated ELP-2000/82 longitude and distance periodic terms
 * (Chapront-Touze & Chapront 1983/1988; Meeus, Astronomical Algorithms, 2nd ed., Table 47.A).
 * Columns: [D, M, M', F, sigmaL (1e-6 deg), sigmaR (1e-3 km)]
 */
type LonDistTerm = readonly [
  d: number,
  m: number,
  mp: number,
  f: number,
  sigmaL: number,
  sigmaR: number,
];

const LON_DIST_TERMS: readonly LonDistTerm[] = [
  [0, 0, 1, 0, 6288774, -20905355],
  [2, 0, -1, 0, 1274027, -3699111],
  [2, 0, 0, 0, 658314, -2955968],
  [0, 0, 2, 0, 213618, -569925],
  [0, 1, 0, 0, -185116, 48888],
  [0, 0, 0, 2, -114332, -3149],
  [2, 0, -2, 0, 58793, 246158],
  [2, -1, -1, 0, 57066, -152138],
  [2, 0, 1, 0, 53322, -170733],
  [2, -1, 0, 0, 45758, -204586],
  [0, 1, -1, 0, -40923, -129620],
  [1, 0, 0, 0, -34720, 108743],
  [0, 1, 1, 0, -30383, 104755],
  [2, 0, 0, -2, 15327, 10321],
  [0, 0, 1, 2, -12528, 0],
  [0, 0, 1, -2, 10980, 79661],
  [4, 0, -1, 0, 10675, -34782],
  [0, 0, 3, 0, 10034, -23210],
  [4, 0, -2, 0, 8548, -21636],
  [2, 1, -1, 0, -7888, 24208],
  [2, 1, 0, 0, -6766, 30824],
  [1, 0, -1, 0, -5163, -8379],
  [1, 1, 0, 0, 4987, -16675],
  [2, -1, 1, 0, 4036, -12831],
  [2, 0, 2, 0, 3994, -10445],
  [4, 0, 0, 0, 3861, -11650],
  [2, 0, -3, 0, 3665, 14403],
  [0, 1, -2, 0, -2689, -7003],
  [2, 0, -1, 2, -2602, 0],
  [2, -1, -2, 0, 2390, 10056],
  [1, 0, 1, 0, -2348, 6322],
  [2, -2, 0, 0, 2236, -9884],
  [0, 1, 2, 0, -2120, 5751],
  [0, 2, 0, 0, -2069, 0],
  [2, -2, -1, 0, 2048, -4950],
  [2, 0, 1, -2, -1773, 4130],
  [2, 0, 0, 2, -1595, 0],
  [4, -1, -1, 0, 1215, -3958],
  [0, 0, 2, 2, -1110, 0],
  [3, 0, -1, 0, -892, 3258],
  [2, 1, 1, 0, -810, 2616],
  [4, -1, -2, 0, 759, -1897],
  [0, 2, -1, 0, -713, -2117],
  [2, 2, -1, 0, -700, 2354],
  [2, 1, -2, 0, 691, 0],
  [2, -1, 0, -2, 596, 0],
  [4, 0, 1, 0, 549, -1423],
  [0, 0, 4, 0, 537, -1117],
  [4, -1, 0, 0, 520, -1571],
  [1, 0, -2, 0, -487, -1739],
  [2, 1, 0, -2, -399, 0],
  [0, 0, 2, -2, -381, -4421],
  [1, 1, 1, 0, 351, 0],
  [3, 0, -2, 0, -340, 0],
  [4, 0, -3, 0, 330, 0],
  [2, -1, 2, 0, 327, 0],
  [0, 2, 1, 0, -323, 1165],
  [1, 1, -1, 0, 299, 0],
  [2, 0, 3, 0, 294, 0],
  [2, 0, -1, -2, 0, 8752],
];

/**
 * Truncated ELP-2000/82 latitude periodic terms
 * (Chapront-Touze & Chapront 1983/1988; Meeus, Astronomical Algorithms, 2nd ed., Table 47.B).
 * Columns: [D, M, M', F, sigmaB (1e-6 deg)]
 */
type LatTerm = readonly [
  d: number,
  m: number,
  mp: number,
  f: number,
  sigmaB: number,
];

const LAT_TERMS: readonly LatTerm[] = [
  [0, 0, 0, 1, 5128122],
  [0, 0, 1, 1, 280602],
  [0, 0, 1, -1, 277693],
  [2, 0, 0, -1, 173237],
  [2, 0, -1, 1, 55413],
  [2, 0, -1, -1, 46271],
  [2, 0, 0, 1, 32573],
  [0, 0, 2, 1, 17198],
  [2, 0, 1, -1, 9266],
  [0, 0, 2, -1, 8822],
  [2, -1, 0, -1, 8216],
  [2, 0, -2, -1, 4324],
  [2, 0, 1, 1, 4200],
  [2, 1, 0, -1, -3359],
  [2, -1, -1, 1, 2463],
  [2, -1, 0, 1, 2211],
  [2, -1, -1, -1, 2065],
  [0, 1, -1, -1, -1870],
  [4, 0, -1, -1, 1828],
  [0, 1, 0, 1, -1794],
  [0, 0, 0, 3, -1749],
  [0, 1, -1, 1, -1565],
  [1, 0, 0, 1, -1491],
  [0, 1, 1, 1, -1475],
  [0, 1, 1, -1, -1410],
  [0, 1, 0, -1, -1344],
  [1, 0, 0, -1, -1335],
  [0, 0, 3, 1, 1107],
  [4, 0, 0, -1, 1021],
  [4, 0, -1, 1, 833],
  [0, 0, 1, -3, 777],
  [4, 0, -2, 1, 671],
  [2, 0, 0, -3, 607],
  [2, 0, 2, -1, 596],
  [2, -1, 1, -1, 491],
  [2, 0, -2, 1, -451],
  [0, 0, 3, -1, 439],
  [2, 0, 2, 1, 422],
  [2, 0, -3, -1, 421],
  [2, 1, -1, 1, -366],
  [2, 1, 0, 1, -351],
  [4, 0, 0, 1, 331],
  [2, -1, 1, 1, 315],
  [2, -2, 0, -1, 302],
  [0, 0, 1, 3, -283],
  [2, 1, 1, -1, -229],
  [1, 1, 0, -1, 223],
  [1, 1, 0, 1, 223],
  [0, 1, -2, -1, -220],
  [2, 1, -1, -1, -220],
  [1, 0, 1, 1, -185],
  [2, -1, -2, -1, 181],
  [0, 1, 2, 1, -177],
  [4, 0, -2, -1, 176],
  [4, -1, -1, -1, 166],
  [1, 0, 1, -1, -164],
  [4, 0, 1, -1, 132],
  [1, 0, -1, -1, -119],
  [4, -1, 0, -1, 115],
  [2, -2, 0, 1, 107],
];

export interface Elp2000GeocentricMoon {
  readonly meanEclipticLonDeg: number;
  readonly eclipticLonDeg: number;
  readonly eclipticLatDeg: number;
  readonly distanceKm: number;
  readonly distanceEarthRadii: number;
  readonly horizontalParallaxDeg: number;
  readonly angularSemidiameterDeg: number;
  readonly raDeg: number;
  readonly decDeg: number;
  readonly nutation: NutationResult;
}

/**
 * Evaluate geocentric lunar position using the truncated ELP-2000/82 series
 * (60 longitude/distance terms, 60 latitude terms, Venus/Jupiter/Earth-flattening
 * additive perturbations) plus 63-term IAU 1980 nutation and IAU 2006 obliquity.
 */
export function evaluateElp2000Moon(jdTt: number): Elp2000GeocentricMoon {
  const t = (jdTt - J2000_JD) / DAYS_PER_JULIAN_CENTURY;
  const t2 = t * t;
  const t3 = t2 * t;
  const t4 = t2 * t2;

  // Fundamental arguments in degrees (Meeus Ch. 47, Eq. 47.1 to 47.5).
  const lpDeg =
    218.3164477 +
    481267.88123421 * t -
    0.0015786 * t2 +
    t3 / 538841 -
    t4 / 65194000;
  const dDeg =
    297.8501921 +
    445267.1114034 * t -
    0.0018819 * t2 +
    t3 / 545868 -
    t4 / 113065000;
  const mDeg =
    357.5291092 + 35999.0502909 * t - 0.0001536 * t2 + t3 / 24490000;
  const mpDeg =
    134.9633964 +
    477198.8675055 * t +
    0.0087414 * t2 +
    t3 / 69699 -
    t4 / 14712000;
  const fDeg =
    93.272095 +
    483202.0175233 * t -
    0.0036539 * t2 -
    t3 / 3526000 +
    t4 / 863310000;

  // Additive arguments for Venus, Jupiter, and Earth flattening.
  const a1Deg = 119.75 + 131.849 * t;
  const a2Deg = 53.09 + 479264.29 * t;
  const a3Deg = 313.45 + 481266.484 * t;

  // Eccentricity correction factor for terms containing M.
  const e = 1 - 0.002516 * t - 0.0000074 * t2;
  const e2 = e * e;

  const lpRad = degToRad(normalizeDegrees(lpDeg));
  const dRad = degToRad(normalizeDegrees(dDeg));
  const mRad = degToRad(normalizeDegrees(mDeg));
  const mpRad = degToRad(normalizeDegrees(mpDeg));
  const fRad = degToRad(normalizeDegrees(fDeg));
  const a1Rad = degToRad(normalizeDegrees(a1Deg));
  const a2Rad = degToRad(normalizeDegrees(a2Deg));
  const a3Rad = degToRad(normalizeDegrees(a3Deg));

  let sigmaL = 0;
  let sigmaR = 0;

  for (const term of LON_DIST_TERMS) {
    const arg =
      term[0] * dRad + term[1] * mRad + term[2] * mpRad + term[3] * fRad;
    const absM = Math.abs(term[1]);
    const factor = absM === 0 ? 1 : absM === 1 ? e : e2;
    if (term[4] !== 0) {
      sigmaL += factor * term[4] * Math.sin(arg);
    }
    if (term[5] !== 0) {
      sigmaR += factor * term[5] * Math.cos(arg);
    }
  }

  // Additive longitude perturbations (Venus, Earth flattening, Jupiter).
  sigmaL +=
    3958 * Math.sin(a1Rad) +
    1962 * Math.sin(lpRad - fRad) +
    318 * Math.sin(a2Rad);

  let sigmaB = 0;
  for (const term of LAT_TERMS) {
    const arg =
      term[0] * dRad + term[1] * mRad + term[2] * mpRad + term[3] * fRad;
    const absM = Math.abs(term[1]);
    const factor = absM === 0 ? 1 : absM === 1 ? e : e2;
    sigmaB += factor * term[4] * Math.sin(arg);
  }

  // Additive latitude perturbations (Earth flattening, Venus, lunar figure).
  sigmaB +=
    -2235 * Math.sin(lpRad) +
    382 * Math.sin(a3Rad) +
    175 * Math.sin(a1Rad - fRad) +
    175 * Math.sin(a1Rad + fRad) +
    127 * Math.sin(lpRad - mpRad) -
    115 * Math.sin(lpRad + mpRad);

  const meanEclipticLonDeg = normalizeDegrees(lpDeg + sigmaL / 1000000);
  const eclipticLatDeg = sigmaB / 1000000;
  const distanceKm = 385000.56 + sigmaR / 1000;

  const nutation = evaluateNutation(jdTt);
  const eclipticLonDeg = normalizeDegrees(
    meanEclipticLonDeg + nutation.deltaPsiDeg,
  );

  const eq = eclipticToEquatorial(
    { lonDeg: eclipticLonDeg, latDeg: eclipticLatDeg },
    nutation.trueObliquityDeg,
  );
  const raDeg = eq.raDeg ?? 0;
  const decDeg = eq.decDeg;

  const distanceEarthRadii = distanceKm / WGS84_EQUATORIAL_RADIUS_KM;
  const horizontalParallaxDeg = radToDeg(
    Math.asin(Math.min(1, WGS84_EQUATORIAL_RADIUS_KM / distanceKm)),
  );
  const angularSemidiameterDeg = radToDeg(
    Math.asin(Math.min(1, MOON_MEAN_RADIUS_KM / distanceKm)),
  );

  return {
    meanEclipticLonDeg,
    eclipticLonDeg,
    eclipticLatDeg,
    distanceKm,
    distanceEarthRadii,
    horizontalParallaxDeg,
    angularSemidiameterDeg,
    raDeg,
    decDeg,
    nutation,
  };
}
