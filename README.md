# @selimcan/lunar-ephemeris

Pure TypeScript lunar ephemeris using the truncated ELP-2000/82 series (60 longitude/distance terms, 60 latitude terms, planetary/Earth-flattening additive perturbations), 63-term IAU 1980 nutation, compact VSOP87D Earth/Sun coordinates, and exact WGS-84 ellipsoid topocentric parallax.

## Problem Solved

Low-accuracy lunar libraries often skip topocentric parallax (introducing up to 1.02 degrees of altitude error near the horizon), rely on a fixed mean synodic month of 29.53 days for lunar phases (drifting by up to 14 hours), conflate the physical Sun-Moon-Earth phase angle with the 0 to 360 degree ecliptic longitude cycle, or miss polar circumpolar days, grazing horizon crossings, and 0-rise or 2-rise civil days across 23-hour and 25-hour DST transitions.

`@selimcan/lunar-ephemeris` computes geocentric and topocentric lunar coordinates, illumination geometry, bracketed Brent phase root-finding, moonrise/moonset/meridian transits over arbitrary half-open UTC intervals, and moonless observing windows without network calls, hidden system clocks, or local machine timezone dependencies.

## Install

```bash
npm install @selimcan/lunar-ephemeris
```

## Quick Start

Copyable offline example (Node.js 20+, browsers, Cloudflare Workers, Deno, Bun):

```ts
import {
  moonEvents,
  moonIllumination,
  moonlessWindows,
  moonPosition,
  nextPhase,
  previousPhase,
} from "@selimcan/lunar-ephemeris";

const observer = {
  latitudeDeg: 38.4237,
  longitudeDeg: 27.1428,
  elevationMeters: 0,
};

const pos = moonPosition("2025-06-21T09:00:00Z", observer);
const ill = moonIllumination("2025-06-21T09:00:00Z");
const nextNew = nextPhase("2025-06-21T09:00:00Z", "new_moon");
const prevLastQ = previousPhase("2025-06-21T09:00:00Z", "last_quarter");

if (pos.ok && ill.ok && nextNew.ok && prevLastQ.ok) {
  console.log({
    apparentAltitudeDeg: Number(pos.topocentric.apparentAltitudeDeg.toFixed(3)),
    azimuthDeg: Number((pos.topocentric.azimuthDeg ?? 0).toFixed(3)),
    topocentricDistanceKm: Math.round(pos.topocentric.topocentricDistanceKm),
    topocentricSemidiameterDeg: Number(
      pos.topocentric.topocentricSemidiameterDeg.toFixed(4),
    ),
    illuminatedFraction: Number(ill.illuminatedFraction.toFixed(4)),
    physicalPhaseAngleDeg: Number(ill.physicalPhaseAngleDeg.toFixed(2)),
    phaseCycleAngleDeg: Number(ill.phaseCycleAngleDeg.toFixed(2)),
    phaseName: ill.phaseName,
    nextNewMoonUtc: nextNew.instantUtc,
    prevLastQuarterUtc: prevLastQ.instantUtc,
  });
}
```

Verified output:

```js
{
  apparentAltitudeDeg: 47.069,
  azimuthDeg: 249.791,
  topocentricDistanceKm: 360616,
  topocentricSemidiameterDeg: 0.276,
  illuminatedFraction: 0.2213,
  physicalPhaseAngleDeg: 123.87,
  phaseCycleAngleDeg: 304.05,
  phaseName: "waning_crescent",
  nextNewMoonUtc: "2025-06-25T10:31:36.339Z",
  prevLastQuarterUtc: "2025-06-18T19:19:05.902Z"
}
```

## Usage

### 1. Moonrise, Moonset, and Meridian Transits (`moonEvents`)

Pass an explicit half-open UTC interval `[startUtc, endUtc)` (for any local timezone or 23-hour / 25-hour DST civil day) or a UTC civil date shorthand (`{ utcDate: "YYYY-MM-DD" }` or `{ year, month, day }`):

```ts
import { moonEvents } from "@selimcan/lunar-ephemeris";

const izmir = { latitudeDeg: 38.4237, longitudeDeg: 27.1428, elevationMeters: 0 };

// Local civil date 2025-06-21 in UTC+03:00 is [2025-06-20T21:00:00Z, 2025-06-21T21:00:00Z).
const day = moonEvents(
  { startUtc: "2025-06-20T21:00:00Z", endUtc: "2025-06-21T21:00:00Z" },
  izmir,
);

if (day.ok) {
  console.log({
    status: day.status,
    rises: day.rises.map((e) => e.instantUtc),
    upperTransits: day.upperTransits.map((e) => e.instantUtc),
    sets: day.sets.map((e) => e.instantUtc),
  });
}
// {
//   status: "ok",
//   rises: ["2025-06-20T23:11:18.127Z"],
//   upperTransits: ["2025-06-21T06:09:38.162Z"],
//   sets: ["2025-06-21T13:21:00.323Z"]
// }
```

