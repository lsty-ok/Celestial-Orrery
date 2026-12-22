import test from 'node:test';
import assert from 'node:assert/strict';
import {
  solveKeplerEquation,
  computeOrbitalState,
  sampleOrbitPoints,
  sliderToTimeScale,
  timeScaleToSlider,
  formatTimeScale,
  formatEpochDate,
  getHabitableZoneBoundsAU,
  type OrbitalElements,
} from './kepler';
import { STAR_SYSTEMS } from '../data/systems';

const EARTH_ORBIT: OrbitalElements = {
  semiMajorAxisAU: 1.0,
  visualSemiMajorAxis: 18.5,
  eccentricity: 0.0167,
  inclinationDeg: 0,
  ascendingNodeDeg: 0,
  argPeriapsisDeg: 0,
  meanAnomalyEpochDeg: 0,
  orbitalPeriodDays: 365.256,
};

test('solveKeplerEquation satisfies M = E - e*sin(E) to high precision', () => {
  const testCases = [
    { m: 0, e: 0 },
    { m: Math.PI / 3, e: 0.2056 },
    { m: 2.1, e: 0.72 },
    { m: 5.4, e: 0.9 },
  ];
  for (const { m, e } of testCases) {
    const E = solveKeplerEquation(m, e);
    const residual = Math.abs(E - e * Math.sin(E) - m);
    assert.ok(residual < 1e-8, `Expected residual < 1e-8, got ${residual}`);
  }
});

test('computeOrbitalState returns perihelion distance and higher speed at M = 0', () => {
  const perihelion = computeOrbitalState(EARTH_ORBIT, 0, 1.0);
  const aphelion = computeOrbitalState(EARTH_ORBIT, EARTH_ORBIT.orbitalPeriodDays / 2, 1.0);

  assert.ok(Math.abs(perihelion.distanceAU - (1 - 0.0167)) < 1e-4);
  assert.ok(Math.abs(aphelion.distanceAU - (1 + 0.0167)) < 1e-4);
  assert.ok(
    perihelion.orbitalVelocityKmS > aphelion.orbitalVelocityKmS,
    'Orbital speed at perihelion must exceed speed at aphelion',
  );
  // Earth average orbital speed ~29.78 km/s
  assert.ok(perihelion.orbitalVelocityKmS > 29.8 && perihelion.orbitalVelocityKmS < 30.8);
  assert.ok(aphelion.orbitalVelocityKmS > 28.8 && aphelion.orbitalVelocityKmS < 29.8);
});

test('computeOrbitalState respects orbital inclination on the Y axis', () => {
  const mercury = STAR_SYSTEMS[0].planets[0];
  assert.ok(mercury.orbit, 'Mercury must have orbital elements');
  let maxAbsY = 0;
  for (let d = 0; d < 90; d += 3) {
    const state = computeOrbitalState(mercury.orbit, d, 1.0);
    maxAbsY = Math.max(maxAbsY, Math.abs(state.y));
  }
  assert.ok(maxAbsY > 0.5, 'Inclined orbit must leave the ecliptic XZ plane');
});

test('sampleOrbitPoints produces a closed loop matching computed orbit radius', () => {
  const mercury = STAR_SYSTEMS[0].planets[0];
  assert.ok(mercury.orbit);
  const pts = sampleOrbitPoints(mercury.orbit, 120);
  assert.equal(pts.length, 121);
  const first = pts[0];
  const last = pts[pts.length - 1];
  const gap = Math.hypot(first.x - last.x, first.y - last.y, first.z - last.z);
  assert.ok(gap < 1e-4, `Expected closed orbit loop, gap=${gap}`);
});

test('time scale slider round-trips cleanly and formats readable labels', () => {
  assert.equal(sliderToTimeScale(0), 0);
  assert.equal(formatTimeScale(0), 'Paused');

  const rates = [0.25, 1, 10, 60, -25];
  for (const r of rates) {
    const slider = timeScaleToSlider(r);
    const back = sliderToTimeScale(slider);
    assert.ok(Math.abs(back - r) / Math.abs(r) < 0.02, `Round-trip mismatch for ${r}: got ${back}`);
  }
  assert.equal(formatTimeScale(365.25), '1.00 yr/s');
  assert.equal(formatTimeScale(-10), '−10 d/s');
});

test('formatEpochDate advances UTC date accurately by elapsedDays', () => {
  const base = Date.UTC(2026, 0, 1);
  assert.equal(formatEpochDate(base, 0), '01 Jan 2026');
  assert.equal(formatEpochDate(base, 31), '01 Feb 2026');
});

test('getHabitableZoneBoundsAU scales with sqrt of stellar luminosity', () => {
  const solHZ = getHabitableZoneBoundsAU(1.0);
  assert.ok(solHZ.innerAU > 0.9 && solHZ.innerAU < 1.0);
  assert.ok(solHZ.outerAU > 1.6 && solHZ.outerAU < 1.75);

  const trappistHZ = getHabitableZoneBoundsAU(0.000553);
  assert.ok(trappistHZ.innerAU < 0.05 && trappistHZ.outerAU < 0.06);
});

test('all star systems have unique body ids and valid positive orbital periods', () => {
  for (const sys of STAR_SYSTEMS) {
    const ids = new Set<string>([sys.star.id]);
    for (const p of sys.planets) {
      assert.ok(!ids.has(p.id), `Duplicate id ${p.id} in ${sys.id}`);
      ids.add(p.id);
      assert.ok(p.orbit && p.orbit.orbitalPeriodDays > 0);
      assert.ok(p.orbit.visualSemiMajorAxis > sys.star.visualRadius);
    }
  }
});
