import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { CelestialBodyData, StarSystemData } from '../data/systems';
import { computeOrbitalState, type OrbitalState } from '../simulation/kepler';
import {
  createAsteroidBelt,
  createEclipticInstrumentGroup,
  createPlanetAssembly,
  createStarAssembly,
  createStarfield,
  disposeObject3D,
  type PlanetRig,
  type StarRig,
} from '../three/models';

export interface LiveTelemetrySnapshot {
  elapsedDays: number;
  selectedBodyId: string | null;
  orbitalState: OrbitalState | null;
}

export interface OrreryCanvasProps {
  system: StarSystemData;
  selectedBodyId: string | null;
  isPlaying: boolean;
  timeScaleDaysPerSec: number;
  showOrbits: boolean;
  showGrid: boolean;
  showLabels: boolean;
  resetSignal: number;
  onSelectBody: (bodyId: string | null) => void;
  onTelemetryTick: (snapshot: LiveTelemetrySnapshot) => void;
}

function detectSoftwareGl(): boolean {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

// Module-scope scratch math objects to keep the render loop allocation-free
const _targetWorld = new THREE.Vector3();
const _prevTargetWorld = new THREE.Vector3();
const _desiredCamPos = new THREE.Vector3();
const _desiredLookAt = new THREE.Vector3();
const _deltaMove = new THREE.Vector3();
const _projVec = new THREE.Vector3();
const _pointer = new THREE.Vector2();
const _raycaster = new THREE.Raycaster();

export function OrreryCanvas({
  system,
  selectedBodyId,
  isPlaying,
  timeScaleDaysPerSec,
  showOrbits,
  showGrid,
  showLabels,
  resetSignal,
  onSelectBody,
  onTelemetryTick,
}: OrreryCanvasProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const labelElsRef = useRef<Record<string, HTMLButtonElement | null>>({});
  const [webglError, setWebglError] = useState<string | null>(null);

  // Sync latest React props into mutable refs so the WebGL scene never tears down on HUD updates
  const systemRef = useRef(system);
  const selectedIdRef = useRef(selectedBodyId);
  const isPlayingRef = useRef(isPlaying);
  const timeScaleRef = useRef(timeScaleDaysPerSec);
  const showOrbitsRef = useRef(showOrbits);
  const showGridRef = useRef(showGrid);
  const showLabelsRef = useRef(showLabels);
  const onSelectRef = useRef(onSelectBody);
  const onTelemetryRef = useRef(onTelemetryTick);

  // Flags signaling the render loop to run transitions or swap systems
  const pendingSystemIdRef = useRef<string>(system.id);
  const transitionRef = useRef<{
    active: boolean;
    goalOffset: THREE.Vector3;
    goalLookAt: THREE.Vector3;
    isOverview: boolean;
  }>({
    active: false,
    goalOffset: new THREE.Vector3(),
    goalLookAt: new THREE.Vector3(),
    isOverview: true,
  });
  const trackingBodyIdRef = useRef<string | null>(null);
  const hasPrevTargetRef = useRef(false);
  const elapsedDaysRef = useRef(0);
  const lastResetSignalRef = useRef(resetSignal);

  useEffect(() => {
    systemRef.current = system;
    if (pendingSystemIdRef.current !== system.id) {
      pendingSystemIdRef.current = system.id;
    }
  }, [system]);

  useEffect(() => {
    if (selectedIdRef.current !== selectedBodyId) {
      selectedIdRef.current = selectedBodyId;
      trackingBodyIdRef.current = selectedBodyId;
      hasPrevTargetRef.current = false;

      const sys = systemRef.current;
      if (!selectedBodyId) {
        transitionRef.current = {
          active: true,
          goalOffset: new THREE.Vector3(0, sys.cameraElevation, sys.cameraDistance),
          goalLookAt: new THREE.Vector3(0, 0, 0),
          isOverview: true,
        };
      } else {
        const body =
          sys.star.id === selectedBodyId
            ? sys.star
            : sys.planets.find((p) => p.id === selectedBodyId) ?? null;
        if (body) {
          const factor = body.kind === 'star' ? 4.2 : body.rings ? 6.4 : 5.2;
          const dist = Math.max(body.visualRadius * factor, 4.4);
          transitionRef.current = {
            active: true,
            goalOffset: new THREE.Vector3(dist * 0.72, dist * 0.44, dist * 0.85),
            goalLookAt: new THREE.Vector3(),
            isOverview: false,
          };
        }
      }
    }
  }, [selectedBodyId]);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  useEffect(() => {
    timeScaleRef.current = timeScaleDaysPerSec;
  }, [timeScaleDaysPerSec]);

  useEffect(() => {
    showOrbitsRef.current = showOrbits;
  }, [showOrbits]);

  useEffect(() => {
    showGridRef.current = showGrid;
  }, [showGrid]);

  useEffect(() => {
    showLabelsRef.current = showLabels;
  }, [showLabels]);

  useEffect(() => {
    onSelectRef.current = onSelectBody;
  }, [onSelectBody]);

  useEffect(() => {
    onTelemetryRef.current = onTelemetryTick;
  }, [onTelemetryTick]);

  useEffect(() => {
    if (resetSignal !== lastResetSignalRef.current) {
      lastResetSignalRef.current = resetSignal;
      elapsedDaysRef.current = 0;
      trackingBodyIdRef.current = null;
      hasPrevTargetRef.current = false;
      const sys = systemRef.current;
      transitionRef.current = {
        active: true,
        goalOffset: new THREE.Vector3(0, sys.cameraElevation, sys.cameraDistance),
        goalLookAt: new THREE.Vector3(0, 0, 0),
        isOverview: true,
      };
    }
  }, [resetSignal]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareGl();

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError('WebGL rendering is unavailable in this browser.');
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.02;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);

    container.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglError('WebGL context was lost. Reloading restores the 3D view.');
    };
    const onContextRestored = () => {
      setWebglError(null);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#050811');
    scene.fog = new THREE.FogExp2('#050811', 0.0022);

    // Mandatory studio environment map for crisp metallic brass gimbals & ocean specular highlights
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    scene.environmentIntensity = 0.72;
    pmremGenerator.dispose();

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;
    const camera = new THREE.PerspectiveCamera(44, width / height, 0.2, 950);

    const initialSys = systemRef.current;
    camera.position.set(0, initialSys.cameraElevation, initialSys.cameraDistance);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.minDistance = 2.8;
    controls.maxDistance = 220;
    controls.target.set(0, 0, 0);
    controls.update();

    // Cancel active scripted camera flight when the user takes manual control
    const onControlsStart = () => {
      transitionRef.current.active = false;
    };
    controls.addEventListener('start', onControlsStart);

    // Balanced warm/cool observatory lighting rig with dramatic day/night planetary shading
    const starLight = new THREE.PointLight(initialSys.star.lightColor, 2.4, 280, 0.14);
    starLight.position.set(0, 0, 0);
    scene.add(starLight);

    const hemiLight = new THREE.HemisphereLight(0x6e95d6, 0x161220, 0.36);
    scene.add(hemiLight);

    const rimLight = new THREE.DirectionalLight(0xa4c0f0, 0.24);
    rimLight.position.set(-60, 48, -70);
    scene.add(rimLight);

    // Persistent cosmic starfield background
    const starfield = createStarfield();
    scene.add(starfield);

    const maxAnisotropy = Math.min(renderer.capabilities.getMaxAnisotropy(), isSoftwareGl ? 2 : 8);

    // System container & active rigs
    let systemRoot = new THREE.Group();
    scene.add(systemRoot);
    let starRig: StarRig | null = null;
    let planetRigs: PlanetRig[] = [];
    let eclipticGroup: THREE.Group | null = null;
    let asteroidBelt: THREE.InstancedMesh | null = null;
    let hitMeshes: THREE.Mesh[] = [];
    let hoveredBodyId: string | null = null;
    let activeSystemId = '';

    function buildSystemScene(sys: StarSystemData) {
      // Clean up old system resources cleanly
      if (systemRoot.children.length > 0) {
        disposeObject3D(systemRoot);
        scene.remove(systemRoot);
        systemRoot = new THREE.Group();
        scene.add(systemRoot);
      }

      planetRigs = [];
      hitMeshes = [];
      starLight.color.set(sys.star.lightColor);
      starLight.intensity = sys.id === 'sol' ? 2.4 : sys.id === 'trappist-1' ? 2.0 : 2.2;

      eclipticGroup = createEclipticInstrumentGroup(sys);
      eclipticGroup.visible = showGridRef.current;
      systemRoot.add(eclipticGroup);

      starRig = createStarAssembly(sys.star);
      systemRoot.add(starRig.root);
      hitMeshes.push(starRig.hitMesh);

      if (sys.asteroidBelt) {
        asteroidBelt = createAsteroidBelt(
          sys.asteroidBelt.innerRadius,
          sys.asteroidBelt.outerRadius,
          sys.asteroidBelt.count,
          sys.asteroidBelt.color,
        );
        systemRoot.add(asteroidBelt);
      } else {
        asteroidBelt = null;
      }

      for (const pData of sys.planets) {
        const rig = createPlanetAssembly(pData, maxAnisotropy, sys.star.massSolar);
        systemRoot.add(rig.root);
        if (rig.orbitLine) {
          rig.orbitLine.visible = showOrbitsRef.current;
          systemRoot.add(rig.orbitLine);
        }
        planetRigs.push(rig);
        hitMeshes.push(rig.hitMesh);
      }

      activeSystemId = sys.id;
      elapsedDaysRef.current = 0;
      trackingBodyIdRef.current = null;
      hasPrevTargetRef.current = false;
      hoveredBodyId = null;

      // Smoothly move camera to overview when switching systems
      camera.position.set(0, sys.cameraElevation, sys.cameraDistance);
      controls.target.set(0, 0, 0);
      controls.update();
      transitionRef.current.active = false;
    }

    buildSystemScene(initialSys);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Raycasting for click selection and hover highlight
    let pointerDownPos = { x: 0, y: 0 };
    let lastHoverCheck = 0;

    const updatePointerNdc = (ev: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      _pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      _pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
    };

    const onPointerDown = (ev: PointerEvent) => {
      pointerDownPos = { x: ev.clientX, y: ev.clientY };
    };

    const onPointerUp = (ev: PointerEvent) => {
      const moved = Math.hypot(ev.clientX - pointerDownPos.x, ev.clientY - pointerDownPos.y);
      if (moved > 6) return; // Dragging camera, not clicking a planet

      updatePointerNdc(ev);
      _raycaster.setFromCamera(_pointer, camera);
      const hits = _raycaster.intersectObjects(hitMeshes, false);
      if (hits.length > 0) {
        const bodyId = hits[0].object.userData?.bodyId as string | undefined;
        if (bodyId) {
          onSelectRef.current(bodyId);
        }
      }
    };

    const onPointerMove = (ev: PointerEvent) => {
      const now = performance.now();
      if (now - lastHoverCheck < 55) return;
      lastHoverCheck = now;

      updatePointerNdc(ev);
      _raycaster.setFromCamera(_pointer, camera);
      const hits = _raycaster.intersectObjects(hitMeshes, false);
      const hitId = hits.length > 0 ? (hits[0].object.userData?.bodyId as string | null) : null;
      hoveredBodyId = hitId ?? null;
      renderer.domElement.style.cursor = hoveredBodyId ? 'pointer' : 'grab';
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('pointermove', onPointerMove);

    const onResize = () => {
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    // Animation loop with software-WebGL afterDraw pacing
    let frameId = 0;
    let disposed = false;
    let lastTimeMs = performance.now();
    let lastTelemetryMs = 0;
    let animSeconds = 0;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      if (!sync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const poll = () => {
        if (disposed) {
          gl.deleteSync(sync);
          return;
        }
        const status = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (status === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 6);
        } else {
          gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 6);
    }

    function updateLabelElement(id: string, worldPos: THREE.Vector3, yOffset: number, w: number, h: number) {
      const el = labelElsRef.current[id];
      if (!el) return;
      if (!showLabelsRef.current || selectedIdRef.current === id) {
        el.style.opacity = '0';
        el.style.pointerEvents = 'none';
        return;
      }
      _projVec.copy(worldPos);
      _projVec.y += yOffset;
      _projVec.project(camera);

      const visible = _projVec.z >= -1 && _projVec.z <= 1 && Math.abs(_projVec.x) <= 1.08 && Math.abs(_projVec.y) <= 1.08;
      if (!visible) {
        el.style.opacity = '0';
        el.style.pointerEvents = 'none';
        return;
      }
      const sx = (_projVec.x * 0.5 + 0.5) * w;
      const sy = (-_projVec.y * 0.5 + 0.5) * h;
      el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -100%)`;
      el.style.opacity = '1';
      el.style.pointerEvents = 'auto';
    }

    function tick() {
      if (disposed) return;

      const now = performance.now();
      const rawDt = Math.min((now - lastTimeMs) / 1000, 0.1);
      lastTimeMs = now;
      animSeconds += rawDt;

      // Rebuild 3D scene if user switched star systems
      const sys = systemRef.current;
      if (sys.id !== activeSystemId) {
        buildSystemScene(sys);
      }

      if (isPlayingRef.current) {
        elapsedDaysRef.current += rawDt * timeScaleRef.current;
      }

      const elapsedDays = elapsedDaysRef.current;

      // Update host star shader & slow brass armillary rotation
      if (starRig) {
        starRig.surfaceMaterial.uniforms.uTime.value = animSeconds;
        starRig.coronaMaterial.uniforms.uTime.value = animSeconds;
        starRig.gimbalOuter.rotation.z = animSeconds * 0.04;
        starRig.gimbalInner.rotation.y = -animSeconds * 0.06;
      }

      if (eclipticGroup) {
        eclipticGroup.visible = showGridRef.current;
      }

      if (asteroidBelt && isPlayingRef.current) {
        asteroidBelt.rotation.y += rawDt * Math.sign(timeScaleRef.current) * 0.004 * Math.min(Math.abs(timeScaleRef.current), 20);
      }

      const focusedId = selectedIdRef.current;
      let focusedOrbitalState: OrbitalState | null = null;

      // Update all planets and moons from Keplerian solver
      for (const rig of planetRigs) {
        if (rig.orbitLine) {
          rig.orbitLine.visible = showOrbitsRef.current;
          const lineMat = rig.orbitLine.material as THREE.LineBasicMaterial;
          const isHighlighted = rig.data.id === focusedId || rig.data.id === hoveredBodyId;
          const baseOp = (rig.orbitLine.userData.baseOpacity as number) ?? 0.34;
          lineMat.opacity = isHighlighted ? 0.92 : baseOp;
        }

        const isFocused = rig.data.id === focusedId;
        const isHovered = rig.data.id === hoveredBodyId;
        // Keep ringed planets completely uncluttered when focused
        rig.selectionRing.visible = isHovered || (isFocused && !rig.data.rings);
        rig.axisGroup.visible = isFocused;

        if (rig.data.orbit) {
          const state = computeOrbitalState(rig.data.orbit, elapsedDays, sys.star.massSolar);
          rig.root.position.set(state.x, state.y, state.z);
          if (isFocused) {
            focusedOrbitalState = state;
          }
        }

        // Axial spin
        if (isPlayingRef.current) {
          const periodHours = rig.data.rotationPeriodHours || 24;
          const spinSign = Math.sign(periodHours);
          const spinRate = Math.min(Math.abs(24 / periodHours) * 0.45, 2.2) * spinSign;
          rig.surfaceMesh.rotation.y += rawDt * spinRate;
          if (rig.cloudMesh) {
            rig.cloudMesh.rotation.y += rawDt * (spinRate * 1.18 + 0.04);
          }
        }

        // Moons
        for (const moon of rig.moons) {
          const ang =
            moon.initialAngleRad + (elapsedDays / Math.max(moon.orbitalPeriodDays, 0.1)) * Math.PI * 2;
          moon.mesh.position.set(Math.cos(ang) * moon.orbitRadius, 0, Math.sin(ang) * moon.orbitRadius);
          moon.mesh.rotation.y = -ang;
        }

        if (rig.selectionRing.visible) {
          rig.selectionRing.rotation.z = animSeconds * 0.4;
        }
      }

      // Compute camera target world position for live orbital tracking
      const trackId = trackingBodyIdRef.current;
      let hasTrackTarget = false;
      if (trackId) {
        if (starRig && starRig.data.id === trackId) {
          _targetWorld.set(0, 0, 0);
          hasTrackTarget = true;
        } else {
          const targetRig = planetRigs.find((r) => r.data.id === trackId);
          if (targetRig) {
            _targetWorld.copy(targetRig.root.position);
            hasTrackTarget = true;
          }
        }
      }

      const trans = transitionRef.current;
      const dampLambda = isSoftwareGl ? 18 : 6.0;
      const k = 1 - Math.exp(-dampLambda * rawDt);

      if (trans.active) {
        if (hasTrackTarget && !trans.isOverview) {
          _desiredLookAt.copy(_targetWorld);
          _desiredCamPos.copy(_targetWorld).add(trans.goalOffset);
        } else {
          _desiredLookAt.copy(trans.goalLookAt);
          _desiredCamPos.copy(trans.goalOffset);
        }
        controls.target.lerp(_desiredLookAt, k);
        camera.position.lerp(_desiredCamPos, k);

        if (camera.position.distanceTo(_desiredCamPos) < 0.08 && controls.target.distanceTo(_desiredLookAt) < 0.06) {
          controls.target.copy(_desiredLookAt);
          camera.position.copy(_desiredCamPos);
          trans.active = false;
        }
        if (hasTrackTarget) {
          _prevTargetWorld.copy(_targetWorld);
          hasPrevTargetRef.current = true;
        }
      } else if (hasTrackTarget) {
        // Carry both camera and target cleanly along with the moving planet
        if (hasPrevTargetRef.current) {
          _deltaMove.copy(_targetWorld).sub(_prevTargetWorld);
          camera.position.add(_deltaMove);
          controls.target.add(_deltaMove);
        }
        _prevTargetWorld.copy(_targetWorld);
        hasPrevTargetRef.current = true;
      }

      controls.update();

      // Render frame
      renderer.render(scene, camera);

      // Update projected 2D DOM labels without touching React state
      const w = container?.clientWidth || window.innerWidth;
      const h = container?.clientHeight || window.innerHeight;
      if (starRig) {
        updateLabelElement(starRig.data.id, starRig.root.position, starRig.data.visualRadius + 1.4, w, h);
      }
      for (const rig of planetRigs) {
        updateLabelElement(rig.data.id, rig.root.position, rig.data.visualRadius + 1.05, w, h);
      }

      // Throttled telemetry snapshot (~8Hz) for live HUD & Orbital Telemetry Card
      if (now - lastTelemetryMs > 125) {
        lastTelemetryMs = now;
        onTelemetryRef.current({
          elapsedDays,
          selectedBodyId: focusedId,
          orbitalState: focusedOrbitalState,
        });
      }

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('resize', onResize);
      controls.removeEventListener('start', onControlsStart);
      controls.dispose();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      disposeObject3D(systemRoot);
      disposeObject3D(starfield);
      envTarget.dispose();
      renderer.dispose();
      if (renderer.domElement.parentElement === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  const allBodies: CelestialBodyData[] = [system.star, ...system.planets];

  if (webglError) {
    return (
      <div className="fixed inset-0 flex items-center justify-center bg-[#050811] text-slate-200 p-6">
        <div className="max-w-md border border-slate-700/70 bg-[#0b111e] rounded-xl p-6 text-center">
          <h2 className="font-display text-xl font-semibold text-white mb-2">3D Viewport Unavailable</h2>
          <p className="text-sm text-slate-400">{webglError}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 overflow-hidden bg-[#050811]">
      {/* Dedicated WebGL canvas container isolated from React sibling HUD */}
      <div
        ref={mountRef}
        data-testid="orrery-canvas-container"
        className="w-full h-full cursor-grab active:cursor-grabbing"
      />

      {/* Lightweight projected 2D body labels (updated via direct DOM transforms) */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden z-10">
        {allBodies.map((body) => {
          const isSelected = selectedBodyId === body.id;
          return (
            <button
              key={body.id}
              ref={(el) => {
                labelElsRef.current[body.id] = el;
              }}
              type="button"
              onClick={() => onSelectBody(body.id)}
              style={{ opacity: 0 }}
              aria-label={`Focus ${body.name}`}
              className={`absolute top-0 left-0 flex items-center gap-1.5 px-2 py-0.5 text-[11px] font-medium tracking-wide whitespace-nowrap transition-colors duration-150 focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#d4a259] ${
                isSelected
                  ? 'text-[#f6d9a0] bg-[rgba(12,18,32,0.88)] border border-[#d4a259]/70 rounded'
                  : 'text-slate-300/90 hover:text-white bg-[rgba(7,11,20,0.62)] border border-slate-700/40 hover:border-slate-400/60 rounded'
              }`}
            >
              <span
                aria-hidden="true"
                className="w-1.5 h-1.5 rounded-full shrink-0"
                style={{ backgroundColor: body.color }}
              />
              <span>{body.name}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