### 2. High-Latitude and Multi-Event Edge Cases

Because the lunar day averages 24 hours 50 minutes and lunar declination changes rapidly during major standstills, civil days regularly contain 0 or 2 moonrises, or no horizon crossings at all:

```ts
import { moonEvents } from "@selimcan/lunar-ephemeris";

const tromso = { latitudeDeg: 69.6492, longitudeDeg: 18.9553 };

// Continuously below horizon in Tromso on 2025-12-21 (+01:00):
const winter = moonEvents(
  { startUtc: "2025-12-20T23:00:00Z", endUtc: "2025-12-21T23:00:00Z" },
  tromso,
);
// winter.ok === true, winter.status === "always_below", winter.rises.length === 0

// Circumpolar Moon continuously above horizon in Tromso on 2025-06-22 (UTC):
const summer = moonEvents({ utcDate: "2025-06-22" }, tromso);
// summer.ok === true, summer.status === "always_above", summer.minHorizonResidualDeg === 3.05 deg

// Two moonrises inside a single 24-hour UTC day in Tromso on 2025-06-16:
const twoRises = moonEvents({ utcDate: "2025-06-16" }, tromso);
// twoRises.rises -> ["2025-06-16T00:30:35.415Z", "2025-06-16T23:45:21.150Z"]
```

### 3. Moonless Observing Windows (`moonlessWindows`)

Intersect arbitrary half-open UTC dark intervals (for example astronomical twilight dark intervals) with intervals where the Moon stays at or below `maxAltitudeDeg` (default `0` degrees apparent upper limb) and optional `maxIlluminatedFraction`, filtering by `minDurationSeconds`:

```ts
import { moonlessWindows } from "@selimcan/lunar-ephemeris";

const observer = { latitudeDeg: 38.4237, longitudeDeg: 27.1428, elevationMeters: 0 };
const darkNights = [
  { startUtc: "2025-06-20T19:30:00Z", endUtc: "2025-06-21T01:30:00Z" },
];

const result = moonlessWindows(darkNights, observer, {
  maxAltitudeDeg: 0,
  minDurationSeconds: 1800,
});

if (result.ok) {
  console.log({
    windowCount: result.windows.length,
    startUtc: result.windows[0]?.startUtc,
    endUtc: result.windows[0]?.endUtc,
    durationSeconds: Math.round(result.windows[0]?.durationSeconds ?? 0),
  });
}
// {
//   windowCount: 1,
//   startUtc: "2025-06-20T19:30:00Z",
//   endUtc: "2025-06-20T23:11:18.127Z",
//   durationSeconds: 13278
// }
```

### 4. Phase Boundary Control and Custom Cycle Angles

`nextPhase` and `previousPhase` accept `"new_moon"`, `"first_quarter"`, `"full_moon"`, `"last_quarter"`, or `{ targetCycleAngleDeg }` in degrees. By default (`inclusive: false`), phases within `boundaryToleranceSeconds` (default `1` second) of `instant` are strictly skipped so chaining `nextPhase(prev.instantUtc, "full_moon")` always advances cleanly to the next lunation. Pass `{ inclusive: true }` to keep a boundary match.

```ts
import { nextPhase } from "@selimcan/lunar-ephemeris";

const first = nextPhase("2026-01-01T00:00:00Z", "full_moon");
if (first.ok) {
  // Advances to the February 2026 Full Moon:
  const second = nextPhase(first.instantUtc, "full_moon");
  // Returns the January 2026 Full Moon itself:
  const same = nextPhase(first.instantUtc, "full_moon", { inclusive: true });
  // Arbitrary cycle angle (e.g. 45 degrees waxing crescent):
  const octant = nextPhase(first.instantUtc, { targetCycleAngleDeg: 45 });
}
```

### 5. Pluggable High-Precision State Provider (`lunarStateProvider`)

All functions accept `options.lunarStateProvider: (jdTt: number) => GeocentricLunarState` for callers bridging external SPK or DE440/DE441 numerical kernels while retaining this library's WGS-84 topocentric parallax, illumination, root-finding, and window algebra.

## API, Units, and Conventions

