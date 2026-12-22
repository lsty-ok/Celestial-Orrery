import * as THREE from 'three';
import type { CelestialBodyData, StarSpec, StarSystemData } from '../data/systems';
import { sampleOrbitPoints } from '../simulation/kepler';
import {
  createCloudTexture,
  createCompassLabelTexture,
  createCoronaGlowTexture,
  createPlanetTextures,
  createRingTexture,
  createStarDotTexture,
} from './textures';

export interface MoonRig {
  pivot: THREE.Group;
  mesh: THREE.Mesh;
  orbitRadius: number;
  orbitalPeriodDays: number;
  initialAngleRad: number;
}

export interface PlanetRig {
  data: CelestialBodyData;
  root: THREE.Group;
  tiltGroup: THREE.Group;
  surfaceMesh: THREE.Mesh;
  cloudMesh?: THREE.Mesh;
  selectionRing: THREE.Mesh;
  axisGroup: THREE.Group;
  orbitLine?: THREE.LineLoop;
  hitMesh: THREE.Mesh;
  moons: MoonRig[];
}

export interface StarRig {
  data: StarSpec;
  root: THREE.Group;
  surfaceMaterial: THREE.ShaderMaterial;
  coronaMaterial: THREE.ShaderMaterial;
  gimbalOuter: THREE.Mesh;
  gimbalInner: THREE.Mesh;
  hitMesh: THREE.Mesh;
}

export function createBrassMaterials() {
  return {
    brushedGold: new THREE.MeshStandardMaterial({
      color: 0xd4a259,
      metalness: 0.92,
      roughness: 0.28,
    }),
    darkBronze: new THREE.MeshStandardMaterial({
      color: 0x5c472f,
      metalness: 0.86,
      roughness: 0.44,
    }),
    polishedFinial: new THREE.MeshStandardMaterial({
      color: 0xf2d194,
      metalness: 0.96,
      roughness: 0.14,
    }),
  };
}

