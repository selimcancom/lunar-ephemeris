import { SECONDS_PER_DAY } from "@selimcan/astronomy-calendar";
import {
  normalizeSignedDegrees,
  trueToApparentAltitudeDeg,
} from "@selimcan/sky-geometry";
import { brentExtremum, brentRoot } from "./brent.js";
import {
  DEFAULT_HORIZON_REFRACTION_ARCMIN,
  MAX_SCAN_INTERVAL_DAYS,
} from "./constants.js";
import {
  computeIlluminationCore,
  evaluateGeocentricMoonState,
} from "./position.js";
import {
  buildLunarMetadata,
  jdTtToUtcAndUt1,
  resolveUtcInterval,
  type ResolvedInterval,
} from "./time.js";
import {
  computeTopocentricMoon,
  validateObserver,
  validateRefractionOption,
  type NormalizedRefractionConfig,
  type ValidatedObserver,
} from "./topocentric.js";
import type {
  LunarErrorResult,
  LunarLimb,
  LunarObserver,
  LunarStateProvider,
  MoonEventsInterval,
  MoonEventsOptions,
  MoonEventsResult,
  MoonEventsStatus,
  MoonHorizonEvent,
  MoonlessAltitudeReference,
  MoonlessWindow,
  MoonlessWindowsOptions,
  MoonlessWindowsResult,
  MoonTransitEvent,
  UtcIntervalInput,
} from "./types.js";

const ROOT_TOLERANCE_DAYS = 1e-7; // ~0.0086 seconds
const EVENT_DEDUP_DAYS = 1 / SECONDS_PER_DAY; // 1 second
const GRAZE_CHECK_THRESHOLD_DEG = 0.35;
const ZERO_TOLERANCE_DEG = 1e-6;

function resolveHorizonRefractionDeg(
  explicitArcmin: number | undefined,
  refraction: NormalizedRefractionConfig,
): number {
  if (explicitArcmin !== undefined) {
    return explicitArcmin / 60;
  }
  if (refraction.model === "none") {
    return 0;
  }
  return (DEFAULT_HORIZON_REFRACTION_ARCMIN * refraction.atmosphericScale) / 60;
}

function limbSign(limb: LunarLimb): number {
  if (limb === "upper") {
    return 1;
  }
  if (limb === "lower") {
    return -1;
  }
  return 0;
}

function interpolateDeltaT(
  jdTt: number,
  interval: ResolvedInterval,
): number {
  const span = interval.endJdTt - interval.startJdTt;
  if (span <= 0) {
    return interval.startDeltaTSeconds;
  }
  const frac = (jdTt - interval.startJdTt) / span;
  return (
    interval.startDeltaTSeconds +
    frac * (interval.endDeltaTSeconds - interval.startDeltaTSeconds)
  );
}

function buildScanGrid(
  startJdTt: number,
  endJdTt: number,
  scanStepMinutes: number,
): number[] {
  const stepDays = scanStepMinutes / 1440;
  const span = endJdTt - startJdTt;
  const count = Math.max(4, Math.ceil(span / stepDays));
  const grid: number[] = [];
  for (let i = 0; i <= count; i++) {
    grid.push(i === count ? endJdTt : startJdTt + (span * i) / count);
  }
  return grid;
}

interface RawHorizonCrossing {
  readonly kind: "rise" | "set";
  readonly jdTt: number;
}

function dedupeCrossings(
  raw: RawHorizonCrossing[],
  startJdTt: number,
  endJdTt: number,
): RawHorizonCrossing[] {
  const filtered = raw
    .filter((item) => item.jdTt >= startJdTt && item.jdTt < endJdTt)
    .sort((a, b) => a.jdTt - b.jdTt);

  const unique: RawHorizonCrossing[] = [];
  for (const item of filtered) {
    const prev = unique[unique.length - 1];
    if (
      prev !== undefined &&
      prev.kind === item.kind &&
      Math.abs(item.jdTt - prev.jdTt) < EVENT_DEDUP_DAYS
    ) {
      continue;
    }
    unique.push(item);
  }
  return unique;
}

function dedupeTimes(
  raw: number[],
  startJdTt: number,
  endJdTt: number,
): number[] {
  const filtered = raw
    .filter((t) => t >= startJdTt && t < endJdTt)
    .sort((a, b) => a - b);

  const unique: number[] = [];
  for (const t of filtered) {
    const prev = unique[unique.length - 1];
    if (prev !== undefined && Math.abs(t - prev) < EVENT_DEDUP_DAYS) {
      continue;
    }
    unique.push(t);
  }
  return unique;
}

/**
 * Find all moonrises, moonsets, upper meridian transits, and lower meridian transits
 * within a half-open UTC interval `[startUtc, endUtc)` or UTC civil date.
 *
 * Supports 0, 1, or 2+ events of each kind (including 23h/25h DST civil days and polar
 * circumpolar / never-rising lunar days). Uses exact WGS-84 topocentric parallax,
 * dynamic topocentric semidiameter, adaptive coarse scanning with extremum refinement
 * for grazing horizon crossings, and Brent root-finding.
 */
