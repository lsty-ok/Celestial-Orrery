import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import type { CelestialBodyData, StarSpec } from '../data/systems';
import type { OrbitalState } from '../simulation/kepler';

export interface TelemetryCardProps {
  systemName: string;
  body: CelestialBodyData;
  orbitalState: OrbitalState | null;
  onPrev: () => void;
  onNext: () => void;
  onClose: () => void;
}

function formatTempC(tempK: number): string {
  const c = Math.round(tempK - 273.15);
  return `${c > 0 ? '+' : ''}${c} °C`;
}

function formatAU(au: number): string {
  if (au < 0.1) return au.toFixed(4);
  if (au < 2) return au.toFixed(3);
  return au.toFixed(2);
}

function formatPeriod(days: number): string {
  if (days >= 730) return `${(days / 365.25).toFixed(2)} yr`;
  if (days >= 100) return `${days.toFixed(1)} d`;
  return `${days.toFixed(2)} d`;
}

export function TelemetryCard({
  systemName,
  body,
  orbitalState,
  onPrev,
  onNext,
  onClose,
}: TelemetryCardProps) {
  const isStar = body.kind === 'star';
  const star = isStar ? (body as StarSpec) : null;

  return (
    <aside
      aria-label={`${body.name} orbital telemetry`}
      data-testid="telemetry-card"
      className="fixed top-4 right-4 z-30 w-[min(316px,calc(100vw-32px))] max-h-[calc(100vh-148px)] overflow-y-auto orrery-scroll rounded-xl border border-slate-700/70 bg-[rgba(9,14,26,0.96)] text-slate-100 shadow-2xl"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2 px-4 pt-3.5 pb-2.5 border-b border-slate-800/90">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
            <span>{systemName}</span>
            <span aria-hidden="true">·</span>
            <span className="truncate">{body.classification}</span>
          </div>
          <div className="flex items-center gap-2 mt-0.5">
            <span
              aria-hidden="true"
              className="w-2.5 h-2.5 rounded-full shrink-0 border border-white/25"
              style={{ backgroundColor: body.color }}
            />
            <h2 className="font-display text-lg font-semibold leading-tight text-white truncate">
              {body.name}
            </h2>
          </div>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={onPrev}
            aria-label="Previous celestial body"
            className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-slate-800/80 transition-colors focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#d4a259]"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onNext}
            aria-label="Next celestial body"
            className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-slate-800/80 transition-colors focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#d4a259]"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Release focus and close telemetry card"
            className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-slate-800/80 transition-colors focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#d4a259]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="p-4 space-y-3.5">
        {/* Live Orbital Telemetry */}
        {!isStar && body.orbit && (
          <div className="space-y-2.5">
            <div className="grid grid-cols-3 gap-2">
              <div>
                <div className="text-[11px] text-slate-400">Velocity</div>
                <div className="font-mono tabular-nums text-[15px] font-semibold text-white mt-0.5">
                  {orbitalState ? orbitalState.orbitalVelocityKmS.toFixed(2) : '—'}
                  <span className="text-[10px] font-normal text-slate-400 ml-1">km/s</span>
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">Range</div>
                <div className="font-mono tabular-nums text-[15px] font-semibold text-white mt-0.5">
                  {orbitalState ? formatAU(orbitalState.distanceAU) : formatAU(body.orbit.semiMajorAxisAU)}
                  <span className="text-[10px] font-normal text-slate-400 ml-1">AU</span>
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">Anomaly</div>
                <div className="font-mono tabular-nums text-[15px] font-semibold text-white mt-0.5">
                  {orbitalState ? orbitalState.trueAnomalyDeg.toFixed(1) : '0.0'}
                  <span className="text-[10px] font-normal text-slate-400 ml-0.5">°</span>
                </div>
              </div>
            </div>

            {/* Orbital Phase Progress */}
            <div>
              <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1">
                <span>Orbit phase</span>
                <span className="font-mono tabular-nums text-slate-300">
                  {orbitalState ? `${Math.round(orbitalState.progress * 100)}%` : '0%'}
                </span>
              </div>
              <div className="h-1 w-full bg-slate-800 rounded-full overflow-hidden">
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${orbitalState ? Math.max(2, orbitalState.progress * 100) : 2}%`,
                    backgroundColor: body.inHabitableZone ? '#2fb58e' : '#d4a259',
                  }}
                />
              </div>
            </div>
          </div>
        )}

        {/* Star key telemetry */}
        {star && (
          <div className="grid grid-cols-3 gap-2">
            <div>
              <div className="text-[11px] text-slate-400">Spectral</div>
              <div className="font-mono text-[15px] font-semibold text-[#f3cf8e] mt-0.5">
                {star.spectralType}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-400">Luminosity</div>
              <div className="font-mono tabular-nums text-[15px] font-semibold text-white mt-0.5">
                {star.luminositySolar >= 0.01
                  ? star.luminositySolar.toFixed(3)
                  : star.luminositySolar.toExponential(1)}
                <span className="text-[10px] font-normal text-slate-400 ml-1">L☉</span>
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-400">Distance</div>
              <div className="font-mono tabular-nums text-[13px] font-semibold text-white mt-1">
                {star.distanceFromEarthLy}
              </div>
            </div>
          </div>
        )}

        {/* Divider */}
        <div className="border-t border-slate-800/90" />

        {/* Orbital & Physical Properties Table */}
        <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
          {body.orbit && (
            <>
              <div>
                <dt className="text-slate-400">Period</dt>
                <dd className="font-mono tabular-nums text-slate-100 mt-0.5">
                  {formatPeriod(body.orbit.orbitalPeriodDays)}
                </dd>
              </div>
              <div>
                <dt className="text-slate-400">Eccentricity</dt>
                <dd className="font-mono tabular-nums text-slate-100 mt-0.5">
                  {body.orbit.eccentricity.toFixed(4)}
                </dd>
              </div>
              <div>
                <dt className="text-slate-400">Inclination</dt>
                <dd className="font-mono tabular-nums text-slate-100 mt-0.5">
                  {body.orbit.inclinationDeg.toFixed(2)}°
                </dd>
              </div>
            </>
          )}
          <div>
            <dt className="text-slate-400">Mean Temp</dt>
            <dd className="font-mono tabular-nums text-slate-100 mt-0.5">
              {body.meanTempK} K · {formatTempC(body.meanTempK)}
            </dd>
          </div>
          <div>
            <dt className="text-slate-400">Radius</dt>
            <dd className="font-mono tabular-nums text-slate-100 mt-0.5">{body.radiusLabel}</dd>
          </div>
          <div>
            <dt className="text-slate-400">Mass</dt>
            <dd className="font-mono tabular-nums text-slate-100 mt-0.5">{body.massLabel}</dd>
          </div>
          <div>
            <dt className="text-slate-400">Axial Tilt</dt>
            <dd className="font-mono tabular-nums text-slate-100 mt-0.5">
              {body.axialTiltDeg.toFixed(1)}°
            </dd>
          </div>
          {!isStar && (
            <div>
              <dt className="text-slate-400">Moons · Gravity</dt>
              <dd className="font-mono tabular-nums text-slate-100 mt-0.5">
                {body.moonsCount} · {body.gravityG.toFixed(2)} g
              </dd>
            </div>
          )}
        </dl>

        {body.inHabitableZone && (
          <div className="text-[11px] text-[#5ce1b8] pt-1">
            Within conservative habitable zone
          </div>
        )}

        <p className="text-[12px] leading-relaxed text-slate-300/90 pt-1 border-t border-slate-800/90">
          {body.summary}
        </p>
      </div>
    </aside>
  );
}