/** Composite 6-part host star assembly with animated GLSL plasma, Fresnel corona, and brass armillary gimbals */
export function createStarAssembly(star: StarSpec): StarRig {
  const root = new THREE.Group();
  root.name = `star_${star.id}`;
  const brass = createBrassMaterials();

  // 1. Animated photosphere plasma shader
  const surfaceMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uCoreColor: { value: new THREE.Color(star.coreColor) },
      uEdgeColor: { value: new THREE.Color(star.edgeColor) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vPos;
      varying vec3 vViewDir;
      void main() {
        vPos = position;
        vNormal = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uCoreColor;
      uniform vec3 uEdgeColor;
      varying vec3 vNormal;
      varying vec3 vPos;
      varying vec3 vViewDir;

      float hash(vec3 p) {
        p = fract(p * 0.3183099 + 0.1);
        p *= 17.0;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
      }

      float noise(vec3 x) {
        vec3 i = floor(x);
        vec3 f = fract(x);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(mix(hash(i + vec3(0,0,0)), hash(i + vec3(1,0,0)), f.x),
              mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
          mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x),
              mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y),
          f.z
        );
      }

      float fbm(vec3 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p *= 2.06;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 np = normalize(vPos) * 3.8;
        float t = uTime * 0.16;
        float n1 = fbm(np + vec3(t, -t * 0.4, t * 0.7));
        float n2 = fbm(np * 2.1 - vec3(t * 0.5, t * 0.8, 0.0));
        float gran = n1 * 0.65 + n2 * 0.35;

        float ndv = max(dot(vNormal, vViewDir), 0.0);
        float limb = pow(ndv, 0.58);

        // Dark granulation cells vs bright plasma filaments
        vec3 surface = mix(uEdgeColor * 0.68, uCoreColor * 1.18, smoothstep(0.28, 0.82, gran));
        // Limb darkening with warm edge glow
        vec3 col = mix(uEdgeColor * 1.25, surface, limb);
        col += uCoreColor * pow(max(0.0, gran - 0.62), 2.0) * 1.4;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const photosphere = new THREE.Mesh(
    new THREE.SphereGeometry(star.visualRadius, 48, 36),
    surfaceMaterial,
  );
  root.add(photosphere);

  // 2. Soft BackSide coronal atmosphere shell (dissolves smoothly into space with zero hard edge)
  const coronaMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(star.coronaColor) },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        vNormal = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uTime;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        float facing = max(dot(-vNormal, vViewDir), 0.0);
        float glow = pow(facing, 3.6) * (0.88 + 0.06 * sin(uTime * 1.6));
        gl_FragColor = vec4(uColor * 1.15, glow * 0.68);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.BackSide,
  });

  const chromosphere = new THREE.Mesh(
    new THREE.SphereGeometry(star.visualRadius * 1.55, 36, 24),
    coronaMaterial,
  );
  chromosphere.renderOrder = 2;
  root.add(chromosphere);

  // 3. Soft coronal radial billboard halo
  const glowTex = createCoronaGlowTexture(star.coreColor, star.coronaColor);
  const spriteMat = new THREE.SpriteMaterial({
    map: glowTex,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    opacity: 0.72,
  });
  const halo = new THREE.Sprite(spriteMat);
  halo.scale.setScalar(star.visualRadius * 5.2);
  halo.renderOrder = 1;
  root.add(halo);

  // 4. Equatorial precision brass armillary collar ring
  const gimbalOuter = new THREE.Mesh(
    new THREE.TorusGeometry(star.visualRadius * 1.44, 0.055, 12, 96),
    brass.darkBronze,
  );
  gimbalOuter.rotation.x = Math.PI / 2;
  root.add(gimbalOuter);

  // 5. Inclined meridian brass gimbal ring with contrasting brushed gold
  const gimbalInner = new THREE.Mesh(
    new THREE.TorusGeometry(star.visualRadius * 1.36, 0.036, 10, 96),
    brass.brushedGold,
  );
  gimbalInner.rotation.x = THREE.MathUtils.degToRad(66);
  gimbalInner.rotation.z = THREE.MathUtils.degToRad(18);
  root.add(gimbalInner);

  // 6. North/South axial spindles + polished gold finials
  const spindleHeight = star.visualRadius * 0.42;
  const spindleGeo = new THREE.CylinderGeometry(0.03, 0.05, spindleHeight, 10);
  const finialGeo = new THREE.SphereGeometry(0.11, 14, 10);

  const northSpindle = new THREE.Mesh(spindleGeo, brass.darkBronze);
  northSpindle.position.y = star.visualRadius * 1.18 + spindleHeight * 0.5;
  const northFinial = new THREE.Mesh(finialGeo, brass.polishedFinial);
  northFinial.position.y = star.visualRadius * 1.18 + spindleHeight;

  const southSpindle = new THREE.Mesh(spindleGeo, brass.darkBronze);
  southSpindle.position.y = -(star.visualRadius * 1.18 + spindleHeight * 0.5);
  southSpindle.rotation.x = Math.PI;
  const southFinial = new THREE.Mesh(finialGeo, brass.polishedFinial);
  southFinial.position.y = -(star.visualRadius * 1.18 + spindleHeight);

  root.add(northSpindle, northFinial, southSpindle, southFinial);

  // Invisible hit-test proxy sphere for easy star selection
  const hitMesh = new THREE.Mesh(
    new THREE.SphereGeometry(star.visualRadius * 1.25, 16, 12),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  hitMesh.userData = { bodyId: star.id };
  root.add(hitMesh);

  return {
    data: star,
    root,
    surfaceMaterial,
    coronaMaterial,
    gimbalOuter,
    gimbalInner,
    hitMesh,
  };
}

