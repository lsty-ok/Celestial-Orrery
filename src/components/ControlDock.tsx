import {
  ChevronDown,
  ChevronUp,
  Grid,
  Orbit,
  Pause,
  Play,
  RotateCcw,
  Tag,
} from 'lucide-react';
import { STAR_SYSTEMS, type StarSystemData } from '../data/systems';
import { formatTimeScale, sliderToTimeScale, timeScaleToSlider } from '../simulation/kepler';

export interface ControlDockProps {
  system: StarSystemData;
  selectedBodyId: string | null;
  isPlaying: boolean;
  timeScaleDaysPerSec: number;
  showOrbits: boolean;
  showGrid: boolean;
  showLabels: boolean;
  isCollapsed: boolean;
  onSelectSystem: (systemId: string) => void;
  onSelectBody: (bodyId: string | null) => void;
  onTogglePlay: () => void;
  onTimeScaleChange: (daysPerSec: number) => void;
  onToggleOrbits: () => void;
  onToggleGrid: () => void;
  onToggleLabels: () => void;
  onResetView: () => void;
  onToggleCollapsed: () => void;
}

export function ControlDock({
  system,
  selectedBodyId,
  isPlaying,
  timeScaleDaysPerSec,
  showOrbits,
  showGrid,
  showLabels,
  isCollapsed,
  onSelectSystem,
  onSelectBody,
  onTogglePlay,
  onTimeScaleChange,
  onToggleOrbits,
  onToggleGrid,
  onToggleLabels,
  onResetView,
  onToggleCollapsed,
}: ControlDockProps) {
  const sliderPos = timeScaleToSlider(timeScaleDaysPerSec);
  const bodies = [system.star, ...system.planets];

  return (
    <div
      className="fixed bottom-4 left-1/2 -translate-x-1/2 z-30 flex flex-col items-center w-[min(960px,calc(100vw-24px))] pointer-events-none"
    >
      {/* Collapse / Expand toggle tab attached to top edge of dock */}
      <button
        type="button"
        onClick={onToggleCollapsed}
        aria-expanded={!isCollapsed}
        aria-label={isCollapsed ? 'Show Controls' : 'Hide Controls'}
        className="pointer-events-auto flex items-center gap-1.5 px-3 py-1 rounded-t-lg border border-b-0 border-slate-700/70 bg-[rgba(9,14,26,0.92)] text-[11px] font-medium text-slate-300 hover:text-white transition-colors whitespace-nowrap shrink-0 focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#d4a259]"
      >
        {isCollapsed ? (
          <>
            <ChevronUp className="w-3.5 h-3.5" />
            <span>Show Controls</span>
          </>
        ) : (
          <>
            <ChevronDown className="w-3.5 h-3.5" />
            <span>Hide Controls</span>
          </>
        )}
      </button>

      {/* Main horizontal dock */}
      {!isCollapsed && (
        <div className="pointer-events-auto w-full rounded-xl border border-slate-700/70 bg-[rgba(9,14,26,0.92)] shadow-2xl px-3 py-2.5 space-y-2">
          {/* Row 1: Systems · Time-Scale Playback · View Toggles */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            {/* System Switcher */}
            <div
              role="group"
              aria-label="Star system selector"
              className="flex items-center gap-0.5 p-0.5 rounded-lg bg-slate-900/90 border border-slate-800 shrink-0"
            >
              {STAR_SYSTEMS.map((s) => {
                const active = s.id === system.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => onSelectSystem(s.id)}
                    aria-pressed={active}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#d4a259] ${
                      active
                        ? 'bg-[#d4a259]/20 text-[#f3cf8e] border border-[#d4a259]/45'
                        : 'text-slate-400 hover:text-slate-100 border border-transparent'
                    }`}
                  >
                    {s.name}
                  </button>
                );
              })}
            </div>

            {/* Playback Controls & Log Time-Scale Slider */}
            <div className="flex items-center gap-2 min-w-[200px] flex-1 max-w-[340px]">
              <button
                type="button"
                onClick={onTogglePlay}
                aria-label={isPlaying ? 'Pause simulation' : 'Play simulation'}
                className="p-1.5 rounded-md border border-slate-700/80 bg-slate-900/90 text-slate-100 hover:border-[#d4a259]/60 hover:text-[#f3cf8e] transition-colors shrink-0 focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#d4a259]"
              >
                {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              </button>

              <label htmlFor="time-scale-slider" className="sr-only">
                Orbital time scale speed
              </label>
              <input
                id="time-scale-slider"
                type="range"
                min={-1}
                max={1}
                step={0.01}
                value={sliderPos}
                onChange={(e) => onTimeScaleChange(sliderToTimeScale(parseFloat(e.target.value)))}
                className="orrery-slider flex-1 min-w-[90px]"
              />

              <span
                data-testid="time-scale-readout"
                className="font-mono tabular-nums text-[11px] text-slate-200 w-[68px] text-right whitespace-nowrap shrink-0"
              >
                {isPlaying ? formatTimeScale(timeScaleDaysPerSec) : 'Paused'}
              </span>
            </div>

            {/* Layer & Camera Toggles */}
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={onToggleOrbits}
                aria-pressed={showOrbits}
                title="Toggle orbital paths"
                className={`flex items-center gap-1 px-2 py-1 text-xs rounded-md border transition-colors whitespace-nowrap shrink-0 focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#d4a259] ${
                  showOrbits
                    ? 'border-[#d4a259]/45 bg-[#d4a259]/12 text-[#f3cf8e]'
                    : 'border-slate-800 bg-slate-900/80 text-slate-400 hover:text-slate-100'
                }`}
              >
                <Orbit className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Orbits</span>
              </button>

              <button
                type="button"
                onClick={onToggleGrid}
                aria-pressed={showGrid}
                title="Toggle ecliptic rings and habitable zone"
                className={`flex items-center gap-1 px-2 py-1 text-xs rounded-md border transition-colors whitespace-nowrap shrink-0 focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#d4a259] ${
                  showGrid
                    ? 'border-[#d4a259]/45 bg-[#d4a259]/12 text-[#f3cf8e]'
                    : 'border-slate-800 bg-slate-900/80 text-slate-400 hover:text-slate-100'
                }`}
              >
                <Grid className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Grid</span>
              </button>

              <button
                type="button"
                onClick={onToggleLabels}
                aria-pressed={showLabels}
                title="Toggle body labels"
                className={`flex items-center gap-1 px-2 py-1 text-xs rounded-md border transition-colors whitespace-nowrap shrink-0 focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#d4a259] ${
                  showLabels
                    ? 'border-[#d4a259]/45 bg-[#d4a259]/12 text-[#f3cf8e]'
                    : 'border-slate-800 bg-slate-900/80 text-slate-400 hover:text-slate-100'
                }`}
              >
                <Tag className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Labels</span>
              </button>

              <button
                type="button"
                onClick={onResetView}
                title="Reset view and epoch (R)"
                aria-label="Reset view"
                className="flex items-center gap-1 px-2 py-1 text-xs rounded-md border border-slate-800 bg-slate-900/80 text-slate-300 hover:text-white hover:border-slate-600 transition-colors whitespace-nowrap shrink-0 focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#d4a259]"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Reset</span>
              </button>
            </div>
          </div>

          {/* Row 2: Celestial Body Quick-Focus Strip */}
          <div className="flex items-center gap-1 overflow-x-auto pt-1.5 border-t border-slate-800/80 orrery-scroll">
            <button
              type="button"
              onClick={() => onSelectBody(null)}
              aria-pressed={selectedBodyId === null}
              className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#d4a259] ${
                selectedBodyId === null
                  ? 'bg-slate-800 text-white'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/50'
              }`}
            >
              Overview
            </button>
            {bodies.map((b) => {
              const active = selectedBodyId === b.id;
              return (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => onSelectBody(b.id)}
                  aria-pressed={active}
                  className={`flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#d4a259] ${
                    active
                      ? 'bg-[#d4a259]/20 text-[#f3cf8e] border border-[#d4a259]/45'
                      : 'text-slate-300 hover:text-white hover:bg-slate-800/55 border border-transparent'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: b.color }}
                  />
                  <span>{b.name}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
