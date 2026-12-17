import { DAYS_PER_JULIAN_CENTURY, J2000_JD } from "@selimcan/astronomy-calendar";
import { degToRad, meanObliquityIau2006Deg } from "@selimcan/sky-geometry";

/**
 * IAU 1980 63-term nutation table (Meeus, Astronomical Algorithms, 2nd ed., Table 22.A).
 * Columns: [D, M, M', F, Omega, psi0, psi1, eps0, eps1]
 * Coefficients psi0, psi1, eps0, eps1 are in units of 0.0001 arcseconds.
 */
type NutationTerm = readonly [
  d: number,
  m: number,
  mp: number,
  f: number,
  omega: number,
  psi0: number,
  psi1: number,
  eps0: number,
  eps1: number,
];

const NUTATION_TERMS: readonly NutationTerm[] = [
  [0, 0, 0, 0, 1, -171996, -174.2, 92025, 8.9],
  [-2, 0, 0, 2, 2, -13187, -1.6, 5736, -3.1],
  [0, 0, 0, 2, 2, -2274, -0.2, 977, -0.5],
  [0, 0, 0, 0, 2, 2062, 0.2, -895, 0.5],
  [0, 1, 0, 0, 0, 1426, -3.4, 54, -0.1],
  [0, 0, 1, 0, 0, 712, 0.1, -7, 0],
  [-2, 1, 0, 2, 2, -517, 1.2, 224, -0.6],
  [0, 0, 0, 2, 1, -386, -0.4, 200, 0],
  [0, 0, 1, 2, 2, -301, 0, 129, -0.1],
  [-2, -1, 0, 2, 2, 217, -0.5, -95, 0.3],
  [-2, 0, 1, 0, 0, -158, 0, 0, 0],
  [-2, 0, 0, 2, 1, 129, 0.1, -70, 0],
  [0, 0, -1, 2, 2, 123, 0, -53, 0],
  [2, 0, 0, 0, 0, 63, 0, 0, 0],
  [0, 0, 1, 0, 1, 63, 0.1, -33, 0],
  [2, 0, -1, 2, 2, -59, 0, 26, 0],
  [0, 0, -1, 0, 1, -58, -0.1, 32, 0],
  [0, 0, 1, 2, 1, -51, 0, 27, 0],
  [-2, 0, 2, 0, 0, 48, 0, 0, 0],
  [0, 0, -2, 2, 1, 46, 0, -24, 0],
  [2, 0, 0, 2, 2, -38, 0, 16, 0],
  [0, 0, 2, 2, 2, -31, 0, 13, 0],
  [0, 0, 2, 0, 0, 29, 0, 0, 0],
  [-2, 0, 1, 2, 2, 29, 0, -12, 0],
  [0, 0, 0, 2, 0, 26, 0, 0, 0],
  [-2, 0, 0, 2, 0, -22, 0, 0, 0],
  [0, 0, -1, 2, 1, 21, 0, -10, 0],
  [0, 2, 0, 0, 0, 17, -0.1, 0, 0],
  [2, 0, -1, 0, 1, 16, 0, -8, 0],
  [-2, 2, 0, 2, 2, -16, 0.1, 7, 0],
  [0, 1, 0, 0, 1, -15, 0, 9, 0],
  [-2, 0, 1, 0, 1, -13, 0, 7, 0],
  [0, -1, 0, 0, 1, -12, 0, 6, 0],
  [0, 0, 2, -2, 0, 11, 0, 0, 0],
  [2, 0, -1, 2, 1, -10, 0, 5, 0],
  [2, 0, 1, 2, 2, -8, 0, 3, 0],
  [0, 1, 0, 2, 2, 7, 0, -3, 0],
  [-2, 1, 1, 0, 0, -7, 0, 0, 0],
  [0, -1, 0, 2, 2, -7, 0, 3, 0],
  [2, 0, 0, 2, 1, -7, 0, 3, 0],
  [2, 0, 1, 0, 0, 6, 0, 0, 0],
  [-2, 0, 2, 2, 2, 6, 0, -3, 0],
  [-2, 0, 1, 2, 1, 6, 0, -3, 0],
  [2, 0, -2, 0, 1, -6, 0, 3, 0],
  [2, 0, 0, 0, 1, -6, 0, 3, 0],
  [0, -1, 1, 0, 0, 5, 0, 0, 0],
  [-2, -1, 0, 2, 1, -5, 0, 3, 0],
  [-2, 0, 0, 0, 1, -5, 0, 3, 0],
  [0, 0, 2, 2, 1, -5, 0, 3, 0],
  [-2, 0, 2, 0, 1, 4, 0, 0, 0],
  [-2, 1, 0, 2, 1, 4, 0, 0, 0],
  [0, 0, 1, -2, 0, 4, 0, 0, 0],
  [-1, 0, 1, 0, 0, -4, 0, 0, 0],
  [-2, 1, 0, 0, 0, -4, 0, 0, 0],
  [1, 0, 0, 0, 0, -4, 0, 0, 0],
  [0, 0, 1, 2, 0, 3, 0, 0, 0],
  [0, 0, -2, 2, 2, -3, 0, 0, 0],
  [-1, -1, 1, 0, 0, -3, 0, 0, 0],
  [0, 1, 1, 0, 0, -3, 0, 0, 0],
  [0, -1, 1, 2, 2, -3, 0, 0, 0],
  [2, -1, -1, 2, 2, -3, 0, 0, 0],
  [0, 0, 3, 2, 2, -3, 0, 0, 0],
  [2, -1, 0, 2, 2, -3, 0, 0, 0],
];