/** Remap RingGeometry UVs radially so u=0 is innerRadius and u=1 is outerRadius */
function createRadialRingGeometry(innerR: number, outerR: number, segments = 96): THREE.RingGeometry {
  const geo = new THREE.RingGeometry(innerR, outerR, segments, 1);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  const v3 = new THREE.Vector3();

  for (let i = 0; i < pos.count; i++) {
    v3.fromBufferAttribute(pos, i);
    const radius = v3.length();
    const u = (radius - innerR) / (outerR - innerR);
    uv.setXY(i, u, 0.5);
  }
  geo.rotateX(-Math.PI / 2);
  return geo;
}

/** Composite 5-10 part planet assembly with procedural PBR maps, Fresnel atmosphere, clouds, rings, moons, and axial gimbal */
export function createPlanetAssembly(
  planet: CelestialBodyData,
  maxAnisotropy: number,
  starMassSolar: number,
): PlanetRig {
  const root = new THREE.Group();
  root.name = `planet_${planet.id}`;

  const tiltGroup = new THREE.Group();
  tiltGroup.rotation.z = THREE.MathUtils.degToRad(planet.axialTiltDeg);
  root.add(tiltGroup);

  const brass = createBrassMaterials();

  // 1. Primary PBR body with procedural albedo, bump, and roughness maps
  const texSet = createPlanetTextures(planet.textureStyle, planet.id, maxAnisotropy, 512);
  const surfaceMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: texSet.map,
    bumpMap: texSet.bumpMap,
    bumpScale: planet.textureStyle === 'mercury' || planet.textureStyle === 'mars' ? 0.06 : 0.03,
    roughnessMap: texSet.roughnessMap,
    roughness: 1.0,
    metalness: 0.02,
    envMapIntensity: 0.35,
  });

  const surfaceMesh = new THREE.Mesh(
    new THREE.SphereGeometry(planet.visualRadius, 40, 30),
    surfaceMat,
  );
  surfaceMesh.castShadow = true;
  surfaceMesh.receiveShadow = true;
  tiltGroup.add(surfaceMesh);

  // 2. Optional rotating cloud deck
  let cloudMesh: THREE.Mesh | undefined;
  if (planet.hasClouds) {
    const cloudTex = createCloudTexture(planet.id, maxAnisotropy, 512);
    const cloudMat = new THREE.MeshStandardMaterial({
      map: cloudTex,
      transparent: true,
      opacity: planet.cloudOpacity ?? 0.45,
      depthWrite: false,
      roughness: 0.9,
      metalness: 0.0,
    });
    cloudMesh = new THREE.Mesh(
      new THREE.SphereGeometry(planet.visualRadius * 1.022, 32, 24),
      cloudMat,
    );
    cloudMesh.renderOrder = 2;
    tiltGroup.add(cloudMesh);
  }

  // 3. Atmospheric Rayleigh/Fresnel rim glow
  if (planet.atmosphereColor) {
    const atmoMat = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color(planet.atmosphereColor) },
        uOpacity: { value: planet.atmosphereOpacity ?? 0.36 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vNormal;
        varying vec3 vViewDir;
        void main() {
          vNormal = normalize(normalMatrix * normal);
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vViewDir = normalize(-mvPos.xyz);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uOpacity;
        varying vec3 vNormal;
        varying vec3 vViewDir;
        void main() {
          float rim = 1.0 - max(dot(vNormal, vViewDir), 0.0);
          float alpha = pow(rim, 3.2) * uOpacity;
          gl_FragColor = vec4(uColor, alpha);
        }
      `,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const atmoMesh = new THREE.Mesh(
      new THREE.SphereGeometry(planet.visualRadius * 1.085, 32, 24),
      atmoMat,
    );
    atmoMesh.renderOrder = 3;
    tiltGroup.add(atmoMesh);
  }

  // 4. Planetary ring system (radial UVs)
  if (planet.rings) {
    const innerR = planet.visualRadius * planet.rings.innerFactor;
    const outerR = planet.visualRadius * planet.rings.outerFactor;
    const ringGeo = createRadialRingGeometry(innerR, outerR, 112);
    const ringTex = createRingTexture(planet.rings.style, maxAnisotropy);
    const ringMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: ringTex,
      transparent: true,
      opacity: planet.rings.opacity,
      side: THREE.DoubleSide,
      roughness: 0.85,
      metalness: 0.02,
      envMapIntensity: 0.3,
      depthWrite: false,
    });
    const ringMesh = new THREE.Mesh(ringGeo, ringMat);
    ringMesh.renderOrder = 2;
    tiltGroup.add(ringMesh);
  }

  // 5. Machined axial tilt gimbal pin + finial beads (subtle precision observatory accent)
  const axisGroup = new THREE.Group();
  const pinLen = planet.visualRadius * 2.55;
  const pinMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.012, 0.012, pinLen, 8),
    brass.brushedGold,
  );
  const capGeo = new THREE.SphereGeometry(0.036, 10, 8);
  const topCap = new THREE.Mesh(capGeo, brass.polishedFinial);
  topCap.position.y = pinLen * 0.5;
  const botCap = new THREE.Mesh(capGeo, brass.polishedFinial);
  botCap.position.y = -pinLen * 0.5;
  axisGroup.add(pinMesh, topCap, botCap);
  axisGroup.visible = false; // highlighted when focused
  tiltGroup.add(axisGroup);

  // 6. Delicate selection reticle ring around the planet (shown on hover only to keep close-ups uncluttered)
  const retRadius = planet.rings
    ? planet.visualRadius * (planet.rings.outerFactor + 0.42)
    : planet.visualRadius * 1.55;
  const selectionRing = new THREE.Mesh(
    new THREE.TorusGeometry(retRadius, Math.max(0.012, planet.visualRadius * 0.008), 8, 72),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color('#e6bc78'),
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
    }),
  );
  selectionRing.rotation.x = Math.PI / 2;
  selectionRing.visible = false;
  root.add(selectionRing);

  // 7. Orbiting moons with subtle hairline orbit rings
  const moons: MoonRig[] = [];
  if (planet.moons && planet.moons.length > 0) {
    for (const mSpec of planet.moons) {
      const mPivot = new THREE.Group();
      mPivot.rotation.x = THREE.MathUtils.degToRad(mSpec.inclinationDeg);
      root.add(mPivot);

      const mTex = createPlanetTextures(mSpec.textureStyle, `${planet.id}_${mSpec.id}`, maxAnisotropy, 128);
      const mMesh = new THREE.Mesh(
        new THREE.SphereGeometry(mSpec.visualRadius, 18, 14),
        new THREE.MeshStandardMaterial({
          color: 0xffffff,
          map: mTex.map,
          bumpMap: mTex.bumpMap,
          bumpScale: 0.02,
          roughness: 0.9,
          metalness: 0.02,
        }),
      );
      mPivot.add(mMesh);

      // Moon hairline orbit circle
      const mPts: THREE.Vector3[] = [];
      for (let i = 0; i <= 48; i++) {
        const a = (i / 48) * Math.PI * 2;
        mPts.push(new THREE.Vector3(Math.cos(a) * mSpec.orbitRadius, 0, Math.sin(a) * mSpec.orbitRadius));
      }
      const mOrbitGeo = new THREE.BufferGeometry().setFromPoints(mPts);
      const mOrbitLine = new THREE.LineLoop(
        mOrbitGeo,
        new THREE.LineBasicMaterial({
          color: 0x94a3b8,
          transparent: true,
          opacity: 0.2,
          depthWrite: false,
        }),
      );
      mPivot.add(mOrbitLine);

      moons.push({
        pivot: mPivot,
        mesh: mMesh,
        orbitRadius: mSpec.orbitRadius,
        orbitalPeriodDays: mSpec.orbitalPeriodDays,
        initialAngleRad: THREE.MathUtils.degToRad(mSpec.initialAngleDeg),
      });
    }
  }

  // 8. Generous invisible hit-test sphere so inner small planets are effortless to click
  const hitRadius = Math.max(planet.visualRadius * 1.45, 1.35);
  const hitMesh = new THREE.Mesh(
    new THREE.SphereGeometry(hitRadius, 12, 10),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  hitMesh.userData = { bodyId: planet.id };
  root.add(hitMesh);

  // Orbit path line (placed in scene root by manager)
  let orbitLine: THREE.LineLoop | undefined;
  if (planet.orbit) {
    const pts = sampleOrbitPoints(planet.orbit, 180);
    // Drop closing duplicate vertex for LineLoop
    pts.pop();
    const orbitGeo = new THREE.BufferGeometry().setFromPoints(
      pts.map((p) => new THREE.Vector3(p.x, p.y, p.z)),
    );
    const orbitMat = new THREE.LineBasicMaterial({
      color: new THREE.Color(planet.color),
      transparent: true,
      opacity: planet.inHabitableZone ? 0.56 : 0.34,
      depthWrite: false,
    });
    orbitLine = new THREE.LineLoop(orbitGeo, orbitMat);
    orbitLine.userData = { bodyId: planet.id, baseOpacity: planet.inHabitableZone ? 0.56 : 0.34, starMassSolar };
  }

  return {
    data: planet,
    root,
    tiltGroup,
    surfaceMesh,
    cloudMesh,
    selectionRing,
    axisGroup,
    orbitLine,
    hitMesh,
    moons,
  };
}

/** Instanced asteroid belt with irregular low-poly rock silhouettes and subtle albedo variation */
export function createAsteroidBelt(
  innerR: number,
  outerR: number,
  count: number,
  baseHex: string,
): THREE.InstancedMesh {
  const geo = new THREE.DodecahedronGeometry(0.14, 0);
  // Subtle organic squash
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    pos.setXYZ(i, x * (0.85 + Math.sin(i * 2.1) * 0.25), y * 0.68, z * (0.9 + Math.cos(i * 1.7) * 0.22));
  }
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.92,
    metalness: 0.08,
  });

  const mesh = new THREE.InstancedMesh(geo, mat, count);
  const dummy = new THREE.Object3D();
  const baseColor = new THREE.Color(baseHex);
  const tintColor = new THREE.Color();

  for (let i = 0; i < count; i++) {
    const t = i / count;
    const angle = t * Math.PI * 2 * 13.7 + (i % 17) * 0.19;
    const spread = ((Math.sin(i * 78.233) * 43758.5453) % 1 + 1) % 1;
    const radius = THREE.MathUtils.lerp(innerR, outerR, spread);
    const yJitter = (((Math.sin(i * 12.9898) * 19234.12) % 1 + 1) % 1 - 0.5) * 1.4;

    dummy.position.set(Math.cos(angle) * radius, yJitter, Math.sin(angle) * radius);
    dummy.rotation.set(i * 0.7, i * 1.3, i * 0.4);
    const s = 0.55 + (((Math.cos(i * 45.1) * 9876.5) % 1 + 1) % 1) * 1.15;
    dummy.scale.set(s, s * 0.78, s * 1.1);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);

    const lightness = 0.78 + (((Math.sin(i * 9.3) * 1234.5) % 1 + 1) % 1) * 0.42;
    tintColor.copy(baseColor).multiplyScalar(lightness);
    mesh.setColorAt(i, tintColor);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();
  return mesh;
}

/** Builds the observatory ecliptic reference plane: habitable zone annulus, brass outer azimuth ring, instanced degree ticks, and AU labels */
export function createEclipticInstrumentGroup(system: StarSystemData): THREE.Group {
  const group = new THREE.Group();
  group.name = 'ecliptic_instruments';
  const brass = createBrassMaterials();
  const yBase = -0.18;

  // 1. Subtle habitable zone annulus with soft radial falloff shader
  const hzGeo = new THREE.RingGeometry(system.habitableZoneVisual.inner, system.habitableZoneVisual.outer, 128, 1);
  hzGeo.rotateX(-Math.PI / 2);
  const hzMat = new THREE.ShaderMaterial({
    uniforms: {
      uInner: { value: system.habitableZoneVisual.inner },
      uOuter: { value: system.habitableZoneVisual.outer },
      uColor: { value: new THREE.Color('#2fb58e') },
    },
    vertexShader: /* glsl */ `
      varying vec3 vLocal;
      void main() {
        vLocal = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uInner;
      uniform float uOuter;
      uniform vec3 uColor;
      varying vec3 vLocal;
      void main() {
        float r = length(vLocal.xz);
        float t = clamp((r - uInner) / max(0.001, uOuter - uInner), 0.0, 1.0);
        float fade = sin(t * 3.14159265);
        gl_FragColor = vec4(uColor, fade * 0.14);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const hzMesh = new THREE.Mesh(hzGeo, hzMat);
  hzMesh.position.y = yBase - 0.04;
  group.add(hzMesh);

  // 2. Machined outer azimuth ring
  const outerRingR = system.eclipticRadius + 3.2;
  const outerRing = new THREE.Mesh(
    new THREE.TorusGeometry(outerRingR, 0.12, 10, 144),
    brass.darkBronze,
  );
  outerRing.rotation.x = Math.PI / 2;
  outerRing.position.y = yBase;
  group.add(outerRing);

  const innerTrim = new THREE.Mesh(
    new THREE.TorusGeometry(outerRingR - 0.48, 0.035, 8, 144),
    brass.brushedGold,
  );
  innerTrim.rotation.x = Math.PI / 2;
  innerTrim.position.y = yBase + 0.03;
  group.add(innerTrim);

  // 3. Instanced degree tick marks around the brass outer bezel (72 ticks, cardinal taller)
  const tickCount = 72;
  const tickGeo = new THREE.BoxGeometry(0.11, 0.08, 0.65);
  const ticks = new THREE.InstancedMesh(tickGeo, brass.brushedGold, tickCount);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < tickCount; i++) {
    const angle = (i / tickCount) * Math.PI * 2;
    const isCardinal = i % 18 === 0;
    const isMajor = i % 6 === 0;
    const r = outerRingR - 0.55;
    dummy.position.set(Math.cos(angle) * r, yBase + 0.04, Math.sin(angle) * r);
    dummy.rotation.set(0, -angle + Math.PI / 2, 0);
    dummy.scale.set(isCardinal ? 1.8 : 1.0, 1.0, isCardinal ? 2.1 : isMajor ? 1.45 : 0.72);
    dummy.updateMatrix();
    ticks.setMatrixAt(i, dummy.matrix);
  }
  ticks.instanceMatrix.needsUpdate = true;
  ticks.computeBoundingSphere();
  group.add(ticks);

  // 4. Radial axis crosshair lines (ecliptic X and Z)
  const axisMat = new THREE.LineBasicMaterial({
    color: 0x64748b,
    transparent: true,
    opacity: 0.16,
    depthWrite: false,
  });
  const xPts = [new THREE.Vector3(-outerRingR, yBase, 0), new THREE.Vector3(outerRingR, yBase, 0)];
  const zPts = [new THREE.Vector3(0, yBase, -outerRingR), new THREE.Vector3(0, yBase, outerRingR)];
  group.add(
    new THREE.Line(new THREE.BufferGeometry().setFromPoints(xPts), axisMat),
    new THREE.Line(new THREE.BufferGeometry().setFromPoints(zPts), axisMat),
  );

  // 5. Distance marker rings & crisp flat AU labels
  for (const ring of system.distanceRings) {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i < 96; i++) {
      const a = (i / 96) * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(a) * ring.radius, yBase, Math.sin(a) * ring.radius));
    }
    const line = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineBasicMaterial({
        color: 0x64748b,
        transparent: true,
        opacity: 0.13,
        depthWrite: false,
      }),
    );
    group.add(line);

    const labelTex = createCompassLabelTexture(ring.label, 'rgba(208, 220, 238, 0.78)');
    const labelPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(4.6, 1.15),
      new THREE.MeshBasicMaterial({
        map: labelTex,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    labelPlane.rotation.x = -Math.PI / 2;
    labelPlane.position.set(ring.radius, yBase + 0.05, 1.1);
    group.add(labelPlane);
  }

  return group;
}

