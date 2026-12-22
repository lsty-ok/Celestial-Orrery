export interface OrbitalElements {
  semiMajorAxisAU: number;
  visualSemiMajorAxis: number;
  eccentricity: number;
  inclinationDeg: number;
  ascendingNodeDeg: number;
  argPeriapsisDeg: number;
  meanAnomalyEpochDeg: number;
  orbitalPeriodDays: number;
}

export interface OrbitalState {
  x: number;
  y: number;
  z: number;
  distanceAU: number;
  visualDistance: number;
  trueAnomalyDeg: number;
  eccentricAnomalyRad: number;
  meanAnomalyDeg: number;
  orbitalVelocityKmS: number;
  progress: number;
}

export interface Point3D {
  x: number;
  y: number;
  z: number;
}

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const TWO_PI = Math.PI * 2;

/** Standard gravitational parameter of the Sun in AU^3 / day^2 */
const SUN_GM_KM3_S2 = 1.32712440018e11;
const KM_PER_AU = 149_597_870.7;

export function normalizeAngleRad(angle: number): number {
  let a = angle % TWO_PI;
  if (a < 0) a += TWO_PI;
  return a;
}

/**
 * Solves Kepler's equation M = E - e * sin(E) using Newton-Raphson iteration.
 */
export function solveKeplerEquation(meanAnomalyRad: number, eccentricity: number): number {
  const M = normalizeAngleRad(meanAnomalyRad);
  const e = Math.max(0, Math.min(0.99, eccentricity));
  let E = e < 0.8 ? M : Math.PI;

  for (let i = 0; i < 16; i++) {
    const f = E - e * Math.sin(E) - M;
    const fPrime = 1 - e * Math.cos(E);
    const delta = f / fPrime;
    E -= delta;
    if (Math.abs(delta) < 1e-10) {
      break;
    }
  }
  return E;
}

/**
 * Computes the 3D position in ecliptic coordinates (Y-up for Three.js)
 * given true anomaly nu and radius r.
 */
function orbitalFrameToWorld(
  r: number,
  nuRad: number,
  inclinationRad: number,
  omegaAscRad: number,
  argPeriRad: number,
): Point3D {
  const u = argPeriRad + nuRad;
  const cosO = Math.cos(omegaAscRad);
  const sinO = Math.sin(omegaAscRad);
  const cosU = Math.cos(u);
  const sinU = Math.sin(u);
  const cosI = Math.cos(inclinationRad);
  const sinI = Math.sin(inclinationRad);

  // Standard ecliptic X, Y -> Three.js X, -Z (ecliptic plane is XZ, up is Y)
  const eclipticX = r * (cosO * cosU - sinO * sinU * cosI);
  const eclipticY = r * (sinO * cosU + cosO * sinU * cosI);
  const eclipticZ = r * (sinU * sinI);

  return {
    x: eclipticX,
    y: eclipticZ,
    z: -eclipticY,
  };
}

/**
 * Computes full Keplerian orbital state for a body at a given elapsed time (in Earth days).
 * starMassSolar scales the vis-viva orbital velocity accurately for exoplanet host stars.
 */
export function computeOrbitalState(
  elements: OrbitalElements,
  elapsedDays: number,
  starMassSolar = 1.0,
): OrbitalState {
  const {
    semiMajorAxisAU: aAU,
    visualSemiMajorAxis: aVis,
    eccentricity: e,
    inclinationDeg,
    ascendingNodeDeg,
    argPeriapsisDeg,
    meanAnomalyEpochDeg,
    orbitalPeriodDays: period,
  } = elements;

  const meanMotion = TWO_PI / Math.max(period, 1e-6);
  const rawM = meanAnomalyEpochDeg * DEG_TO_RAD + meanMotion * elapsedDays;
  const M = normalizeAngleRad(rawM);
  const E = solveKeplerEquation(M, e);

  // True anomaly nu
  const sinNu = (Math.sqrt(1 - e * e) * Math.sin(E)) / (1 - e * Math.cos(E));
  const cosNu = (Math.cos(E) - e) / (1 - e * Math.cos(E));
  const nu = normalizeAngleRad(Math.atan2(sinNu, cosNu));

  const distanceAU = aAU * (1 - e * Math.cos(E));
  const visualDistance = aVis * (1 - e * Math.cos(E));

  const worldPos = orbitalFrameToWorld(
    visualDistance,
    nu,
    inclinationDeg * DEG_TO_RAD,
    ascendingNodeDeg * DEG_TO_RAD,
    argPeriapsisDeg * DEG_TO_RAD,
  );

  // Vis-viva equation: v = sqrt(GM * (2/r - 1/a))
  const gm = SUN_GM_KM3_S2 * Math.max(starMassSolar, 0.01);
  const rKm = Math.max(distanceAU * KM_PER_AU, 1);
  const aKm = Math.max(aAU * KM_PER_AU, 1);
  const vSq = gm * (2 / rKm - 1 / aKm);
  const orbitalVelocityKmS = Math.sqrt(Math.max(vSq, 0));

  return {
    x: worldPos.x,
    y: worldPos.y,
    z: worldPos.z,
    distanceAU,
    visualDistance,
    trueAnomalyDeg: nu * RAD_TO_DEG,
    eccentricAnomalyRad: E,
    meanAnomalyDeg: M * RAD_TO_DEG,
    orbitalVelocityKmS,
    progress: M / TWO_PI,
  };
}

