# Third-Party Notices and Scientific Data Attributions

`@selimcan/lunar-ephemeris` is a clean-room TypeScript implementation under the MIT License (`LICENSE`) built directly from published astronomical theories and physical standards:

1. **ELP-2000/82 Lunar Ephemeris Series**
   - Authors: M. Chapront-Touze and J. Chapront (Bureau des Longitudes / IMCCE, Paris, 1983, 1988), *Astronomy & Astrophysics* 124, 50-62 and 190, 342-352; truncated 60-term longitude/distance and 60-term latitude formulation tabulated in J. Meeus, *Astronomical Algorithms* (2nd ed., 1998), Chapter 47.
   - License / Status: Published scientific mathematical ephemeris series openly usable for astronomical computation with attribution.

2. **VSOP87D Earth Heliocentric Planetary Series (Compact Truncated Subset)**
   - Authors: P. Bretagnon and G. Francou (Bureau des Longitudes / IMCCE, Paris, 1988), *Astronomy & Astrophysics* 202, 309-315.
   - Primary archive: Institut de Mecanique Celeste et de Calcul des Ephemerides (IMCCE / Observatoire de Paris), `ftp://ftp.imcce.fr/pub/ephem/planets/vsop87/` (`VSOP87D.ear`).
   - License / Status: Published scientific mathematical ephemeris series openly distributed by IMCCE for scientific and software computation with author attribution.

3. **IAU 1980 Nutation Series**
   - Source: P. K. Seidelmann (1982), *1980 IAU Theory of Nutation*, *Celestial Mechanics* 27, 79-106; 63-term truncated series tabulated in J. Meeus, *Astronomical Algorithms* (2nd ed., 1998), Table 22.A.
   - License / Status: Published International Astronomical Union standard coefficients.

4. **WGS-84 Reference Ellipsoid and IAU Physical Constants**
   - Source: NGA / WGS-84 (`a = 6378.137 km`, `f = 1 / 298.257223563`); IAU 2012 exact astronomical unit (`149,597,870.7 km`); IAU 2015 / JPL DE441 mean lunar radius (`1737.4 km`).
   - License / Status: Public-domain international geodetic and astronomical standards.

5. **Verification Datasets (Test Suite Only, Not Shipped in `dist`)**
   - U.S. Naval Observatory (USNO) Astronomical Applications Department API v4.0.1 (U.S. Government public-domain data).
   - NASA/JPL Solar System Dynamics Horizons Ephemeris System (DE441) (U.S. Government / NASA JPL public-domain data).