/** Creates a rich multi-spectral deep-space starfield + subtle galactic dust sky dome */
export function createStarfield(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'starfield';

  const count = 2400;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const rng = (seed: number) => {
    let s = seed >>> 0;
    return () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  };
  const rand = rng(4219);

  // Realistic O/B/A/F/G/K/M stellar colors
  const palette = [
    new THREE.Color('#a6c8ff'),
    new THREE.Color('#dce8ff'),
    new THREE.Color('#ffffff'),
    new THREE.Color('#fff2d4'),
    new THREE.Color('#ffd3a1'),
    new THREE.Color('#ffad7a'),
  ];

  for (let i = 0; i < count; i++) {
    const r = 210 + rand() * 190;
    const theta = rand() * Math.PI * 2;
    // Concentrate ~35% of stars gently toward a tilted galactic band
    let phi: number;
    if (i < count * 0.35) {
      phi = Math.PI / 2 + (rand() - 0.5) * 0.42;
    } else {
      phi = Math.acos(2 * rand() - 1);
    }

    const x = r * Math.sin(phi) * Math.cos(theta);
    const y = r * Math.cos(phi);
    const z = r * Math.sin(phi) * Math.sin(theta);

    // Tilt galactic band slightly
    const tilt = 0.45;
    positions[i * 3] = x;
    positions[i * 3 + 1] = y * Math.cos(tilt) - z * Math.sin(tilt);
    positions[i * 3 + 2] = y * Math.sin(tilt) + z * Math.cos(tilt);

    const c = palette[Math.floor(rand() * palette.length)];
    const brightness = 0.45 + rand() * 0.55;
    colors[i * 3] = c.r * brightness;
    colors[i * 3 + 1] = c.g * brightness;
    colors[i * 3 + 2] = c.b * brightness;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const mat = new THREE.PointsMaterial({
    size: 1.85,
    map: createStarDotTexture(),
    vertexColors: true,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
    sizeAttenuation: true,
  });

  group.add(new THREE.Points(geo, mat));

  // Subtle deep cosmic sky sphere gradient
  const skyGeo = new THREE.SphereGeometry(420, 24, 16);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uTop: { value: new THREE.Color('#040710') },
      uBand: { value: new THREE.Color('#0c162c') },
      uBottom: { value: new THREE.Color('#03050a') },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uTop;
      uniform vec3 uBand;
      uniform vec3 uBottom;
      varying vec3 vDir;
      void main() {
        // Tilted galactic band glow
        float bandPlane = abs(vDir.y * 0.89 - vDir.z * 0.45);
        float band = exp(-bandPlane * 5.2);
        vec3 base = mix(uBottom, uTop, vDir.y * 0.5 + 0.5);
        vec3 col = mix(base, uBand, band * 0.65);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  group.add(new THREE.Mesh(skyGeo, skyMat));

  return group;
}

export function disposeObject3D(obj: THREE.Object3D): void {
  obj.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.geometry) {
      mesh.geometry.dispose();
    }
    const mat = mesh.material;
    if (mat) {
      const mats = Array.isArray(mat) ? mat : [mat];
      for (const m of mats) {
        const std = m as THREE.MeshStandardMaterial;
        std.map?.dispose();
        std.bumpMap?.dispose();
        std.roughnessMap?.dispose();
        std.dispose();
      }
    }
  });
}
