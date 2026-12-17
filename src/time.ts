import {
  addSecondsToTwoPartJd,
  convertTimeScale,
  DAYS_PER_JULIAN_CENTURY,
  formatIsoUtc,
  J2000_JD,
  SECONDS_PER_DAY,
  toJulianDate,
  type CivilDate,
  type ConvertTimeScaleOptions,
  type TimeScaleInput,
  type TimeScaleWarning,
  type TwoPartJulianDate,
} from "@selimcan/astronomy-calendar";
import {
  EXTENDED_YEAR_RANGE,
  MAX_SCAN_INTERVAL_DAYS,
  MOON_MEAN_RADIUS_KM,
  NOMINAL_YEAR_RANGE,
} from "./constants.js";
import type {
  LunarCoverage,
  LunarErrorResult,
  LunarInstant,
  LunarMetadata,
  LunarWarning,
  MoonEventsInterval,
  UtcIntervalInput,
} from "./types.js";

export interface ResolvedInstant {
  readonly jdTt: number;
  readonly twoPartTt: TwoPartJulianDate;
  readonly jdUt1: number | null;
  readonly deltaTSeconds: number | null;
  readonly instantUtc: string | null;
  readonly timeScaleWarnings: readonly TimeScaleWarning[];
}

export type ResolveInstantResult =
  | { readonly ok: true; readonly value: ResolvedInstant }
  | LunarErrorResult;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function mergeTimeScaleOptions(
  options?: ConvertTimeScaleOptions,
): ConvertTimeScaleOptions {
  if (options === undefined) {
    return { allowPre1972Ut1Approximation: true };
  }
  return {
    ...options,
    allowPre1972Ut1Approximation: options.allowPre1972Ut1Approximation ?? true,
  };
}

function toTimeScaleInput(
  instant: LunarInstant,
): { readonly ok: true; readonly input: TimeScaleInput } | LunarErrorResult {
  if (typeof instant === "string") {
    if (instant.trim().length === 0) {
      return {
        ok: false,
        code: "invalid_instant",
        message: "Instant string must be a non-empty ISO-8601 UTC timestamp.",
      };
    }
    return { ok: true, input: { scale: "UTC", iso: instant } };
  }

  if (instant instanceof Date) {
    const ms = instant.getTime();
    if (!Number.isFinite(ms)) {
      return {
        ok: false,
        code: "invalid_instant",
        message: "Date instance is invalid (NaN timestamp).",
      };
    }
    return {
      ok: true,
      input: {
        scale: "UTC",
        dateTime: {
          year: instant.getUTCFullYear(),
          month: instant.getUTCMonth() + 1,
          day: instant.getUTCDate(),
          hour: instant.getUTCHours(),
          minute: instant.getUTCMinutes(),
          second: instant.getUTCSeconds() + instant.getUTCMilliseconds() / 1000,
        },
      },
    };
  }

  if (isPlainObject(instant) && typeof instant.scale === "string") {
    return { ok: true, input: instant as unknown as TimeScaleInput };
  }

  return {
    ok: false,
    code: "invalid_instant",
    message:
      "Expected instant to be an ISO-8601 UTC string, a valid Date, or a TimeScaleInput object.",
  };
}

function dedupeTimeScaleWarnings(
  lists: readonly (readonly TimeScaleWarning[])[],
): readonly TimeScaleWarning[] {
  const seen = new Set<string>();
  const merged: TimeScaleWarning[] = [];
  for (const list of lists) {
    for (const w of list) {
      const key = `${w.code}:${w.message}`;
      if (!seen.has(key)) {
        seen.add(key);
        merged.push(w);
      }
    }
  }
  return merged;
}

/**
 * Resolve any accepted `LunarInstant` into TT (always), UT1 (when `needUt1` is true),
 * and canonical ISO-8601 UTC string.
 */