export function moonEvents(
  interval: MoonEventsInterval,
  observer: LunarObserver,
  options?: MoonEventsOptions,
): MoonEventsResult {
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

  const obsRes = validateObserver(observer);
  if (!obsRes.ok) {
    return obsRes;
  }

  const refractionRes = validateRefractionOption(options?.refraction);
  if (!refractionRes.ok) {
    return refractionRes;
  }

  const limb: LunarLimb = options?.limb ?? "upper";
  if (limb !== "upper" && limb !== "center" && limb !== "lower") {
    return {
      ok: false,
      code: "invalid_options",
      message: `Unsupported limb "${String(limb)}". Expected "upper", "center", or "lower".`,
    };
  }

  const horizonAltitudeDeg = options?.horizonAltitudeDeg ?? 0;
  if (
    typeof horizonAltitudeDeg !== "number" ||
    !Number.isFinite(horizonAltitudeDeg) ||
    horizonAltitudeDeg < -90 ||
    horizonAltitudeDeg > 90
  ) {
    return {
      ok: false,
      code: "invalid_options",
      message: `Expected options.horizonAltitudeDeg to be finite in [-90, 90]; received ${String(horizonAltitudeDeg)}.`,
    };
  }

  const explicitRefrArcmin = options?.refractionAtHorizonArcmin;
  if (
    explicitRefrArcmin !== undefined &&
    (typeof explicitRefrArcmin !== "number" ||
      !Number.isFinite(explicitRefrArcmin) ||
      explicitRefrArcmin < 0 ||
      explicitRefrArcmin > 180)
  ) {
    return {
      ok: false,
      code: "invalid_options",
      message: `Expected options.refractionAtHorizonArcmin to be finite in [0, 180]; received ${String(explicitRefrArcmin)}.`,
    };
  }

  const includeHorizonDip = options?.includeHorizonDip ?? false;
  if (typeof includeHorizonDip !== "boolean") {
    return {
      ok: false,
      code: "invalid_options",
      message: `Expected options.includeHorizonDip to be a boolean; received ${String(includeHorizonDip)}.`,
    };
  }

  const scanStepMinutes = options?.scanStepMinutes ?? 5;
  if (
    typeof scanStepMinutes !== "number" ||
    !Number.isFinite(scanStepMinutes) ||
    scanStepMinutes < 0.5 ||
    scanStepMinutes > 60
  ) {
    return {
      ok: false,
      code: "invalid_options",
      message: `Expected options.scanStepMinutes to be finite in [0.5, 60]; received ${String(scanStepMinutes)}.`,
    };
  }

  const intervalRes = resolveUtcInterval(interval, options?.timeScale);
  if (!intervalRes.ok) {
    return intervalRes;
  }

  const resolvedInterval = intervalRes.value;
  const validatedObs = obsRes.value;
  const refraction = refractionRes.value;
  const refractionAtHorizonDeg = resolveHorizonRefractionDeg(
    explicitRefrArcmin,
    refraction,
  );
  const dipDeg =
    includeHorizonDip && validatedObs.elevationMeters > 0
      ? -(1.76 / 60) * Math.sqrt(validatedObs.elevationMeters)
      : 0;
  const limbFactor = limbSign(limb);

  let providerError: LunarErrorResult | null = null;
  let customModel: string | undefined;

  const evalTopoAt = (jdTt: number) => {
    const moonRes = evaluateGeocentricMoonState(
      jdTt,
      options?.lunarStateProvider,
    );
    if (!moonRes.ok) {
      providerError = moonRes;
      return null;
    }
    if (moonRes.value.customModel !== undefined) {
      customModel = moonRes.value.customModel;
    }
    const deltaT = interpolateDeltaT(jdTt, resolvedInterval);
    const jdUt1 = jdTt - deltaT / SECONDS_PER_DAY;
    const topo = computeTopocentricMoon(
      {
        raDeg: moonRes.value.raDeg,
        decDeg: moonRes.value.decDeg,
        distanceKm: moonRes.value.distanceKm,
        equationOfEquinoxesDeg: moonRes.value.nutation.equationOfEquinoxesDeg,
      },
      validatedObs,
      jdUt1,
      jdTt,
      refraction,
    );
    const residualDeg =
      topo.geometricAltitudeDeg +
      refractionAtHorizonDeg +
      limbFactor * topo.topocentricSemidiameterDeg -
      horizonAltitudeDeg -
      dipDeg;
    return {
      residualDeg,
      hourAngleDeg: topo.hourAngleDeg,
      lowerHourAngleDeg:
        topo.hourAngleDeg === null
          ? null
          : normalizeSignedDegrees(topo.hourAngleDeg - 180),
    };
  };

  const evalResidual = (jdTt: number): number => {
    const sample = evalTopoAt(jdTt);
    return sample === null ? Number.NaN : sample.residualDeg;
  };

  const evalUpperHa = (jdTt: number): number => {
    const sample = evalTopoAt(jdTt);
    return sample === null || sample.hourAngleDeg === null
      ? Number.NaN
      : sample.hourAngleDeg;
  };

  const evalLowerHa = (jdTt: number): number => {
    const sample = evalTopoAt(jdTt);
    return sample === null || sample.lowerHourAngleDeg === null
      ? Number.NaN
      : sample.lowerHourAngleDeg;
  };

  const grid = buildScanGrid(
    resolvedInterval.startJdTt,
    resolvedInterval.endJdTt,
    scanStepMinutes,
  );

  const residuals: number[] = [];
  const upperHas: (number | null)[] = [];
  const lowerHas: (number | null)[] = [];

  for (const t of grid) {
    const sample = evalTopoAt(t);
    if (providerError !== null || sample === null) {
      return (
        providerError ?? {
          ok: false,
          code: "convergence_failed",
          message: "Failed to evaluate lunar topocentric state during scan.",
        }
      );
    }
    residuals.push(sample.residualDeg);
    upperHas.push(sample.hourAngleDeg);
    lowerHas.push(sample.lowerHourAngleDeg);
  }

  let minResidualIdx = 0;
  let maxResidualIdx = 0;
  let minResidualDeg = residuals[0] ?? 0;
  let maxResidualDeg = residuals[0] ?? 0;

  for (let i = 1; i < residuals.length; i++) {
    const r = residuals[i] ?? 0;
    if (r < minResidualDeg) {
      minResidualDeg = r;
      minResidualIdx = i;
    }
    if (r > maxResidualDeg) {
      maxResidualDeg = r;
      maxResidualIdx = i;
    }
  }

  // Refine overall minimum and maximum horizon residuals over the interval.
  const refineExtremumAtIdx = (idx: number, kind: "min" | "max"): number => {
    const leftIdx = Math.max(0, idx - 1);
    const rightIdx = Math.min(grid.length - 1, idx + 1);
    const a = grid[leftIdx];
    const b = grid[rightIdx];
    if (a === undefined || b === undefined || b <= a) {
      return residuals[idx] ?? 0;
    }
    const ext = brentExtremum(evalResidual, a, b, kind, { tolerance: 1e-7 });
    return ext.value;
  };

  const refinedMin = refineExtremumAtIdx(minResidualIdx, "min");
  const refinedMax = refineExtremumAtIdx(maxResidualIdx, "max");
  if (Number.isFinite(refinedMin) && refinedMin < minResidualDeg) {
    minResidualDeg = refinedMin;
  }
  if (Number.isFinite(refinedMax) && refinedMax > maxResidualDeg) {
    maxResidualDeg = refinedMax;
  }

  const rawCrossings: RawHorizonCrossing[] = [];
  const rawUpperTransits: number[] = [];
  const rawLowerTransits: number[] = [];
  const grazeThresholdDeg = Math.max(
    GRAZE_CHECK_THRESHOLD_DEG,
    0.002 * scanStepMinutes * scanStepMinutes,
  );

  for (let i = 0; i < grid.length - 1; i++) {
    const t0 = grid[i]!;
    const t1 = grid[i + 1]!;
    const r0 = residuals[i]!;
    const r1 = residuals[i + 1]!;

    // Horizon crossing detection.
    if (r0 < 0 && r1 > 0) {
      const root = brentRoot(evalResidual, t0, t1, {
        fa: r0,
        fb: r1,
        tolerance: ROOT_TOLERANCE_DAYS,
      });
      if (root !== null) {
        rawCrossings.push({ kind: "rise", jdTt: root });
      }
    } else if (r0 > 0 && r1 < 0) {
      const root = brentRoot(evalResidual, t0, t1, {
        fa: r0,
        fb: r1,
        tolerance: ROOT_TOLERANCE_DAYS,
      });
      if (root !== null) {
        rawCrossings.push({ kind: "set", jdTt: root });
      }
    } else if (r0 === 0) {
      const probeDt = Math.min(1 / SECONDS_PER_DAY, 0.25 * (t1 - t0));
      const before = i > 0 ? (residuals[i - 1] ?? 0) : evalResidual(t0 - probeDt);
      if (before < 0 && r1 > 0) {
        rawCrossings.push({ kind: "rise", jdTt: t0 });
      } else if (before > 0 && r1 < 0) {
        rawCrossings.push({ kind: "set", jdTt: t0 });
      }
    }

    // Grazing extremum check within interior or boundary segments close to horizon.
    if (r0 < 0 && r1 < 0 && Math.max(r0, r1) > -grazeThresholdDeg) {
      const ext = brentExtremum(evalResidual, t0, t1, "max", { tolerance: 1e-7 });
      if (ext.value > maxResidualDeg) {
        maxResidualDeg = ext.value;
      }
      if (ext.value > ZERO_TOLERANCE_DEG) {
        const riseRoot = brentRoot(evalResidual, t0, ext.x, {
          fa: r0,
          fb: ext.value,
          tolerance: ROOT_TOLERANCE_DAYS,
        });
        const setRoot = brentRoot(evalResidual, ext.x, t1, {
          fa: ext.value,
          fb: r1,
          tolerance: ROOT_TOLERANCE_DAYS,
        });
        if (riseRoot !== null) {
          rawCrossings.push({ kind: "rise", jdTt: riseRoot });
        }
        if (setRoot !== null) {
          rawCrossings.push({ kind: "set", jdTt: setRoot });
        }
      }
    } else if (
      r0 > 0 &&
      r1 > 0 &&
      Math.min(r0, r1) < grazeThresholdDeg
    ) {
      const ext = brentExtremum(evalResidual, t0, t1, "min", { tolerance: 1e-7 });
      if (ext.value < minResidualDeg) {
        minResidualDeg = ext.value;
      }
      if (ext.value < -ZERO_TOLERANCE_DEG) {
        const setRoot = brentRoot(evalResidual, t0, ext.x, {
          fa: r0,
          fb: ext.value,
          tolerance: ROOT_TOLERANCE_DAYS,
        });
        const riseRoot = brentRoot(evalResidual, ext.x, t1, {
          fa: ext.value,
          fb: r1,
          tolerance: ROOT_TOLERANCE_DAYS,
        });
        if (setRoot !== null) {
          rawCrossings.push({ kind: "set", jdTt: setRoot });
        }
        if (riseRoot !== null) {
          rawCrossings.push({ kind: "rise", jdTt: riseRoot });
        }
      }
    }

    // Upper meridian transit: local hour angle crosses 0 from negative to positive.
    const ha0 = upperHas[i] ?? null;
    const ha1 = upperHas[i + 1] ?? null;
    if (ha0 !== null && ha1 !== null) {
      if (ha0 === 0 && i === 0) {
        rawUpperTransits.push(t0);
      } else if (ha0 < 0 && ha1 >= 0 && ha1 - ha0 < 90) {
        const root = brentRoot(evalUpperHa, t0, t1, {
          fa: ha0,
          fb: ha1,
          tolerance: ROOT_TOLERANCE_DAYS,
        });
        if (root !== null) {
          rawUpperTransits.push(root);
        }
      }
    }

    // Lower meridian transit: lower hour angle crosses 0 from negative to positive.
    const lha0 = lowerHas[i] ?? null;
    const lha1 = lowerHas[i + 1] ?? null;
    if (lha0 !== null && lha1 !== null) {
      if (lha0 === 0 && i === 0) {
        rawLowerTransits.push(t0);
      } else if (lha0 < 0 && lha1 >= 0 && lha1 - lha0 < 90) {
        const root = brentRoot(evalLowerHa, t0, t1, {
          fa: lha0,
          fb: lha1,
          tolerance: ROOT_TOLERANCE_DAYS,
        });
        if (root !== null) {
          rawLowerTransits.push(root);
        }
      }
    }
  }

  if (providerError !== null) {
    return providerError;
  }

  const crossings = dedupeCrossings(
    rawCrossings,
    resolvedInterval.startJdTt,
    resolvedInterval.endJdTt,
  );
  const upperTransitTimes = dedupeTimes(
    rawUpperTransits,
    resolvedInterval.startJdTt,
    resolvedInterval.endJdTt,
  );
  const lowerTransitTimes = dedupeTimes(
    rawLowerTransits,
    resolvedInterval.startJdTt,
    resolvedInterval.endJdTt,
  );

  const rises: MoonHorizonEvent[] = [];
  const sets: MoonHorizonEvent[] = [];

  for (const crossing of crossings) {
    const utcAndUt1 = jdTtToUtcAndUt1(crossing.jdTt, options?.timeScale);
    if (!utcAndUt1.ok) {
      return utcAndUt1;
    }
    const moonRes = evaluateGeocentricMoonState(
      crossing.jdTt,
      options?.lunarStateProvider,
    );
    if (!moonRes.ok) {
      return moonRes;
    }
    const topo = computeTopocentricMoon(
      {
        raDeg: moonRes.value.raDeg,
        decDeg: moonRes.value.decDeg,
        distanceKm: moonRes.value.distanceKm,
        equationOfEquinoxesDeg: moonRes.value.nutation.equationOfEquinoxesDeg,
      },
      validatedObs,
      utcAndUt1.jdUt1,
      crossing.jdTt,
      refraction,
    );
    const illum = computeIlluminationCore(crossing.jdTt, moonRes.value);
    const event: MoonHorizonEvent = {
      kind: crossing.kind,
      instantUtc: utcAndUt1.instantUtc,
      jdTt: crossing.jdTt,
      azimuthDeg: topo.azimuthDeg,
      geometricAltitudeDeg: topo.geometricAltitudeDeg,
      apparentAltitudeDeg: topo.apparentAltitudeDeg,
      topocentricSemidiameterDeg: topo.topocentricSemidiameterDeg,
      illuminatedFraction: illum.illuminatedFraction,
    };
    if (crossing.kind === "rise") {
      rises.push(event);
    } else {
      sets.push(event);
    }
  }

  const buildTransitEvents = (
    times: readonly number[],
    kind: "upper_transit" | "lower_transit",
  ): { readonly ok: true; readonly events: MoonTransitEvent[] } | LunarErrorResult => {
    const events: MoonTransitEvent[] = [];
    for (const jdTt of times) {
      const utcAndUt1 = jdTtToUtcAndUt1(jdTt, options?.timeScale);
      if (!utcAndUt1.ok) {
        return utcAndUt1;
      }
      const moonRes = evaluateGeocentricMoonState(
        jdTt,
        options?.lunarStateProvider,
      );
      if (!moonRes.ok) {
        return moonRes;
      }
      const topo = computeTopocentricMoon(
        {
          raDeg: moonRes.value.raDeg,
          decDeg: moonRes.value.decDeg,
          distanceKm: moonRes.value.distanceKm,
          equationOfEquinoxesDeg: moonRes.value.nutation.equationOfEquinoxesDeg,
        },
        validatedObs,
        utcAndUt1.jdUt1,
        jdTt,
        refraction,
      );
      const illum = computeIlluminationCore(jdTt, moonRes.value);
      const residualDeg =
        topo.geometricAltitudeDeg +
        refractionAtHorizonDeg +
        limbFactor * topo.topocentricSemidiameterDeg -
        horizonAltitudeDeg -
        dipDeg;
      events.push({
        kind,
        instantUtc: utcAndUt1.instantUtc,
        jdTt,
        geometricAltitudeDeg: topo.geometricAltitudeDeg,
        apparentAltitudeDeg: topo.apparentAltitudeDeg,
        azimuthDeg: topo.azimuthDeg,
        illuminatedFraction: illum.illuminatedFraction,
        aboveHorizon: residualDeg >= 0,
      });
    }
    return { ok: true, events };
  };

  const upperRes = buildTransitEvents(upperTransitTimes, "upper_transit");
  if (!upperRes.ok) {
    return upperRes;
  }
  const lowerRes = buildTransitEvents(lowerTransitTimes, "lower_transit");
  if (!lowerRes.ok) {
    return lowerRes;
  }

  let status: MoonEventsStatus;
  if (rises.length > 0 || sets.length > 0) {
    status = "ok";
  } else if (minResidualDeg > ZERO_TOLERANCE_DEG) {
    status = "always_above";
  } else if (maxResidualDeg < -ZERO_TOLERANCE_DEG) {
    status = "always_below";
  } else {
    status = "no_crossing";
  }

  const midJdTt = 0.5 * (resolvedInterval.startJdTt + resolvedInterval.endJdTt);
  const metadata = buildLunarMetadata({
    jdTt: midJdTt,
    hasObserver: true,
    customModel,
    timeScaleWarnings: resolvedInterval.timeScaleWarnings,
  });

  return {
    ok: true,
    status,
    intervalStartUtc: resolvedInterval.startUtc,
    intervalEndUtc: resolvedInterval.endUtc,
    rises,
    sets,
    upperTransits: upperRes.events,
    lowerTransits: lowerRes.events,
    minHorizonResidualDeg: minResidualDeg,
    maxHorizonResidualDeg: maxResidualDeg,
    metadata,
  };
}

