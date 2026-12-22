import * as THREE from 'three';
import type { TextureStyle } from '../data/systems';

export interface PlanetTextureSet {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

/** Deterministic PRNG for repeatable procedural surface detail */
function createRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function hash2D(x: number, y: number, seed: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

/** Tileable value noise on X (wraps seamlessly around planetary longitude!) */
function tileableNoise2D(x: number, y: number, periodX: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;

  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);

  const x0 = ((xi % periodX) + periodX) % periodX;
  const x1 = (x0 + 1) % periodX;

  const a = hash2D(x0, yi, seed);
  const b = hash2D(x1, yi, seed);
  const c = hash2D(x0, yi + 1, seed);
  const d = hash2D(x1, yi + 1, seed);

  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbmTileable(u: number, v: number, baseFreqX: number, octaves: number, seed: number): number {
  let value = 0;
  let amplitude = 0.5;
  let freqX = baseFreqX;
  let freqY = Math.max(2, Math.floor(baseFreqX * 0.5));
  let norm = 0;

  for (let i = 0; i < octaves; i++) {
    value += amplitude * tileableNoise2D(u * freqX, v * freqY, freqX, seed + i * 31);
    norm += amplitude;
    freqX *= 2;
    freqY *= 2;
    amplitude *= 0.5;
  }
  return value / norm;
}

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpRGB(
  c1: [number, number, number],
  c2: [number, number, number],
  t: number,
): [number, number, number] {
  const k = Math.max(0, Math.min(1, t));
  return [lerp(c1[0], c2[0], k), lerp(c1[1], c2[1], k), lerp(c1[2], c2[2], k)];
}

function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  maxAnisotropy: number,
  wrap = true,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.wrapS = wrap ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

export function createPlanetTextures(
  style: TextureStyle,
  seedKey: string,
  maxAnisotropy: number,
  size = 512,
): PlanetTextureSet {
  const width = size;
  const height = Math.floor(size / 2);
  const seed = hashString(seedKey);

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = width;
  colorCanvas.height = height;
  const colorCtx = colorCanvas.getContext('2d')!;
  const colorImg = colorCtx.createImageData(width, height);

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = width;
  bumpCanvas.height = height;
  const bumpCtx = bumpCanvas.getContext('2d')!;
  const bumpImg = bumpCtx.createImageData(width, height);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = width;
  roughCanvas.height = height;
  const roughCtx = roughCanvas.getContext('2d')!;
  const roughImg = roughCtx.createImageData(width, height);

  const cd = colorImg.data;
  const bd = bumpImg.data;
  const rd = roughImg.data;

  // Pre-generate craters for rocky/cratered bodies
  const rng = createRng(seed + 99);
  const craters: { u: number; v: number; r: number; depth: number }[] = [];
  if (style === 'mercury' || style === 'moon' || style === 'mars') {
    const count = style === 'mars' ? 18 : 42;
    for (let i = 0; i < count; i++) {
      craters.push({
        u: rng(),
        v: 0.1 + rng() * 0.8,
        r: 0.014 + Math.pow(rng(), 2) * 0.06,
        depth: 0.35 + rng() * 0.55,
      });
    }
  }

  for (let y = 0; y < height; y++) {
    const v = y / (height - 1);
    const lat = Math.abs(v - 0.5) * 2; // 0 at equator, 1 at poles

    for (let x = 0; x < width; x++) {
      const u = x / width;
      const idx = (y * width + x) * 4;

      const n1 = fbmTileable(u, v, 6, 4, seed);
      const n2 = fbmTileable(u + 0.37, v + 0.11, 14, 3, seed + 17);

      let rgb: [number, number, number] = [140, 140, 140];
      let bump = 128;
      let rough = 210;

      switch (style) {
        case 'earth': {
          const elevation = n1 * 0.78 + n2 * 0.22 - lat * 0.12;
          const isIce = lat > 0.84 - n2 * 0.12;
          if (isIce) {
            rgb = lerpRGB([212, 224, 236], [242, 247, 252], n2);
            bump = 165;
            rough = 195;
          } else if (elevation < 0.48) {
            const depthT = elevation / 0.48;
            rgb = lerpRGB([11, 34, 78], [26, 98, 156], Math.pow(depthT, 1.4));
            bump = 90;
            rough = 68; // glossy ocean specular highlight
          } else if (elevation < 0.52) {
            rgb = lerpRGB([46, 134, 156], [194, 178, 138], (elevation - 0.48) / 0.04);
            bump = 132;
            rough = 140;
          } else if (elevation < 0.71) {
            const arid = Math.max(0, 1 - Math.abs(lat - 0.28) * 5.0) * (n2 * 0.9);
            const green = lerpRGB([44, 102, 52], [82, 126, 58], n2);
            const desert = lerpRGB([188, 158, 108], [162, 126, 84], n2);
            rgb = lerpRGB(green, desert, Math.min(1, arid));
            bump = 152 + (elevation - 0.52) * 200;
            rough = 220;
          } else {
            const peakT = (elevation - 0.71) / 0.29;
            rgb = lerpRGB([118, 108, 96], [232, 236, 240], Math.min(1, peakT * 1.4));
            bump = 215 + peakT * 40;
            rough = 235;
          }
          break;
        }
        case 'temperate': {
          const elev = n1 * 0.8 + n2 * 0.2 - lat * 0.08;
          if (lat > 0.78 - n2 * 0.14) {
            rgb = lerpRGB([205, 222, 232], [238, 244, 248], n2);
            bump = 170;
            rough = 190;
          } else if (elev < 0.5) {
            rgb = lerpRGB([14, 52, 74], [38, 118, 134], elev / 0.5);
            bump = 96;
            rough = 76;
          } else {
            rgb = lerpRGB([74, 96, 68], [148, 124, 98], (elev - 0.5) * 2.2);
            bump = 160 + (elev - 0.5) * 180;
            rough = 225;
          }
          break;
        }
        case 'oceanic': {
          const band = fbmTileable(u, v, 8, 4, seed + 5);
          if (lat > 0.7 - band * 0.2) {
            rgb = lerpRGB([188, 214, 230], [232, 243, 250], n2);
            bump = 158;
            rough = 165;
          } else {
            rgb = lerpRGB([16, 48, 98], [52, 132, 178], band * 0.8 + n2 * 0.2);
            bump = 112 + n2 * 24;
            rough = 62;
          }
          break;
        }
        case 'mercury':
        case 'moon': {
          const base = style === 'mercury' ? [126, 118, 110] : [156, 154, 150];
          const dark = style === 'mercury' ? [76, 70, 66] : [92, 90, 88];
          const bright = style === 'mercury' ? [178, 168, 156] : [206, 204, 198];
          let h = n1 * 0.7 + n2 * 0.3;
          for (const c of craters) {
            let du = Math.abs(u - c.u);
            if (du > 0.5) du = 1 - du;
            const dv = (v - c.v) * 0.55;
            const d = Math.hypot(du, dv) / c.r;
            if (d < 1.25) {
              if (d < 0.82) {
                h -= (1 - (d / 0.82) ** 2) * 0.22 * c.depth;
              } else {
                const rim = 1 - Math.abs(d - 0.98) / 0.27;
                h += Math.max(0, rim) * 0.14 * c.depth;
              }
            }
          }
          rgb = h < 0.48
            ? lerpRGB(dark as [number, number, number], base as [number, number, number], h / 0.48)
            : lerpRGB(base as [number, number, number], bright as [number, number, number], (h - 0.48) / 0.52);
          bump = clampByte(h * 255);
          rough = 232;
          break;
        }
        case 'venus': {
          const swirl = fbmTileable(u + Math.sin(v * Math.PI * 5 + n1 * 3) * 0.08, v, 5, 4, seed);
          const streak = 0.5 + 0.5 * Math.sin(v * Math.PI * 11 + swirl * 5.2);
          rgb = lerpRGB([188, 134, 72], [238, 208, 154], streak * 0.55 + swirl * 0.45);
          bump = 128 + (swirl - 0.5) * 40;
          rough = 185;
          break;
        }
        case 'mars': {
          const maria = n1 * 0.72 + n2 * 0.28;
          let h = maria;
          for (const c of craters) {
            let du = Math.abs(u - c.u);
            if (du > 0.5) du = 1 - du;
            const d = Math.hypot(du, (v - c.v) * 0.55) / c.r;
            if (d < 1.15) {
              h += d < 0.8 ? -0.14 * c.depth : 0.09 * c.depth;
            }
          }
          if (lat > 0.88 - n2 * 0.08) {
            rgb = lerpRGB([212, 206, 202], [240, 236, 232], n2);
            bump = 175;
            rough = 205;
          } else {
            rgb = lerpRGB([124, 58, 38], [216, 126, 78], Math.max(0, Math.min(1, h * 1.15)));
            bump = clampByte(h * 255);
            rough = 235;
          }
          break;
        }
        case 'jupiter': {
          const warp = fbmTileable(u, v, 6, 4, seed) * 0.065;
          const vy = v + warp;
          const band1 = Math.sin(vy * Math.PI * 14);
          const band2 = Math.cos(vy * Math.PI * 28 + n2 * 2.2);
          const t = 0.5 + 0.34 * band1 + 0.16 * band2;
          const cream: [number, number, number] = [232, 214, 184];
          const ochre: [number, number, number] = [194, 138, 92];
          const sienna: [number, number, number] = [152, 92, 62];
          rgb = t < 0.45
            ? lerpRGB(sienna, ochre, t / 0.45)
            : lerpRGB(ochre, cream, (t - 0.45) / 0.55);

          // Polar darkening
          rgb = lerpRGB(rgb, [118, 108, 102], Math.pow(lat, 2.8) * 0.65);

          // Great Red Spot
          const grsU = ((u - 0.34 + 1.5) % 1) - 0.5;
          const grsV = v - 0.64;
          const grsD = Math.hypot(grsU / 0.062, grsV / 0.042);
          if (grsD < 1.0) {
            const spotMix = Math.pow(1 - grsD, 0.7);
            const swirlRing = 0.5 + 0.5 * Math.sin(grsD * 14 + Math.atan2(grsV, grsU));
            const spotCol = lerpRGB([198, 86, 56], [226, 132, 94], swirlRing * 0.5);
            rgb = lerpRGB(rgb, spotCol, spotMix * 0.92);
          }

          bump = 128 + (t - 0.5) * 44;
          rough = 195;
          break;
        }
        case 'saturn': {
          const warp = fbmTileable(u, v, 5, 3, seed) * 0.025;
          const vy = v + warp;
          const b = 0.5 + 0.28 * Math.sin(vy * Math.PI * 16) + 0.14 * Math.cos(vy * Math.PI * 30);
          rgb = lerpRGB([176, 148, 102], [238, 222, 180], b);
          rgb = lerpRGB(rgb, [144, 136, 118], Math.pow(lat, 2.6) * 0.55);
          bump = 128 + (b - 0.5) * 20;
          rough = 200;
          break;
        }
        case 'uranus': {
          const b = 0.5 + 0.22 * Math.sin(v * Math.PI * 8 + n1 * 0.8);
          rgb = lerpRGB([108, 188, 198], [166, 224, 228], b * 0.7 + n2 * 0.3);
          rgb = lerpRGB(rgb, [196, 232, 236], Math.pow(lat, 3.0) * 0.35);
          bump = 128;
          rough = 175;
          break;
        }
        case 'neptune': {
          const warp = n1 * 0.04;
          const b = 0.5 + 0.3 * Math.sin((v + warp) * Math.PI * 12);
          rgb = lerpRGB([34, 68, 168], [86, 138, 232], b * 0.75 + n2 * 0.25);
          // Methane cirrus wisps
          const wisp = Math.pow(Math.max(0, Math.sin((u * 10 + n1 * 3)) * Math.sin(v * 24)), 6);
          rgb = lerpRGB(rgb, [186, 224, 255], wisp * 0.55);
          bump = 128 + wisp * 30;
          rough = 165;
          break;
        }
        case 'lava': {
          const ridge = Math.abs(fbmTileable(u, v, 8, 4, seed) - 0.5) * 2;
          const crack = Math.pow(Math.max(0, 1 - ridge * 4.5), 2.2);
          const basalt = lerpRGB([46, 36, 36], [96, 72, 62], n2);
          const magma = lerpRGB([236, 98, 28], [255, 206, 86], crack);
          rgb = lerpRGB(basalt, magma, crack);
          bump = clampByte(110 + ridge * 135);
          rough = clampByte(lerp(240, 80, crack));
          break;
        }
        case 'frozen': {
          const ridge = Math.abs(fbmTileable(u, v, 10, 4, seed) - 0.5) * 2;
          const crack = Math.pow(Math.max(0, 1 - ridge * 5.2), 1.8);
          const ice = lerpRGB([152, 184, 204], [224, 238, 246], n1);
          const vein = lerpRGB([112, 132, 152], [148, 118, 104], n2);
          rgb = lerpRGB(ice, vein, crack * 0.72);
          bump = clampByte(160 - crack * 90 + n2 * 30);
          rough = clampByte(lerp(95, 200, crack));
          break;
        }
        case 'rocky':
        default: {
          rgb = lerpRGB([112, 96, 82], [176, 152, 128], n1 * 0.7 + n2 * 0.3);
          bump = clampByte(n1 * 220);
          rough = 228;
          break;
        }
      }

      cd[idx] = clampByte(rgb[0]);
      cd[idx + 1] = clampByte(rgb[1]);
      cd[idx + 2] = clampByte(rgb[2]);
      cd[idx + 3] = 255;

      const bVal = clampByte(bump);
      bd[idx] = bVal;
      bd[idx + 1] = bVal;
      bd[idx + 2] = bVal;
      bd[idx + 3] = 255;

      const rVal = clampByte(rough);
      rd[idx] = rVal;
      rd[idx + 1] = rVal;
      rd[idx + 2] = rVal;
      rd[idx + 3] = 255;
    }
  }

  colorCtx.putImageData(colorImg, 0, 0);
  bumpCtx.putImageData(bumpImg, 0, 0);
  roughCtx.putImageData(roughImg, 0, 0);

  return {
    map: finalizeTexture(colorCanvas, true, maxAnisotropy),
    bumpMap: finalizeTexture(bumpCanvas, false, maxAnisotropy),
    roughnessMap: finalizeTexture(roughCanvas, false, maxAnisotropy),
  };
}

export function createCloudTexture(seedKey: string, maxAnisotropy: number, size = 512): THREE.CanvasTexture {
  const width = size;
  const height = Math.floor(size / 2);
  const seed = hashString(seedKey + '_clouds');
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(width, height);
  const d = img.data;

  for (let y = 0; y < height; y++) {
    const v = y / (height - 1);
    for (let x = 0; x < width; x++) {
      const u = x / width;
      const idx = (y * width + x) * 4;
      const swirl = fbmTileable(u + Math.sin(v * Math.PI * 6) * 0.04, v, 7, 4, seed);
      const alpha = Math.max(0, (swirl - 0.48) * 2.4);
      d[idx] = 246;
      d[idx + 1] = 248;
      d[idx + 2] = 252;
      d[idx + 3] = clampByte(Math.min(1, alpha) * 220);
    }
  }
  ctx.putImageData(img, 0, 0);
  return finalizeTexture(canvas, true, maxAnisotropy);
}

/** Creates a 1D radial ring texture mapped cleanly from inner radius (u=0) to outer radius (u=1) */
export function createRingTexture(style: 'saturn' | 'uranus' | 'subtle', maxAnisotropy: number): THREE.CanvasTexture {
  const width = 512;
  const height = 16;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  for (let x = 0; x < width; x++) {
    const t = x / (width - 1); // 0 = inner edge, 1 = outer edge
    let r = 216;
    let g = 198;
    let b = 162;
    let a = 0;

    if (style === 'saturn') {
      const fine =
        0.5 +
        0.25 * Math.sin(t * 140) +
        0.15 * Math.sin(t * 310 + 1.1) +
        0.1 * Math.cos(t * 72);

      if (t < 0.04 || t > 0.98) {
        a = 0;
      } else if (t < 0.22) {
        // C Ring (dusky translucent inner)
        r = 148;
        g = 132;
        b = 112;
        a = (0.18 + fine * 0.22) * ((t - 0.04) / 0.18);
      } else if (t < 0.56) {
        // B Ring (bright dense icy gold)
        r = lerp(206, 236, fine);
        g = lerp(184, 218, fine);
        b = lerp(142, 178, fine);
        a = 0.65 + fine * 0.3;
      } else if (t < 0.635) {
        // Cassini Division
        r = 68;
        g = 62;
        b = 58;
        a = 0.06;
      } else if (t < 0.92) {
        // A Ring with Encke Gap
        const encke = t > 0.84 && t < 0.86;
        r = lerp(184, 218, fine);
        g = lerp(168, 200, fine);
        b = lerp(140, 170, fine);
        a = encke ? 0.05 : 0.42 + fine * 0.26;
      } else {
        // F Ring faint outer taper
        a = (1 - (t - 0.92) / 0.06) * 0.2;
      }
    } else if (style === 'uranus') {
      const band = Math.pow(Math.abs(Math.sin(t * 38)), 1.6);
      r = 166;
      g = 220;
      b = 228;
      const edgeFade = Math.sin(t * Math.PI);
      a = edgeFade * (0.16 + band * 0.34);
      if (t > 0.5 && t < 0.56) a *= 0.2;
    } else {
      const edgeFade = Math.sin(t * Math.PI);
      r = 190;
      g = 198;
      b = 210;
      a = edgeFade * 0.25;
    }

    ctx.fillStyle = `rgba(${clampByte(r)}, ${clampByte(g)}, ${clampByte(b)}, ${Math.max(0, Math.min(1, a)).toFixed(3)})`;
    ctx.fillRect(x, 0, 1, height);
  }

  return finalizeTexture(canvas, true, maxAnisotropy, false);
}

/** Soft radial glow texture for stellar corona sprite */
export function createCoronaGlowTexture(coreColor: string, edgeColor: string): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const half = size / 2;

  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0.0, coreColor);
  grad.addColorStop(0.18, edgeColor);
  grad.addColorStop(0.45, 'rgba(255, 130, 50, 0.22)');
  grad.addColorStop(0.75, 'rgba(255, 90, 20, 0.05)');
  grad.addColorStop(1.0, 'rgba(0, 0, 0, 0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Soft circular star dot texture */
export function createStarDotTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const half = size / 2;

  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0.0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.32, 'rgba(255,255,255,0.85)');
  grad.addColorStop(0.7, 'rgba(255,255,255,0.16)');
  grad.addColorStop(1.0, 'rgba(255,255,255,0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Crisp brushed radial compass disc texture for the ecliptic instrument plane */
export function createCompassLabelTexture(text: string, color = '#94a3b8'): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 64);
  ctx.font = '500 26px "JetBrains Mono", monospace';
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 128, 32);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}
