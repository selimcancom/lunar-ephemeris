import { SECONDS_PER_DAY } from "@selimcan/astronomy-calendar";
import { normalizeDegrees, signedDeltaDegrees } from "@selimcan/sky-geometry";
import { brentRoot } from "./brent.js";
import { MEAN_SYNODIC_MONTH_DAYS } from "./constants.js";
import {
  computeIlluminationCore,
  evaluateGeocentricMoonState,
} from "./position.js";
import { evaluateGeocentricSun } from "./solar.js";
import {
  buildLunarMetadata,
  jdTtToUtcAndUt1,
  resolveInstant,
} from "./time.js";
import type {
  LunarErrorResult,
  LunarInstant,
  MoonPhaseSearchOptions,
  MoonPhaseSearchResult,
  MoonPhaseTarget,
  PrincipalMoonPhase,
} from "./types.js";

const MAX_BOUNDARY_TOLERANCE_SECONDS = 10 * SECONDS_PER_DAY;
const ROOT_TOLERANCE_DAYS = 1e-9; // ~0.086 milliseconds

interface ParsedPhaseTarget {
  readonly targetCycleAngleDeg: number;
  readonly principalPhase: PrincipalMoonPhase | null;
}

function parsePhaseTarget(
  target: MoonPhaseTarget,
): { readonly ok: true; readonly value: ParsedPhaseTarget } | LunarErrorResult {
  if (typeof target === "string") {
    switch (target) {
      case "new_moon":
        return {
          ok: true,
          value: { targetCycleAngleDeg: 0, principalPhase: "new_moon" },
        };
      case "first_quarter":
        return {
          ok: true,
          value: { targetCycleAngleDeg: 90, principalPhase: "first_quarter" },
        };
      case "full_moon":
        return {
          ok: true,
          value: { targetCycleAngleDeg: 180, principalPhase: "full_moon" },
        };
      case "last_quarter":
        return {
          ok: true,
          value: { targetCycleAngleDeg: 270, principalPhase: "last_quarter" },
        };
      default:
        return {
          ok: false,
          code: "invalid_phase_target",
          message: `Unsupported phase name "${String(target)}". Expected "new_moon", "first_quarter", "full_moon", "last_quarter", or { targetCycleAngleDeg }.`,
        };
    }
  }

  if (
    typeof target === "object" &&
    target !== null &&
    "targetCycleAngleDeg" in target
  ) {
    const rawAngle = target.targetCycleAngleDeg;
    if (typeof rawAngle !== "number" || !Number.isFinite(rawAngle)) {
      return {
        ok: false,
        code: "invalid_phase_target",
        message: `Expected targetCycleAngleDeg to be a finite number; received ${String(rawAngle)}.`,
      };
    }
    const normalized = normalizeDegrees(rawAngle);
    const principalPhase: PrincipalMoonPhase | null =
      normalized === 0
        ? "new_moon"
        : normalized === 90
          ? "first_quarter"
          : normalized === 180
            ? "full_moon"
            : normalized === 270
              ? "last_quarter"
              : null;
    return {
      ok: true,
      value: { targetCycleAngleDeg: normalized, principalPhase },
    };
  }

  return {
    ok: false,
    code: "invalid_phase_target",
    message:
      'Expected phase target to be "new_moon", "first_quarter", "full_moon", "last_quarter", or { targetCycleAngleDeg }.',
  };
}