interface JdSpan {
  readonly startJdTt: number;
  readonly endJdTt: number;
}

function mergeJdSpans(spans: readonly JdSpan[]): JdSpan[] {
  if (spans.length === 0) {
    return [];
  }
  const sorted = [...spans].sort((a, b) => a.startJdTt - b.startJdTt);
  const merged: JdSpan[] = [sorted[0]!];
  for (let i = 1; i < sorted.length; i++) {
    const cur = sorted[i]!;
    const last = merged[merged.length - 1]!;
    if (cur.startJdTt <= last.endJdTt + 1e-9) {
      merged[merged.length - 1] = {
        startJdTt: last.startJdTt,
        endJdTt: Math.max(last.endJdTt, cur.endJdTt),
      };
    } else {
      merged.push(cur);
    }
  }
  return merged;
}

function intersectJdSpans(
  aList: readonly JdSpan[],
  bList: readonly JdSpan[],
): JdSpan[] {
  const result: JdSpan[] = [];
  let i = 0;
  let j = 0;
  while (i < aList.length && j < bList.length) {
    const a = aList[i]!;
    const b = bList[j]!;
    const start = Math.max(a.startJdTt, b.startJdTt);
    const end = Math.min(a.endJdTt, b.endJdTt);
    if (end > start + 1e-10) {
      result.push({ startJdTt: start, endJdTt: end });
    }
    if (a.endJdTt < b.endJdTt) {
      i++;
    } else {
      j++;
    }
  }
  return mergeJdSpans(result);
}