export function resolveInstant(
  instant: LunarInstant,
  timeScaleOptions?: ConvertTimeScaleOptions,
  needUt1 = false,
): ResolveInstantResult {
  if (
    timeScaleOptions !== undefined &&
    !isPlainObject(timeScaleOptions)
  ) {
    return {
      ok: false,
      code: "invalid_options",
      message: "Expected options.timeScale to be an object when provided.",
    };
  }

  const parsed = toTimeScaleInput(instant);
  if (!parsed.ok) {
    return parsed;
  }

  const tsOpts = mergeTimeScaleOptions(timeScaleOptions);
  const ttRes = convertTimeScale(parsed.input, "TT", tsOpts);
  if (!ttRes.ok) {
    const code =
      ttRes.code === "invalid_iso_format" ||
      ttRes.code === "missing_utc_designator" ||
      ttRes.code === "invalid_input" ||
      ttRes.code === "invalid_julian_date" ||
      ttRes.code === "invalid_time_scale"
        ? "invalid_instant"
        : "time_scale_error";
    return {
      ok: false,
      code,
      message: `Failed to resolve instant to TT (${ttRes.code}): ${ttRes.message}`,
    };
  }

  const warningLists: (readonly TimeScaleWarning[])[] = [
    ttRes.metadata.warnings,
  ];

  let jdUt1: number | null = null;
  let deltaTSeconds: number | null = ttRes.offsetsSeconds.ttMinusUt1Seconds;

  if (needUt1) {
    const ut1Res = convertTimeScale(
      { scale: "TT", twoPart: ttRes.twoPart },
      "UT1",
      tsOpts,
    );
    if (!ut1Res.ok) {
      return {
        ok: false,
        code: "time_scale_error",
        message: `Failed to resolve instant to UT1 (${ut1Res.code}): ${ut1Res.message}`,
      };
    }
    jdUt1 = ut1Res.jd;
    deltaTSeconds = ut1Res.offsetsSeconds.ttMinusUt1Seconds;
    warningLists.push(ut1Res.metadata.warnings);
  }

  let instantUtc: string | null = null;
  const utcRes = convertTimeScale(
    { scale: "TT", twoPart: ttRes.twoPart },
    "UTC",
    tsOpts,
  );
  if (utcRes.ok && utcRes.iso !== null) {
    instantUtc = utcRes.iso;
    warningLists.push(utcRes.metadata.warnings);
  }

  return {
    ok: true,
    value: {
      jdTt: ttRes.jd,
      twoPartTt: ttRes.twoPart,
      jdUt1,
      deltaTSeconds,
      instantUtc,
      timeScaleWarnings: dedupeTimeScaleWarnings(warningLists),
    },
  };
}

/**
 * Convert a Terrestrial Time Julian Date `jdTt` to an ISO-8601 UTC string
 * with millisecond precision (3 fractional digits) and also compute UT1.
 */
export function jdTtToUtcAndUt1(
  jdTt: number,
  timeScaleOptions?: ConvertTimeScaleOptions,
):
  | {
      readonly ok: true;
      readonly instantUtc: string;
      readonly jdUt1: number;
      readonly timeScaleWarnings: readonly TimeScaleWarning[];
    }
  | LunarErrorResult {
  if (!Number.isFinite(jdTt)) {
    return {
      ok: false,
      code: "convergence_failed",
      message: "Converged Julian Date is non-finite.",
    };
  }

  const tsOpts = mergeTimeScaleOptions(timeScaleOptions);
  const utcRes = convertTimeScale({ scale: "TT", jd: jdTt }, "UTC", tsOpts);
  if (!utcRes.ok) {
    return {
      ok: false,
      code: "time_scale_error",
      message: `Failed to convert converged TT epoch to UTC (${utcRes.code}): ${utcRes.message}`,
    };
  }

  const formatted = formatIsoUtc(utcRes.dateTime, {
    fractionalDigits: 3,
    leapSecondProvider: tsOpts.leapSecondProvider,
  });
  if (!formatted.ok) {
    return {
      ok: false,
      code: "time_scale_error",
      message: `Failed to format UTC timestamp (${formatted.code}): ${formatted.message}`,
    };
  }

  const ut1Res = convertTimeScale({ scale: "TT", jd: jdTt }, "UT1", tsOpts);
  if (!ut1Res.ok) {
    return {
      ok: false,
      code: "time_scale_error",
      message: `Failed to convert converged TT epoch to UT1 (${ut1Res.code}): ${ut1Res.message}`,
    };
  }

  return {
    ok: true,
    instantUtc: formatted.iso,
    jdUt1: ut1Res.jd,
    timeScaleWarnings: dedupeTimeScaleWarnings([
      utcRes.metadata.warnings,
      ut1Res.metadata.warnings,
    ]),
  };
}

export interface ResolvedInterval {
  readonly startJdTt: number;
  readonly endJdTt: number;
  readonly startDeltaTSeconds: number;
  readonly endDeltaTSeconds: number;
  readonly startUtc: string;
  readonly endUtc: string;
  readonly timeScaleWarnings: readonly TimeScaleWarning[];
}

export type ResolveIntervalResult =
  | { readonly ok: true; readonly value: ResolvedInterval }
  | LunarErrorResult;

function isUtcIntervalInput(value: unknown): value is UtcIntervalInput {
  return (
    isPlainObject(value) &&
    "startUtc" in value &&
    "endUtc" in value
  );
}

function isUtcDateShorthand(
  value: unknown,
): value is { readonly utcDate: string } {
  return isPlainObject(value) && typeof value.utcDate === "string";
}