function searchPhase(
  instant: LunarInstant,
  phase: MoonPhaseTarget,
  direction: 1 | -1,
  options?: MoonPhaseSearchOptions,
): MoonPhaseSearchResult {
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

  const parsedTarget = parsePhaseTarget(phase);
  if (!parsedTarget.ok) {
    return parsedTarget;
  }

  const inclusive = options?.inclusive ?? false;
  if (typeof inclusive !== "boolean") {
    return {
      ok: false,
      code: "invalid_options",
      message: `Expected options.inclusive to be a boolean; received ${String(inclusive)}.`,
    };
  }

  const boundaryToleranceSeconds = options?.boundaryToleranceSeconds ?? 1;
  if (
    typeof boundaryToleranceSeconds !== "number" ||
    !Number.isFinite(boundaryToleranceSeconds) ||
    boundaryToleranceSeconds < 0 ||
    boundaryToleranceSeconds > MAX_BOUNDARY_TOLERANCE_SECONDS
  ) {
    return {
      ok: false,
      code: "invalid_options",
      message: `Expected options.boundaryToleranceSeconds to be finite in [0, ${MAX_BOUNDARY_TOLERANCE_SECONDS}]; received ${String(boundaryToleranceSeconds)}.`,
    };
  }

  const resolved = resolveInstant(instant, options?.timeScale, false);
  if (!resolved.ok) {
    return resolved;
  }

  const { targetCycleAngleDeg, principalPhase } = parsedTarget.value;
  let providerError: LunarErrorResult | null = null;

  const evalCycleAngle = (jdTt: number): number => {
    const moonRes = evaluateGeocentricMoonState(
      jdTt,
      options?.lunarStateProvider,
    );
    if (!moonRes.ok) {
      providerError = moonRes;
      return Number.NaN;
    }
    const moon = moonRes.value;
    const sun = evaluateGeocentricSun(jdTt, moon.nutation);
    return normalizeDegrees(moon.eclipticLonDeg - sun.eclipticLonDeg);
  };

  const evalResidual = (jdTt: number): number => {
    const cycleAngle = evalCycleAngle(jdTt);
    if (!Number.isFinite(cycleAngle)) {
      return Number.NaN;
    }
    return signedDeltaDegrees(targetCycleAngleDeg, cycleAngle);
  };

  const bracketAndSolveNear = (tCenter: number): number | null => {
    const fCenter = evalResidual(tCenter);
    if (!Number.isFinite(fCenter)) {
      return null;
    }
    if (fCenter === 0) {
      return tCenter;
    }

    const stepDays = 0.5;
    let a = tCenter;
    let fa = fCenter;
    let b = tCenter;
    let fb = fCenter;

    if (fCenter < 0) {
      for (let i = 0; i < 30; i++) {
        const nextB = b + stepDays;
        const nextFb = evalResidual(nextB);
        if (!Number.isFinite(nextFb)) {
          return null;
        }
        if (nextFb >= 0 && nextFb - fb < 180) {
          a = b;
          fa = fb;
          b = nextB;
          fb = nextFb;
          break;
        }
        a = b;
        fa = fb;
        b = nextB;
        fb = nextFb;
      }
    } else {
      for (let i = 0; i < 30; i++) {
        const nextA = a - stepDays;
        const nextFa = evalResidual(nextA);
        if (!Number.isFinite(nextFa)) {
          return null;
        }
        if (nextFa <= 0 && fa - nextFa < 180) {
          b = a;
          fb = fa;
          a = nextA;
          fa = nextFa;
          break;
        }
        b = a;
        fb = fa;
        a = nextA;
        fa = nextFa;
      }
    }

    if (fa > 0 || fb < 0 || fb - fa >= 180) {
      return null;
    }

    return brentRoot(evalResidual, a, b, {
      fa,
      fb,
      tolerance: ROOT_TOLERANCE_DAYS,
    });
  };

  const t0 = resolved.value.jdTt;
  const cycle0 = evalCycleAngle(t0);
  if (providerError !== null) {
    return providerError;
  }

  const r0 = signedDeltaDegrees(targetCycleAngleDeg, cycle0);
  let tRoot: number | null = null;

  // Check if t0 is close enough to a target phase to inspect exact boundary inclusion.
  // Scale angular gate to cover large user-supplied boundaryToleranceSeconds (up to 10 days).
  const angularGateDeg = Math.min(179, Math.max(30, (boundaryToleranceSeconds / SECONDS_PER_DAY) * 15 + 15));
  if (Math.abs(r0) < angularGateDeg) {
    const tNear = bracketAndSolveNear(t0);
    if (providerError !== null) {
      return providerError;
    }
    if (tNear !== null) {
      const diffSeconds = (tNear - t0) * SECONDS_PER_DAY;
      const withinTolerance = Math.abs(diffSeconds) <= boundaryToleranceSeconds;

      if (inclusive && withinTolerance) {
        tRoot = tNear;
      } else if (direction === 1) {
        if (
          inclusive
            ? diffSeconds >= -boundaryToleranceSeconds
            : diffSeconds > boundaryToleranceSeconds
        ) {
          tRoot = tNear;
        } else {
          // Advance one full synodic month from the excluded/past root.
          tRoot = bracketAndSolveNear(tNear + MEAN_SYNODIC_MONTH_DAYS);
        }
      } else {
        if (
          inclusive
            ? diffSeconds <= boundaryToleranceSeconds
            : diffSeconds < -boundaryToleranceSeconds
        ) {
          tRoot = tNear;
        } else {
          // Step back one full synodic month from the excluded/future root.
          tRoot = bracketAndSolveNear(tNear - MEAN_SYNODIC_MONTH_DAYS);
        }
      }
    }
  }

  if (tRoot === null) {
    if (providerError !== null) {
      return providerError;
    }
    const angularDeltaDeg =
      direction === 1
        ? normalizeDegrees(targetCycleAngleDeg - cycle0)
        : normalizeDegrees(cycle0 - targetCycleAngleDeg);
    const effectiveDeltaDeg = angularDeltaDeg === 0 ? 360 : angularDeltaDeg;
    const tGuess =
      t0 + direction * (effectiveDeltaDeg / 360) * MEAN_SYNODIC_MONTH_DAYS;
    tRoot = bracketAndSolveNear(tGuess);
  }

  if (providerError !== null) {
    return providerError;
  }

  if (tRoot === null || !Number.isFinite(tRoot)) {
    return {
      ok: false,
      code: "convergence_failed",
      message: `Failed to bracket and converge lunar phase target ${targetCycleAngleDeg} deg.`,
    };
  }

  const moonRes = evaluateGeocentricMoonState(
    tRoot,
    options?.lunarStateProvider,
  );
  if (!moonRes.ok) {
    return moonRes;
  }

  const utcAndUt1 = jdTtToUtcAndUt1(tRoot, options?.timeScale);
  if (!utcAndUt1.ok) {
    return utcAndUt1;
  }

  const illum = computeIlluminationCore(tRoot, moonRes.value);
  const metadata = buildLunarMetadata({
    jdTt: tRoot,
    hasObserver: false,
    customModel: moonRes.value.customModel,
    timeScaleWarnings: utcAndUt1.timeScaleWarnings,
  });

  return {
    ok: true,
    instantUtc: utcAndUt1.instantUtc,
    jdTt: tRoot,
    principalPhase,
    targetCycleAngleDeg,
    phaseCycleAngleDeg: illum.phaseCycleAngleDeg,
    physicalPhaseAngleDeg: illum.physicalPhaseAngleDeg,
    illuminatedFraction: illum.illuminatedFraction,
    distanceKm: illum.distanceKm,
    metadata,
  };
}

