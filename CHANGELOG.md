# Changelog

All notable changes to `@selimcan/lunar-ephemeris` are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] - 2026-12-17

### Added
- Clean-room truncated ELP-2000/82 geocentric lunar ephemeris (60 longitude/distance periodic terms, 60 latitude periodic terms, and Venus, Jupiter, and Earth-flattening additive perturbations).
- 63-term IAU 1980 nutation series paired with IAU 2006 mean/true obliquity and equation of the equinoxes for Greenwich and Local Apparent Sidereal Time.
- Compact truncated VSOP87D Earth/Sun series for sub-arcsecond geocentric solar longitude and distance.
- Exact 3D Cartesian WGS-84 ellipsoid topocentric parallax and dynamic apparent lunar semidiameter `asin(1737.4 / topocentricDistanceKm)`.
- `moonPosition(instant, observer?, options?)` with geocentric coordinates, optional WGS-84 topocentric coordinates, refraction support, and pluggable `lunarStateProvider`.
- `moonIllumination(instant, options?)` explicitly separating `physicalPhaseAngleDeg` (`[0, 180]`) from `phaseCycleAngleDeg` (`[0, 360)`), plus elongation, illuminated fraction, waxing state, eight-part phase classification, and bright-limb position angle.
- `nextPhase(instant, phase, options?)` and `previousPhase(instant, phase, options?)` using bracketed Brent root-finding with explicit `inclusive` and `boundaryToleranceSeconds` boundary semantics and arbitrary `{ targetCycleAngleDeg }` targets.
- `moonEvents(interval, observer, options?)` finding all moonrises, moonsets, upper meridian transits, and lower meridian transits in half-open UTC intervals (supporting 0, 1, or 2+ events per civil day, 23h/25h DST days, grazing extremum refinement, and distinct `ok`, `always_above`, `always_below`, and `no_crossing` statuses).
- `moonlessWindows(candidateIntervals, observer, options?)` intersecting arbitrary half-open UTC dark intervals with lunar altitude and optional illumination constraints and `minDurationSeconds` filtering.