function isCivilDateShorthand(value: unknown): value is CivilDate {
  return (
    isPlainObject(value) &&
    typeof value.year === "number" &&
    typeof value.month === "number" &&
    typeof value.day === "number"
  );
}

function parseUtcDateString(
  utcDate: string,
): { readonly ok: true; readonly date: CivilDate } | LunarErrorResult {
  const match = /^([+-]?\d{4,6})-(\d{2})-(\d{2})$/.exec(utcDate.trim());
  if (match === null) {
    return {
      ok: false,
      code: "invalid_interval",
      message: `Invalid utcDate "${utcDate}". Expected YYYY-MM-DD format.`,
    };
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  return { ok: true, date: { year, month, day } };
}

/**
 * Resolve a `MoonEventsInterval` or `UtcIntervalInput` into continuous TT start/end bounds,
 * start/end Delta-T values, and canonical ISO-8601 UTC boundaries.
 */
export function resolveUtcInterval(
  interval: MoonEventsInterval,
  timeScaleOptions?: ConvertTimeScaleOptions,
): ResolveIntervalResult {
  let startInstant: LunarInstant;
  let endInstant: LunarInstant;

  if (isUtcIntervalInput(interval)) {
    startInstant = interval.startUtc;
    endInstant = interval.endUtc;
  } else if (isUtcDateShorthand(interval)) {
    const parsedDate = parseUtcDateString(interval.utcDate);
    if (!parsedDate.ok) {
      return parsedDate;
    }
    const startJdRes = toJulianDate(parsedDate.date, "gregorian");
    if (!startJdRes.ok) {
      return {
        ok: false,
        code: "invalid_interval",
        message: `Invalid utcDate "${interval.utcDate}": ${startJdRes.message}`,
      };
    }
    const nextDayTwoPart = addSecondsToTwoPartJd(
      startJdRes.twoPart,
      SECONDS_PER_DAY,
    );
    const tsOpts = mergeTimeScaleOptions(timeScaleOptions);
    const startUtcConv = convertTimeScale(
      { scale: "UTC", dateTime: parsedDate.date },
      "UTC",
      tsOpts,
    );
    const endUtcConv = convertTimeScale(
      { scale: "UTC", twoPart: nextDayTwoPart },
      "UTC",
      tsOpts,
    );
    if (!startUtcConv.ok || !endUtcConv.ok || startUtcConv.iso === null || endUtcConv.iso === null) {
      return {
        ok: false,
        code: "invalid_interval",
        message: `Failed to resolve UTC civil date "${interval.utcDate}".`,
      };
    }
    startInstant = startUtcConv.iso;
    endInstant = endUtcConv.iso;
  } else if (isCivilDateShorthand(interval)) {
    const startJdRes = toJulianDate(interval, "gregorian");
    if (!startJdRes.ok) {
      return {
        ok: false,
        code: "invalid_interval",
        message: `Invalid UTC civil date: ${startJdRes.message}`,
      };
    }
    const nextDayTwoPart = addSecondsToTwoPartJd(
      startJdRes.twoPart,
      SECONDS_PER_DAY,
    );
    const tsOpts = mergeTimeScaleOptions(timeScaleOptions);
    const startUtcConv = convertTimeScale(
      { scale: "UTC", dateTime: interval },
      "UTC",
      tsOpts,
    );
    const endUtcConv = convertTimeScale(
      { scale: "UTC", twoPart: nextDayTwoPart },
      "UTC",
      tsOpts,
    );
    if (!startUtcConv.ok || !endUtcConv.ok || startUtcConv.iso === null || endUtcConv.iso === null) {
      return {
        ok: false,
        code: "invalid_interval",
        message: "Failed to resolve UTC civil date interval.",
      };
    }
    startInstant = startUtcConv.iso;
    endInstant = endUtcConv.iso;
  } else {
    return {
      ok: false,
      code: "invalid_interval",
      message:
        "Expected interval to be { startUtc, endUtc }, { utcDate }, or { year, month, day }.",
    };
  }

  const startRes = resolveInstant(startInstant, timeScaleOptions, true);
  if (!startRes.ok) {
    return {
      ok: false,
      code: startRes.code === "invalid_instant" ? "invalid_interval" : startRes.code,
      message: `Invalid interval start: ${startRes.message}`,
    };
  }

  const endRes = resolveInstant(endInstant, timeScaleOptions, true);
  if (!endRes.ok) {
    return {
      ok: false,
      code: endRes.code === "invalid_instant" ? "invalid_interval" : endRes.code,
      message: `Invalid interval end: ${endRes.message}`,
    };
  }

  const durationDays = endRes.value.jdTt - startRes.value.jdTt;
  if (!(durationDays > 0)) {
    return {
      ok: false,
      code: "invalid_interval",
      message: "Interval endUtc must be strictly after startUtc.",
    };
  }
  if (durationDays > MAX_SCAN_INTERVAL_DAYS) {
    return {
      ok: false,
      code: "interval_too_large",
      message: `Interval spans ${durationDays.toFixed(2)} days, exceeding the maximum allowed scan duration of ${MAX_SCAN_INTERVAL_DAYS} days.`,
    };
  }

  if (
    startRes.value.instantUtc === null ||
    endRes.value.instantUtc === null ||
    startRes.value.deltaTSeconds === null ||
    endRes.value.deltaTSeconds === null
  ) {
    return {
      ok: false,
      code: "time_scale_error",
      message: "Unable to resolve interval UTC and UT1 boundaries.",
    };
  }

  return {
    ok: true,
    value: {
      startJdTt: startRes.value.jdTt,
      endJdTt: endRes.value.jdTt,
      startDeltaTSeconds: startRes.value.deltaTSeconds,
      endDeltaTSeconds: endRes.value.deltaTSeconds,
      startUtc: startRes.value.instantUtc,
      endUtc: endRes.value.instantUtc,
      timeScaleWarnings: dedupeTimeScaleWarnings([
        startRes.value.timeScaleWarnings,
        endRes.value.timeScaleWarnings,
      ]),
    },
  };
}

/**
 * Compute approximate Julian year from `jdTt` for coverage classification.
 */
export function jdTtToJulianYear(jdTt: number): number {
  return 2000 + ((jdTt - J2000_JD) / DAYS_PER_JULIAN_CENTURY) * 100;
}

/**
 * Construct structured `LunarMetadata` for built-in ELP-2000/82 or a custom state provider.
 */
export function buildLunarMetadata(params: {
  readonly jdTt: number;
  readonly hasObserver: boolean;
  readonly customModel?: string;
  readonly timeScaleWarnings: readonly TimeScaleWarning[];
}): LunarMetadata {
  const warnings: LunarWarning[] = [];
  for (const w of params.timeScaleWarnings) {
    warnings.push({
      code: "time_scale_warning",
      message: w.message,
      timeScaleWarning: w,
    });
  }

  const parallaxModel = params.hasObserver
    ? "wgs84-ellipsoid"
    : "geocentric-only";

  if (params.customModel !== undefined) {
    warnings.push({
      code: "custom_state_provider_unverified_accuracy",
      message:
        "Geocentric lunar states were supplied by a custom lunarStateProvider; built-in ELP-2000/82 accuracy bounds do not apply.",
    });
    return {
      model: params.customModel,
      parallaxModel,
      radiusModelKm: MOON_MEAN_RADIUS_KM,
      coverage: "custom",
      accuracy: {
        longitudeArcsec: null,
        latitudeArcsec: null,
        distanceKm: null,
        topocentricAltitudeDeg: null,
      },
      warnings,
    };
  }

  const year = jdTtToJulianYear(params.jdTt);
  let coverage: LunarCoverage = "nominal";
  let lonArcsec = 10;
  let latArcsec = 4;
  let distKm = 20;
  let topoAltDeg: number | null = params.hasObserver ? 0.01 : null;

  if (year < EXTENDED_YEAR_RANGE[0] || year > EXTENDED_YEAR_RANGE[1]) {
    coverage = "out_of_nominal_range";
    lonArcsec = 60;
    latArcsec = 20;
    distKm = 80;
    topoAltDeg = params.hasObserver ? 0.05 : null;
    warnings.push({
      code: "outside_nominal_epoch_range",
      message: `Epoch year ${year.toFixed(1)} is outside the extended ELP-2000/82 truncated range (${EXTENDED_YEAR_RANGE[0]} to ${EXTENDED_YEAR_RANGE[1]}); secular tidal acceleration and planetary perturbations degrade accuracy.`,
    });
  } else if (year < NOMINAL_YEAR_RANGE[0] || year > NOMINAL_YEAR_RANGE[1]) {
    coverage = "extended";
    lonArcsec = 25;
    latArcsec = 10;
    distKm = 40;
    topoAltDeg = params.hasObserver ? 0.02 : null;
    warnings.push({
      code: "extended_epoch_accuracy_degraded",
      message: `Epoch year ${year.toFixed(1)} is outside the nominal ELP-2000/82 truncated range (${NOMINAL_YEAR_RANGE[0]} to ${NOMINAL_YEAR_RANGE[1]}).`,
    });
  }

  return {
    model: "ELP-2000/82-truncated-60x60+IAU1980-nutation",
    parallaxModel,
    radiusModelKm: MOON_MEAN_RADIUS_KM,
    coverage,
    accuracy: {
      longitudeArcsec: lonArcsec,
      latitudeArcsec: latArcsec,
      distanceKm: distKm,
      topocentricAltitudeDeg: topoAltDeg,
    },
    warnings,
  };
}
