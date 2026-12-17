import { describe, expect, it } from "vitest";
import {
  moonEvents,
  moonIllumination,
  moonlessWindows,
  moonPosition,
  nextPhase,
  previousPhase,
} from "../src/index.js";

describe("README code examples produce exact documented outputs", () => {
  it("matches the Quick Start output verbatim", () => {
    const observer = {
      latitudeDeg: 38.4237,
      longitudeDeg: 27.1428,
      elevationMeters: 0,
    };

    const pos = moonPosition("2025-06-21T09:00:00Z", observer);
    const ill = moonIllumination("2025-06-21T09:00:00Z");
    const nextNew = nextPhase("2025-06-21T09:00:00Z", "new_moon");
    const prevLastQ = previousPhase("2025-06-21T09:00:00Z", "last_quarter");

    expect(pos.ok && ill.ok && nextNew.ok && prevLastQ.ok).toBe(true);
    if (!pos.ok || !ill.ok || !nextNew.ok || !prevLastQ.ok) return;

    const output = {
      apparentAltitudeDeg: Number(
        pos.topocentric.apparentAltitudeDeg.toFixed(3),
      ),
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
    };

    expect(output).toEqual({
      apparentAltitudeDeg: 47.069,
      azimuthDeg: 249.791,
      topocentricDistanceKm: 360616,
      topocentricSemidiameterDeg: 0.276,
      illuminatedFraction: 0.2213,
      physicalPhaseAngleDeg: 123.87,
      phaseCycleAngleDeg: 304.05,
      phaseName: "waning_crescent",
      nextNewMoonUtc: "2025-06-25T10:31:36.339Z",
      prevLastQuarterUtc: "2025-06-18T19:19:05.902Z",
    });
  });

  it("matches the moonEvents, polar edge cases, moonlessWindows, and phase chaining README examples", () => {
    const izmir = {
      latitudeDeg: 38.4237,
      longitudeDeg: 27.1428,
      elevationMeters: 0,
    };

    const day = moonEvents(
      { startUtc: "2025-06-20T21:00:00Z", endUtc: "2025-06-21T21:00:00Z" },
      izmir,
    );
    expect(day.ok).toBe(true);
    if (!day.ok) return;
    expect({
      status: day.status,
      rises: day.rises.map((e) => e.instantUtc),
      upperTransits: day.upperTransits.map((e) => e.instantUtc),
      sets: day.sets.map((e) => e.instantUtc),
    }).toEqual({
      status: "ok",
      rises: ["2025-06-20T23:11:18.127Z"],
      upperTransits: ["2025-06-21T06:09:38.162Z"],
      sets: ["2025-06-21T13:21:00.323Z"],
    });

    const tromso = { latitudeDeg: 69.6492, longitudeDeg: 18.9553 };
    const winter = moonEvents(
      { startUtc: "2025-12-20T23:00:00Z", endUtc: "2025-12-21T23:00:00Z" },
      tromso,
    );
    const summer = moonEvents({ utcDate: "2025-06-22" }, tromso);
    const twoRises = moonEvents({ utcDate: "2025-06-16" }, tromso);
    expect(winter.ok && summer.ok && twoRises.ok).toBe(true);
    if (!winter.ok || !summer.ok || !twoRises.ok) return;

    expect(winter.status).toBe("always_below");
    expect(winter.rises.length).toBe(0);
    expect(summer.status).toBe("always_above");
    expect(Number(summer.minHorizonResidualDeg.toFixed(2))).toBe(3.05);
    expect(twoRises.rises.map((r) => r.instantUtc)).toEqual([
      "2025-06-16T00:30:35.415Z",
      "2025-06-16T23:45:21.150Z",
    ]);

    const darkNights = [
      { startUtc: "2025-06-20T19:30:00Z", endUtc: "2025-06-21T01:30:00Z" },
    ];
    const ml = moonlessWindows(darkNights, izmir, {
      maxAltitudeDeg: 0,
      minDurationSeconds: 1800,
    });
    expect(ml.ok).toBe(true);
    if (!ml.ok) return;
    expect({
      windowCount: ml.windows.length,
      startUtc: ml.windows[0]?.startUtc,
      endUtc: ml.windows[0]?.endUtc,
      durationSeconds: Math.round(ml.windows[0]?.durationSeconds ?? 0),
    }).toEqual({
      windowCount: 1,
      startUtc: "2025-06-20T19:30:00Z",
      endUtc: "2025-06-20T23:11:18.127Z",
      durationSeconds: 13278,
    });

    const first = nextPhase("2026-01-01T00:00:00Z", "full_moon");
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const second = nextPhase(first.instantUtc, "full_moon");
    const same = nextPhase(first.instantUtc, "full_moon", { inclusive: true });
    const octant = nextPhase(first.instantUtc, { targetCycleAngleDeg: 45 });
    expect(second.ok && same.ok && octant.ok).toBe(true);
    if (!second.ok || !same.ok || !octant.ok) return;
    expect(second.instantUtc.startsWith("2026-02-01")).toBe(true);
    expect(same.instantUtc).toBe(first.instantUtc);
    expect(octant.phaseCycleAngleDeg).toBeCloseTo(45, 4);
  });
});
