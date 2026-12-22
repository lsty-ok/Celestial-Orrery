import { useCallback, useEffect, useMemo, useState } from 'react';
import { ControlDock } from './components/ControlDock';
import { OrreryCanvas, type LiveTelemetrySnapshot } from './components/OrreryCanvas';
import { TelemetryCard } from './components/TelemetryCard';
import { getSystemById, type CelestialBodyData } from './data/systems';
import { formatEpochDate, type OrbitalState } from './simulation/kepler';

const BASE_EPOCH_MS = Date.UTC(2026, 11, 21);

export default function App() {
  const [systemId, setSystemId] = useState<string>('sol');
  const [selectedBodyId, setSelectedBodyId] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState<boolean>(true);
  const [timeScaleDaysPerSec, setTimeScaleDaysPerSec] = useState<number>(10);
  const [showOrbits, setShowOrbits] = useState<boolean>(true);
  const [showGrid, setShowGrid] = useState<boolean>(true);
  const [showLabels, setShowLabels] = useState<boolean>(true);
  const [isDockCollapsed, setIsDockCollapsed] = useState<boolean>(false);
  const [resetSignal, setResetSignal] = useState<number>(0);

  const [elapsedDays, setElapsedDays] = useState<number>(0);
  const [liveOrbitalState, setLiveOrbitalState] = useState<OrbitalState | null>(null);

  const system = useMemo(() => getSystemById(systemId), [systemId]);
  const allBodies = useMemo<CelestialBodyData[]>(
    () => [system.star, ...system.planets],
    [system],
  );

  const selectedBody = useMemo(
    () => (selectedBodyId ? allBodies.find((b) => b.id === selectedBodyId) ?? null : null),
    [allBodies, selectedBodyId],
  );

  const handleSelectSystem = useCallback((nextId: string) => {
    const nextSys = getSystemById(nextId);
    setSystemId(nextSys.id);
    setSelectedBodyId(null);
    setLiveOrbitalState(null);
    setElapsedDays(0);
    setTimeScaleDaysPerSec(nextSys.defaultTimeScale);
    setIsPlaying(true);
  }, []);

  const handleSelectBody = useCallback((bodyId: string | null) => {
    setSelectedBodyId(bodyId);
    if (!bodyId) {
      setLiveOrbitalState(null);
    }
  }, []);

  const handleCycleBody = useCallback(
    (delta: number) => {
      if (allBodies.length === 0) return;
      if (!selectedBodyId) {
        setSelectedBodyId(delta > 0 ? allBodies[0].id : allBodies[allBodies.length - 1].id);
        return;
      }
      const idx = allBodies.findIndex((b) => b.id === selectedBodyId);
      const nextIdx = (idx + delta + allBodies.length) % allBodies.length;
      setSelectedBodyId(allBodies[nextIdx].id);
    },
    [allBodies, selectedBodyId],
  );

  const handleResetView = useCallback(() => {
    setSelectedBodyId(null);
    setLiveOrbitalState(null);
    setElapsedDays(0);
    setTimeScaleDaysPerSec(system.defaultTimeScale);
    setIsPlaying(true);
    setResetSignal((n) => n + 1);
  }, [system.defaultTimeScale]);

  const handleTimeScaleChange = useCallback((daysPerSec: number) => {
    setTimeScaleDaysPerSec(daysPerSec);
    if (Math.abs(daysPerSec) >= 0.01) {
      setIsPlaying(true);
    }
  }, []);

  const handleTelemetryTick = useCallback((snapshot: LiveTelemetrySnapshot) => {
    setElapsedDays(snapshot.elapsedDays);
    setLiveOrbitalState(snapshot.orbitalState);
  }, []);

  // Keyboard shortcuts for fast observatory navigation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        if (e.key !== 'Escape') return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        setIsPlaying((prev) => !prev);
      } else if (e.key === 'h' || e.key === 'H') {
        setIsDockCollapsed((prev) => !prev);
      } else if (e.key === 'r' || e.key === 'R') {
        handleResetView();
      } else if (e.key === 'Escape') {
        setSelectedBodyId(null);
        setLiveOrbitalState(null);
      } else if (e.key === 'ArrowRight') {
        handleCycleBody(1);
      } else if (e.key === 'ArrowLeft') {
        handleCycleBody(-1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleCycleBody, handleResetView]);

  const epochLabel = formatEpochDate(BASE_EPOCH_MS, elapsedDays);

  return (
    <main
      data-system={system.id}
      data-focused={selectedBodyId ?? 'overview'}
      className="relative w-screen h-screen overflow-hidden bg-[#050811] select-none"
    >
      {/* Full-bleed 3D WebGL Orrery */}
      <OrreryCanvas
        system={system}
        selectedBodyId={selectedBodyId}
        isPlaying={isPlaying}
        timeScaleDaysPerSec={timeScaleDaysPerSec}
        showOrbits={showOrbits}
        showGrid={showGrid}
        showLabels={showLabels}
        resetSignal={resetSignal}
        onSelectBody={handleSelectBody}
        onTelemetryTick={handleTelemetryTick}
      />

      {/* Minimal Top-Left Observatory Header */}
      <header className="pointer-events-none fixed top-4 left-4 z-20 max-w-[min(360px,calc(100vw-32px))]">
        <h1 className="font-display text-lg font-semibold tracking-tight text-white leading-tight">
          Celestial Orrery
        </h1>
        <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-300/90">
          <span>{system.name}</span>
          <span aria-hidden="true" className="text-slate-500">·</span>
          <span data-testid="epoch-date" className="font-mono tabular-nums text-slate-200">
            {epochLabel}
          </span>
        </p>
      </header>

      {/* Top-Right Orbital Telemetry Card (when a body is focused) */}
      {selectedBody && (
        <TelemetryCard
          systemName={system.name}
          body={selectedBody}
          orbitalState={liveOrbitalState}
          onPrev={() => handleCycleBody(-1)}
          onNext={() => handleCycleBody(1)}
          onClose={() => handleSelectBody(null)}
        />
      )}

      {/* Unified Collapsible Bottom Control Dock */}
      <ControlDock
        system={system}
        selectedBodyId={selectedBodyId}
        isPlaying={isPlaying}
        timeScaleDaysPerSec={timeScaleDaysPerSec}
        showOrbits={showOrbits}
        showGrid={showGrid}
        showLabels={showLabels}
        isCollapsed={isDockCollapsed}
        onSelectSystem={handleSelectSystem}
        onSelectBody={handleSelectBody}
        onTogglePlay={() => setIsPlaying((p) => !p)}
        onTimeScaleChange={handleTimeScaleChange}
        onToggleOrbits={() => setShowOrbits((o) => !o)}
        onToggleGrid={() => setShowGrid((g) => !g)}
        onToggleLabels={() => setShowLabels((l) => !l)}
        onResetView={handleResetView}
        onToggleCollapsed={() => setIsDockCollapsed((c) => !c)}
      />
    </main>
  );
}