/**
 * Find all sub-intervals within `[startJdTt, endJdTt]` where `evalFn(t) <= threshold`.
 */
function findSubIntervalsAtOrBelow(
  grid: readonly number[],
  evalFn: (jdTt: number) => number,
  threshold: number,
  grazeBand: number,
): JdSpan[] | null {
  const startJdTt = grid[0]!;
  const endJdTt = grid[grid.length - 1]!;

  const shifted = (t: number): number => evalFn(t) - threshold;
  const vals: number[] = [];
  for (const t of grid) {
    const v = shifted(t);
    if (!Number.isFinite(v)) {
      return null;
    }
    vals.push(v);
  }

  const roots: number[] = [];
  for (let i = 0; i < grid.length - 1; i++) {
    const t0 = grid[i]!;
    const t1 = grid[i + 1]!;
    const v0 = vals[i]!;
    const v1 = vals[i + 1]!;

    if (v0 === 0) {
      roots.push(t0);
    }
    if (v1 === 0) {
      roots.push(t1);
    }
    if ((v0 < 0 && v1 > 0) || (v0 > 0 && v1 < 0)) {
      const root = brentRoot(shifted, t0, t1, {
        fa: v0,
        fb: v1,
        tolerance: ROOT_TOLERANCE_DAYS,
      });
      if (root !== null) {
        roots.push(root);
      }
    } else if (v0 < 0 && v1 < 0 && Math.max(v0, v1) > -grazeBand) {
      const ext = brentExtremum(shifted, t0, t1, "max", { tolerance: 1e-7 });
      if (ext.value > 0) {
        const r1 = brentRoot(shifted, t0, ext.x, {
          fa: v0,
          fb: ext.value,
          tolerance: ROOT_TOLERANCE_DAYS,
        });
        const r2 = brentRoot(shifted, ext.x, t1, {
          fa: ext.value,
          fb: v1,
          tolerance: ROOT_TOLERANCE_DAYS,
        });
        if (r1 !== null) {
          roots.push(r1);
        }
        if (r2 !== null) {
          roots.push(r2);
        }
      }
    } else if (v0 > 0 && v1 > 0 && Math.min(v0, v1) < grazeBand) {
      const ext = brentExtremum(shifted, t0, t1, "min", { tolerance: 1e-7 });
      if (ext.value < 0) {
        const r1 = brentRoot(shifted, t0, ext.x, {
          fa: v0,
          fb: ext.value,
          tolerance: ROOT_TOLERANCE_DAYS,
        });
        const r2 = brentRoot(shifted, ext.x, t1, {
          fa: ext.value,
          fb: v1,
          tolerance: ROOT_TOLERANCE_DAYS,
        });
        if (r1 !== null) {
          roots.push(r1);
        }
        if (r2 !== null) {
          roots.push(r2);
        }
      }
    }
  }

  const cuts = [startJdTt, ...roots.filter((r) => r > startJdTt && r < endJdTt), endJdTt].sort(
    (a, b) => a - b,
  );

  const kept: JdSpan[] = [];
  for (let i = 0; i < cuts.length - 1; i++) {
    const a = cuts[i];
    const b = cuts[i + 1];
    if (a === undefined || b === undefined || b - a <= 1e-10) {
      continue;
    }
    const midVal = shifted(0.5 * (a + b));
    if (!Number.isFinite(midVal)) {
      return null;
    }
    if (midVal <= 0) {
      kept.push({ startJdTt: a, endJdTt: b });
    }
  }

  return mergeJdSpans(kept);
}