- All angles are in degrees (`*Deg`):
  - `latitudeDeg`: geodetic WGS-84 latitude in `[-90, 90]` (North positive).
  - `longitudeDeg`: geodetic longitude in `[-180, 180]` (East positive).
  - `elevationMeters`: ellipsoidal height in meters (`[-12000, 100000]`, default `0`).
  - `raDeg`, `eclipticLonDeg`, `azimuthDeg`, `phaseCycleAngleDeg`, `brightLimbPositionAngleDeg`: normalized to `[0, 360)`. `azimuthDeg` is measured clockwise from true North (`0` North, `90` East, `180` South, `270` West) and is `null` at zenith or nadir (`|altitudeDeg| >= 90 - 1e-11`).
  - `decDeg`, `eclipticLatDeg`, `geometricAltitudeDeg`, `apparentAltitudeDeg`: in `[-90, 90]`.
  - `hourAngleDeg`: signed local hour angle `normalizeSignedDegrees(LAST - topocentricRaDeg)` in `[-180, 180)`.
  - `physicalPhaseAngleDeg`: true Sun-Moon-Earth angle in `[0, 180]` (`0` at full illumination, `180` at new illumination), computed from `atan2(r_sun * sin(psi), r_moon - r_sun * cos(psi))`.
  - `phaseCycleAngleDeg`: apparent ecliptic longitude difference `normalizeDegrees(lonMoon - lonSun)` in `[0, 360)` (`0` New Moon, `90` First Quarter, `180` Full Moon, `270` Last Quarter).
- Distances use explicit unit suffixes: `distanceKm`, `topocentricDistanceKm`, `distanceEarthRadii`, `sunDistanceAu`.
- Intervals are strictly half-open `[startUtc, endUtc)`.
- Dynamic apparent lunar semidiameter uses IAU mean radius `1737.4 km`:
  - Geocentric: `asin(1737.4 / distanceKm)`
  - Topocentric: `asin(1737.4 / topocentricDistanceKm)`
- `moonEvents` defaults to topocentric upper limb with standard 34 arcminute horizon refraction (`geometricAltitudeDeg + 34' + topocentricSemidiameterDeg = 0`), configurable via `limb` (`"upper" | "center" | "lower"`), `refractionAtHorizonArcmin`, `horizonAltitudeDeg`, `includeHorizonDip`, and `refraction`.
- `moonPosition` accepts optional `options.timeScale` (forwarded to `@selimcan/astronomy-calendar`), including `dut1Seconds` (`UT1 - UTC`) when sub-0.002 degree topocentric accuracy is required.

## Error Codes and Recovery

Public functions never throw for invalid inputs or non-occurring astronomical events. They return discriminated unions `{ ok: true, ... } | { ok: false, code, message }`:

| `code` | Cause | Recovery |
| --- | --- | --- |
| `invalid_instant` | Unparseable ISO string, missing UTC designator, invalid `Date`, or malformed `TimeScaleInput`. | Supply an ISO-8601 string with `Z` or `+/-HH:MM`, a valid `Date`, or a valid `TimeScaleInput`. |
| `invalid_observer` | `latitudeDeg` outside `[-90, 90]`, `longitudeDeg` outside `[-180, 180]`, or `elevationMeters` outside `[-12000, 100000]`. | Validate geographic coordinates before calling. |
| `invalid_options` | Invalid refraction model, atmospheric bounds, limb selector, `scanStepMinutes`, `boundaryToleranceSeconds`, or `minDurationSeconds`. | Check documented option bounds. |
| `invalid_phase_target` | Unknown phase name or non-finite `targetCycleAngleDeg`. | Use `"new_moon"`, `"first_quarter"`, `"full_moon"`, `"last_quarter"`, or `{ targetCycleAngleDeg }`. |
| `invalid_interval` | `endUtc <= startUtc`, invalid civil date, or non-array `candidateIntervals`. | Ensure every interval has `startUtc < endUtc`. |
| `interval_too_large` | Single or combined scan span exceeds `400` days (`MAX_SCAN_INTERVAL_DAYS`). | Split multi-year queries into yearly or monthly batches. |
| `invalid_state_provider_result` | Custom `lunarStateProvider` threw or returned non-finite / physically impossible coordinates. | Validate custom kernel outputs before returning them. |
| `time_scale_error` | Time-scale conversion failed (for example `allowPre1972Ut1Approximation: false` before 1972 or `strictCoverage: true` outside leap-second coverage). | Pass `allowPre1972Ut1Approximation: true` or explicit `dut1Seconds` / `deltaTProvider`. |
| `convergence_failed` | Root-finder could not bracket a root (for example a stalled custom provider). | Verify custom provider continuity and motion. |

Non-occurring moonrises or moonsets are normal outcomes (`ok: true`) distinguished by `moonEvents().status`: `"ok"`, `"always_above"`, `"always_below"`, or `"no_crossing"` (exact tangent graze).

## Verification and Accuracy Envelope

Verified in automated tests against primary public astronomical references (zero skipped tests):