export interface NutationResult {
  /** Nutation in longitude (Delta psi) in degrees. */
  readonly deltaPsiDeg: number;
  /** Nutation in obliquity (Delta epsilon) in degrees. */
  readonly deltaEpsDeg: number;
  /** IAU 2006 mean obliquity of the ecliptic in degrees. */
  readonly meanObliquityDeg: number;
  /** True obliquity of the ecliptic (mean + Delta epsilon) in degrees. */
  readonly trueObliquityDeg: number;
  /** Equation of the equinoxes (Delta psi * cos(trueObliquity)) in degrees. */
  readonly equationOfEquinoxesDeg: number;
}

/**
 * Evaluate the 63-term IAU 1980 nutation series and IAU 2006 mean/true obliquity
 * for Terrestrial Time Julian Date `jdTt`.
 */
export function evaluateNutation(jdTt: number): NutationResult {
  const t = (jdTt - J2000_JD) / DAYS_PER_JULIAN_CENTURY;
  const t2 = t * t;
  const t3 = t2 * t;

  // Fundamental Delaunay arguments in degrees (Meeus Ch. 22, p. 144).
  const d = 297.85036 + 445267.11148 * t - 0.0019142 * t2 + t3 / 189474;
  const m = 357.52772 + 35999.05034 * t - 0.0001603 * t2 - t3 / 300000;
  const mp = 134.96298 + 477198.867398 * t + 0.0086972 * t2 + t3 / 56250;
  const f = 93.27191 + 483202.017538 * t - 0.0036825 * t2 + t3 / 327270;
  const omega = 125.04452 - 1934.136261 * t + 0.0020708 * t2 + t3 / 450000;

  const dRad = degToRad(d);
  const mRad = degToRad(m);
  const mpRad = degToRad(mp);
  const fRad = degToRad(f);
  const omegaRad = degToRad(omega);

  let sumPsi = 0;
  let sumEps = 0;

  for (const term of NUTATION_TERMS) {
    const arg =
      term[0] * dRad +
      term[1] * mRad +
      term[2] * mpRad +
      term[3] * fRad +
      term[4] * omegaRad;
    const psiCoeff = term[5] + term[6] * t;
    const epsCoeff = term[7] + term[8] * t;
    if (psiCoeff !== 0) {
      sumPsi += psiCoeff * Math.sin(arg);
    }
    if (epsCoeff !== 0) {
      sumEps += epsCoeff * Math.cos(arg);
    }
  }

  // Convert 0.0001 arcseconds to degrees: / (10000 * 3600).
  const deltaPsiDeg = sumPsi / 36000000;
  const deltaEpsDeg = sumEps / 36000000;
  const meanObliquityDeg = meanObliquityIau2006Deg(jdTt);
  const trueObliquityDeg = meanObliquityDeg + deltaEpsDeg;
  const equationOfEquinoxesDeg =
    deltaPsiDeg * Math.cos(degToRad(trueObliquityDeg));

  return {
    deltaPsiDeg,
    deltaEpsDeg,
    meanObliquityDeg,
    trueObliquityDeg,
    equationOfEquinoxesDeg,
  };
}