/**
 * Samples closed elliptical orbit path points in orrery visual coordinates.
 */
export function sampleOrbitPoints(elements: OrbitalElements, segments = 160): Point3D[] {
  const {
    visualSemiMajorAxis: aVis,
    eccentricity: e,
    inclinationDeg,
    ascendingNodeDeg,
    argPeriapsisDeg,
  } = elements;

  const incRad = inclinationDeg * DEG_TO_RAD;
  const omegaAscRad = ascendingNodeDeg * DEG_TO_RAD;
  const argPeriRad = argPeriapsisDeg * DEG_TO_RAD;

  const pts: Point3D[] = [];
  for (let i = 0; i <= segments; i++) {
    const nu = (i / segments) * TWO_PI;
    const r = (aVis * (1 - e * e)) / (1 + e * Math.cos(nu));
    pts.push(orbitalFrameToWorld(r, nu, incRad, omegaAscRad, argPeriRad));
  }
  return pts;
}

/**
 * Maps a normalized slider position [-1, 1] to a signed logarithmic time scale
 * in Earth days per second (0 near center, up to ±365 days/sec at ends).
 */
export function sliderToTimeScale(sliderVal: number): number {
  const clamped = Math.max(-1, Math.min(1, sliderVal));
  if (Math.abs(clamped) < 0.02) return 0;
  const sign = Math.sign(clamped);
  const mag = Math.abs(clamped);
  // Log scale from 0.05 d/s to 365 d/s
  const rate = 0.05 * Math.pow(365 / 0.05, mag);
  return sign * rate;
}

/**
 * Inverse mapping from days/sec to slider position [-1, 1].
 */
export function timeScaleToSlider(daysPerSec: number): number {
  if (Math.abs(daysPerSec) < 0.01) return 0;
  const sign = Math.sign(daysPerSec);
  const mag = Math.max(0.05, Math.min(365, Math.abs(daysPerSec)));
  const norm = Math.log(mag / 0.05) / Math.log(365 / 0.05);
  return sign * norm;
}

export function formatTimeScale(daysPerSec: number): string {
  const abs = Math.abs(daysPerSec);
  if (abs < 0.01) return 'Paused';
  const prefix = daysPerSec < 0 ? '−' : '';
  if (abs < 1) return `${prefix}${abs.toFixed(2)} d/s`;
  if (abs < 10) return `${prefix}${abs.toFixed(1)} d/s`;
  if (abs < 100) return `${prefix}${Math.round(abs)} d/s`;
  const yearsPerSec = abs / 365.25;
  return `${prefix}${yearsPerSec.toFixed(2)} yr/s`;
}

export function formatEpochDate(baseEpochMs: number, elapsedDays: number): string {
  const date = new Date(baseEpochMs + elapsedDays * 86_400_000);
  const year = date.getUTCFullYear();
  const month = date.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${day} ${month} ${year}`;
}

/**
 * Computes conservative habitable zone boundaries in AU from stellar luminosity (in L_sun).
 */
export function getHabitableZoneBoundsAU(luminositySolar: number): { innerAU: number; outerAU: number } {
  const l = Math.max(luminositySolar, 1e-6);
  const rootL = Math.sqrt(l);
  return {
    innerAU: 0.95 * rootL,
    outerAU: 1.67 * rootL,
  };
}