/**
 * Intersect an array of arbitrary half-open UTC candidate intervals (such as
 * astronomical dark intervals) with intervals where the Moon satisfies
 * `altitude <= maxAltitudeDeg` (default `0` deg apparent upper limb) and optional
 * `maxIlluminatedFraction`, enforcing optional `minDurationSeconds` per contiguous window.
 */
export function moonlessWindows(
  candidateIntervals: readonly UtcIntervalInput[],
  observer: LunarObserver,
  options?: MoonlessWindowsOptions,
): MoonlessWindowsResult {
  if (!Array.isArray(candidateIntervals)) {
    return {
      ok: false,
      code: "invalid_interval",
      message: "Expected candidateIntervals to be an array of { startUtc, endUtc } intervals.",
    };
  }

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

  const obsRes = validateObserver(observer);
  if (!obsRes.ok) {
    return obsRes;
  }

  const refractionRes = validateRefractionOption(options?.refraction);
  if (!refractionRes.ok) {
    return refractionRes;
  }

  const maxAltitudeDeg = options?.maxAltitudeDeg ?? 0;
  if (
    typeof maxAltitudeDeg !== "number" ||
    !Number.isFinite(maxAltitudeDeg) ||
    maxAltitudeDeg < -90 ||
    maxAltitudeDeg > 90
  ) {
    return {
      ok: false,
      code: "invalid_options",
      message: `Expected options.maxAltitudeDeg to be finite in [-90, 90]; received ${String(maxAltitudeDeg)}.`,
    };
  }

  const altitudeReference: MoonlessAltitudeReference =
    options?.altitudeReference ?? "upper_limb_apparent";
  if (
    altitudeReference !== "upper_limb_apparent" &&
    altitudeReference !== "center_apparent" &&
    altitudeReference !== "center_geometric"
  ) {
    return {
      ok: false,
      code: "invalid_options",
      message: `Unsupported altitudeReference "${String(altitudeReference)}". Expected "upper_limb_apparent", "center_apparent", or "center_geometric".`,
    };
  }

  const maxIlluminatedFraction = options?.maxIlluminatedFraction;
  if (
    maxIlluminatedFraction !== undefined &&
    (typeof maxIlluminatedFraction !== "number" ||
      !Number.isFinite(maxIlluminatedFraction) ||
      maxIlluminatedFraction < 0 ||
      maxIlluminatedFraction > 1)
  ) {
    return {
      ok: false,
      code: "invalid_options",
      message: `Expected options.maxIlluminatedFraction to be finite in [0, 1]; received ${String(maxIlluminatedFraction)}.`,
    };
  }

  const illuminationMode = options?.illuminationMode ?? "and";
  if (illuminationMode !== "and" && illuminationMode !== "or") {
    return {
      ok: false,
      code: "invalid_options",
      message: `Unsupported illuminationMode "${String(illuminationMode)}". Expected "and" or "or".`,
    };
  }

  const minDurationSeconds = options?.minDurationSeconds ?? 0;
  if (
    typeof minDurationSeconds !== "number" ||
    !Number.isFinite(minDurationSeconds) ||
    minDurationSeconds < 0
  ) {
    return {
      ok: false,
      code: "invalid_options",
      message: `Expected options.minDurationSeconds to be a finite non-negative number; received ${String(minDurationSeconds)}.`,
    };
  }

  const explicitRefrArcmin = options?.refractionAtHorizonArcmin;
  if (
    explicitRefrArcmin !== undefined &&
    (typeof explicitRefrArcmin !== "number" ||
      !Number.isFinite(explicitRefrArcmin) ||
      explicitRefrArcmin < 0 ||
      explicitRefrArcmin > 180)
  ) {
    return {
      ok: false,
      code: "invalid_options",
      message: `Expected options.refractionAtHorizonArcmin to be finite in [0, 180]; received ${String(explicitRefrArcmin)}.`,
    };
  }

  const scanStepMinutes = options?.scanStepMinutes ?? 5;
  if (
    typeof scanStepMinutes !== "number" ||
    !Number.isFinite(scanStepMinutes) ||
    scanStepMinutes < 0.5 ||
    scanStepMinutes > 60
  ) {
    return {
      ok: false,
      code: "invalid_options",
      message: `Expected options.scanStepMinutes to be finite in [0.5, 60]; received ${String(scanStepMinutes)}.`,
    };
  }

  if (candidateIntervals.length === 0) {
    const metadata = buildLunarMetadata({
      jdTt: 2451545,
      hasObserver: true,
      customModel:
        options?.lunarStateProvider !== undefined
          ? "custom-lunar-state-provider"
          : undefined,
      timeScaleWarnings: [],
    });
    return {
      ok: true,
      windows: [],
      totalDurationSeconds: 0,
      metadata,
    };
  }

  const resolvedCandidates: ResolvedInterval[] = [];
  let totalCandidateDays = 0;
  for (let i = 0; i < candidateIntervals.length; i++) {
    const raw = candidateIntervals[i];
    if (raw === undefined || typeof raw !== "object" || raw === null || !("startUtc" in raw) || !("endUtc" in raw)) {
      return {
        ok: false,
        code: "invalid_interval",
        message: `Candidate interval at index ${i} must be an object with startUtc and endUtc.`,
      };
    }
    const res = resolveUtcInterval(raw, options?.timeScale);
    if (!res.ok) {
      return res;
    }
    totalCandidateDays += res.value.endJdTt - res.value.startJdTt;
    if (totalCandidateDays > MAX_SCAN_INTERVAL_DAYS) {
      return {
        ok: false,
        code: "interval_too_large",
        message: `Combined candidate intervals exceed maximum scan duration of ${MAX_SCAN_INTERVAL_DAYS} days.`,
      };
    }
    resolvedCandidates.push(res.value);
  }

  // Sort and merge overlapping or touching candidate intervals.
  resolvedCandidates.sort((a, b) => a.startJdTt - b.startJdTt);
  const mergedCandidates: ResolvedInterval[] = [];
  for (const cand of resolvedCandidates) {
    const last = mergedCandidates[mergedCandidates.length - 1];
    if (last !== undefined && cand.startJdTt <= last.endJdTt + 1e-9) {
      if (cand.endJdTt > last.endJdTt) {
        mergedCandidates[mergedCandidates.length - 1] = {
          startJdTt: last.startJdTt,
          endJdTt: cand.endJdTt,
          startDeltaTSeconds: last.startDeltaTSeconds,
          endDeltaTSeconds: cand.endDeltaTSeconds,
          startUtc: last.startUtc,
          endUtc: cand.endUtc,
          timeScaleWarnings: [
            ...last.timeScaleWarnings,
            ...cand.timeScaleWarnings,
          ],
        };
      }
    } else {
      mergedCandidates.push(cand);
    }
  }

  const validatedObs: ValidatedObserver = obsRes.value;
  const refraction = refractionRes.value;
  const refractionAtHorizonDeg = resolveHorizonRefractionDeg(
    explicitRefrArcmin,
    refraction,
  );
  const provider: LunarStateProvider | undefined = options?.lunarStateProvider;

  let providerError: LunarErrorResult | null = null;
  let customModel: string | undefined;

  const evalMetricsAt = (
    jdTt: number,
    refInterval: ResolvedInterval,
  ): { readonly altDeg: number; readonly illumFraction: number } | null => {
    const moonRes = evaluateGeocentricMoonState(jdTt, provider);
    if (!moonRes.ok) {
      providerError = moonRes;
      return null;
    }
    if (moonRes.value.customModel !== undefined) {
      customModel = moonRes.value.customModel;
    }
    const deltaT = interpolateDeltaT(jdTt, refInterval);
    const jdUt1 = jdTt - deltaT / SECONDS_PER_DAY;
    const topo = computeTopocentricMoon(
      {
        raDeg: moonRes.value.raDeg,
        decDeg: moonRes.value.decDeg,
        distanceKm: moonRes.value.distanceKm,
        equationOfEquinoxesDeg: moonRes.value.nutation.equationOfEquinoxesDeg,
      },
      validatedObs,
      jdUt1,
      jdTt,
      refraction,
    );

    let altDeg: number;
    if (altitudeReference === "center_geometric") {
      altDeg = topo.geometricAltitudeDeg;
    } else if (altitudeReference === "center_apparent") {
      altDeg = topo.apparentAltitudeDeg;
    } else if (maxAltitudeDeg === 0) {
      altDeg =
        topo.geometricAltitudeDeg +
        refractionAtHorizonDeg +
        topo.topocentricSemidiameterDeg;
    } else {
      const upperGeom = Math.max(
        -90,
        Math.min(90, topo.geometricAltitudeDeg + topo.topocentricSemidiameterDeg),
      );
      altDeg = trueToApparentAltitudeDeg(upperGeom, {
        model: refraction.model,
        pressureHpa: refraction.pressureHpa,
        temperatureC: refraction.temperatureC,
      });
    }

    const illum = computeIlluminationCore(jdTt, moonRes.value);
    return { altDeg, illumFraction: illum.illuminatedFraction };
  };

  const windows: MoonlessWindow[] = [];
  let totalDurationSeconds = 0;

  for (const cand of mergedCandidates) {
    const grid = buildScanGrid(cand.startJdTt, cand.endJdTt, scanStepMinutes);

    const evalAlt = (jdTt: number): number => {
      const m = evalMetricsAt(jdTt, cand);
      return m === null ? Number.NaN : m.altDeg;
    };

    const altSpans = findSubIntervalsAtOrBelow(
      grid,
      evalAlt,
      maxAltitudeDeg,
      Math.max(GRAZE_CHECK_THRESHOLD_DEG, 0.002 * scanStepMinutes * scanStepMinutes),
    );
    if (providerError !== null || altSpans === null) {
      return (
        providerError ?? {
          ok: false,
          code: "convergence_failed",
          message: "Failed to evaluate lunar altitude windows.",
        }
      );
    }

    let finalSpans: JdSpan[];
    if (maxIlluminatedFraction === undefined) {
      finalSpans = altSpans;
    } else {
      const evalIllum = (jdTt: number): number => {
        const m = evalMetricsAt(jdTt, cand);
        return m === null ? Number.NaN : m.illumFraction;
      };
      const illumSpans = findSubIntervalsAtOrBelow(
        grid,
        evalIllum,
        maxIlluminatedFraction,
        0.02,
      );
      if (providerError !== null || illumSpans === null) {
        return (
          providerError ?? {
            ok: false,
            code: "convergence_failed",
            message: "Failed to evaluate lunar illumination windows.",
          }
        );
      }
      finalSpans =
        illuminationMode === "and"
          ? intersectJdSpans(altSpans, illumSpans)
          : mergeJdSpans([...altSpans, ...illumSpans]);
    }

    for (const span of finalSpans) {
      const durationSeconds = (span.endJdTt - span.startJdTt) * SECONDS_PER_DAY;
      if (durationSeconds <= 0 || durationSeconds + 1e-6 < minDurationSeconds) {
        continue;
      }

      const startUtc =
        Math.abs(span.startJdTt - cand.startJdTt) < 1e-10
          ? cand.startUtc
          : (() => {
              const conv = jdTtToUtcAndUt1(span.startJdTt, options?.timeScale);
              return conv.ok ? conv.instantUtc : null;
            })();
      if (startUtc === null) {
        return {
          ok: false,
          code: "time_scale_error",
          message: "Failed to convert moonless window start to UTC.",
        };
      }

      const endUtc =
        Math.abs(span.endJdTt - cand.endJdTt) < 1e-10
          ? cand.endUtc
          : (() => {
              const conv = jdTtToUtcAndUt1(span.endJdTt, options?.timeScale);
              return conv.ok ? conv.instantUtc : null;
            })();
      if (endUtc === null) {
        return {
          ok: false,
          code: "time_scale_error",
          message: "Failed to convert moonless window end to UTC.",
        };
      }

      // Compute summary bounds (max altitude, min/max illuminated fraction) over window.
      const summaryGrid = buildScanGrid(
        span.startJdTt,
        span.endJdTt,
        Math.max(scanStepMinutes, 10),
      );
      let maxMoonAlt = -Infinity;
      let minIllum = Infinity;
      let maxIllum = -Infinity;
      for (const t of summaryGrid) {
        const m = evalMetricsAt(t, cand);
        if (providerError !== null || m === null) {
          return (
            providerError ?? {
              ok: false,
              code: "convergence_failed",
              message: "Failed to evaluate moonless window metrics.",
            }
          );
        }
        if (m.altDeg > maxMoonAlt) {
          maxMoonAlt = m.altDeg;
        }
        if (m.illumFraction < minIllum) {
          minIllum = m.illumFraction;
        }
        if (m.illumFraction > maxIllum) {
          maxIllum = m.illumFraction;
        }
      }

      windows.push({
        startUtc,
        endUtc,
        durationSeconds,
        maxMoonAltitudeDeg: maxMoonAlt,
        minIlluminatedFraction: minIllum,
        maxIlluminatedFraction: maxIllum,
      });
      totalDurationSeconds += durationSeconds;
    }
  }

  const firstCand = mergedCandidates[0];
  const lastCand = mergedCandidates[mergedCandidates.length - 1];
  const refJdTt =
    firstCand !== undefined && lastCand !== undefined
      ? 0.5 * (firstCand.startJdTt + lastCand.endJdTt)
      : 2451545;

  const warningSeen = new Set<string>();
  const allTsWarnings = mergedCandidates.flatMap((c) => c.timeScaleWarnings).filter((w) => {
    const key = `${w.code}:${w.message}`;
    if (warningSeen.has(key)) {
      return false;
    }
    warningSeen.add(key);
    return true;
  });

  const metadata = buildLunarMetadata({
    jdTt: refJdTt,
    hasObserver: true,
    customModel,
    timeScaleWarnings: allTsWarnings,
  });

  return {
    ok: true,
    windows,
    totalDurationSeconds,
    metadata,
  };
}