/**
 * Find the next occurrence of a principal lunar phase (`"new_moon"`, `"first_quarter"`,
 * `"full_moon"`, `"last_quarter"`) or arbitrary `{ targetCycleAngleDeg }` using
 * bracketed Brent root-finding on `signedDeltaDegrees(targetAngle, phaseCycleAngleDeg(t)) = 0`.
 *
 * By default (`inclusive: false`), strictly excludes phases within `boundaryToleranceSeconds`
 * (default `1` s) of `instant`. Set `inclusive: true` to return a boundary match.
 */
export function nextPhase(
  instant: LunarInstant,
  phase: MoonPhaseTarget,
  options?: MoonPhaseSearchOptions,
): MoonPhaseSearchResult {
  return searchPhase(instant, phase, 1, options);
}

/**
 * Find the previous occurrence of a principal lunar phase (`"new_moon"`, `"first_quarter"`,
 * `"full_moon"`, `"last_quarter"`) or arbitrary `{ targetCycleAngleDeg }` using
 * bracketed Brent root-finding on `signedDeltaDegrees(targetAngle, phaseCycleAngleDeg(t)) = 0`.
 *
 * By default (`inclusive: false`), strictly excludes phases within `boundaryToleranceSeconds`
 * (default `1` s) of `instant`. Set `inclusive: true` to return a boundary match.
 */
export function previousPhase(
  instant: LunarInstant,
  phase: MoonPhaseTarget,
  options?: MoonPhaseSearchOptions,
): MoonPhaseSearchResult {
  return searchPhase(instant, phase, -1, options);
}