| Quantity | Reference Source | Sample Size | Median Error | Max Error | Notes |
| --- | --- | --- | --- | --- | --- |
| Geocentric ecliptic longitude | NASA/JPL Horizons DE441 (2025) | 2 | 0.45 arcsec | 0.68 arcsec | Nominal model envelope: ~10 arcsec (1800 to 2200 CE) |
| Geocentric ecliptic latitude | NASA/JPL Horizons DE441 (2025) | 2 | 0.46 arcsec | 0.65 arcsec | Nominal model envelope: ~4 arcsec (1800 to 2200 CE) |
| Geocentric distance | NASA/JPL Horizons DE441 (2025) | 2 | 25.6 km | 42.5 km | Nominal model envelope: ~20 to 45 km |
| Topocentric azimuth / altitude (default Delta-T) | NASA/JPL Horizons DE441 Izmir (2025-06-21) | 2 | 0.019 deg | 0.022 deg | Dominated by ~4 s polynomial Delta-T drift in 2025 |
| Topocentric azimuth / altitude (with IERS `dut1Seconds`) | NASA/JPL Horizons DE441 Izmir (2025-06-21) | 2 | 0.0002 deg | 0.0003 deg | Sub-arcsecond parallax agreement |
| All 2026 primary Moon phases | USNO API v4.0.1 (2026) | 50 | 17.2 s | 44.7 s | USNO tables round to nearest minute (+/-30 s quantization) |
| Selected 2024 to 2025 Moon phases | USNO API v4.0.1 (2024 to 2025) | 12 | 13.0 s | 35.8 s | Includes 2024-04-08 total solar eclipse New Moon |
| Moonrise, upper transit, moonset | USNO `rstt` API v4.0.1 (6 sites) | 15 events | 18.1 s | 33.0 s | Izmir, Equator, New York DST, Tromso summer and winter |

## Runtime Support

- Pure ESM (`"type": "module"`, `"sideEffects": false`), zero Node built-ins (`fs`, `path`, `crypto`) and zero DOM or network dependencies.
- Tested on Node.js >= 20.0.0; compatible with modern browsers, Cloudflare Workers, Deno, and Bun.

## Updating Ephemeris Data and Time Scales

- Leap-second tables and `DUT1` (`UT1 - UTC`) updates flow through `@selimcan/astronomy-calendar` via `options.timeScale` (`leapSecondProvider`, `dut1Seconds`, `deltaTProvider`) without modifying this package.
- For sub-arcsecond DE440/DE441 or SPK accuracy beyond ELP-2000/82, pass a custom `options.lunarStateProvider` callback.

## License and Changelog

- License: MIT ([LICENSE](./LICENSE)). See [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md) for public-domain astronomical series attributions.
- Release history: [CHANGELOG.md](./CHANGELOG.md).

## Related Packages

Part of the clean-room astronomy and timekeeping TypeScript library suite by Selimcan Yazilim:

| Package | Scope |
| --- | --- |
| [`@selimcan/historical-timezone`](https://github.com/selimcancom/historical-timezone) | Deterministic IANA historical timezone wall-clock resolver, TZif parser, offset/transition engine, and civil-day interval calculator. |
| [`@selimcan/astronomy-calendar`](https://github.com/selimcancom/astronomy-calendar) | Astronomical calendar conversions, two-part Julian Dates, explicit historical cutover policies, and UTC/TAI/TT/UT1/TDB time scale transforms. |
| [`@selimcan/sky-geometry`](https://github.com/selimcancom/sky-geometry) | Pure TypeScript astronomical coordinate transforms, atmospheric refraction models, and sky map projections. |
| [`@selimcan/spk-reader`](https://github.com/selimcancom/spk-reader) | Zero-dependency random-access reader for NAIF DAF/SPK Type 2 and Type 3 Chebyshev ephemeris kernels. |
| [`@selimcan/celestial-mechanics`](https://github.com/selimcancom/celestial-mechanics) | Ephemeris evaluation, IAU 2006/2000B reference frame reduction, astrometric/apparent observation, and passage search. |
| [`@selimcan/solar-ephemeris`](https://github.com/selimcancom/solar-ephemeris) | Offline solar position, sunrise/sunset, twilight, solar noon/nadir, and golden/blue hour light windows. |
| [`@selimcan/eclipse-geometry`](https://github.com/selimcancom/eclipse-geometry) | Offline solar and lunar eclipse search, local Besselian contact calculations, visibility intervals, central path generation, and antimeridian-safe GeoJSON export. |

## Security and Contributing

- Security policy and vulnerability reporting: [SECURITY.md](https://github.com/selimcancom/lunar-ephemeris/blob/main/SECURITY.md)
- Contribution guidelines: [CONTRIBUTING.md](https://github.com/selimcancom/lunar-ephemeris/blob/main/CONTRIBUTING.md)
- Code of conduct: [CODE_OF_CONDUCT.md](https://github.com/selimcancom/lunar-ephemeris/blob/main/CODE_OF_CONDUCT.md)
