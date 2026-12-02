import { useEffect, useState } from 'react';
import { lessCadEngine } from '../../lesscad/engine';
import {
  type AreaUnit,
  computeAngleDegrees,
  computeDistance,
  computePolygonAreaAndPerimeter,
  formatAreaInUnit,
  formatLength,
  type MeasurementRecord,
  type WorldPoint2D,
} from '../../lesscad/measurements';
import type { SnapPoint } from '../../lesscad/spatialCad';
import type { CadTheme } from '../../lesscad/types';

export type ActiveMeasureTool =
  | 'pan'
  | 'distance'
  | 'area'
  | 'angle'
  | 'radius'
  | 'length'
  | 'coordinate'
  | 'inspect';

interface MeasurementOverlayProps {
  theme: CadTheme;
  activeTool: ActiveMeasureTool;
  measurements: MeasurementRecord[];
  draftPoints: WorldPoint2D[];
  hoverWorld: WorldPoint2D | null;
  activeSnap: SnapPoint | null;
  areaUnit: AreaUnit;
  insunits: number;
  selectedMeasurementId: string | null;
  onSelectMeasurement: (id: string) => void;
}

const SNAP_LABELS: Record<SnapPoint['kind'], string> = {
  endpoint: 'Punto final',
  midpoint: 'Punto medio',
  center: 'Centro',
  intersection: 'Intersección',
};

export function MeasurementOverlay({
  theme,
  activeTool,
  measurements,
  draftPoints,
  hoverWorld,
  activeSnap,
  areaUnit,
  insunits,
  selectedMeasurementId,
  onSelectMeasurement,
}: MeasurementOverlayProps) {
  const [, setTick] = useState(0);

  // Re-project SVG overlay seamlessly while camera moves when measurements or tools are active
  useEffect(() => {
    const hasVisible = measurements.some((m) => m.visible);
    if (!hasVisible && activeTool === 'pan' && draftPoints.length === 0 && !activeSnap) {
      return;
    }
    let raf = 0;
    let frame = 0;
    const loop = () => {
      frame++;
      if (frame % 2 === 0) {
        setTick((t) => (t + 1) % 100000);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [measurements, activeTool, draftPoints.length, activeSnap]);

  const toScreen = (pt: WorldPoint2D) => lessCadEngine.worldToScreen(pt.x, pt.y);

  const isDark = theme === 'dark';
  const strokeMain = isDark ? '#60A5FA' : '#1D4ED8';
  const strokeAccent = '#0D9488';
  const labelBg = isDark ? 'rgba(15, 23, 42, 0.92)' : 'rgba(255, 255, 255, 0.95)';
  const labelText = isDark ? '#F8FAFC' : '#0F172A';
  const labelBorder = isDark ? 'rgba(96,165,250,0.45)' : 'rgba(29,78,216,0.35)';

  return (
    <svg
      className="pointer-events-none fixed inset-0 z-20 h-full w-full overflow-visible"
      aria-hidden="true"
    >
      {/* Saved Visible Measurements */}
      {measurements
        .filter((m) => m.visible)
        .map((m) => {
          const isSelected = m.id === selectedMeasurementId;
          const color = isSelected ? '#F59E0B' : strokeMain;

          if (m.kind === 'distance' && m.points.length >= 2) {
            const p1 = toScreen(m.points[0]);
            const p2 = toScreen(m.points[1]);
            if (!p1 || !p2) return null;
            const mx = (p1.x + p2.x) / 2;
            const my = (p1.y + p2.y) / 2;
            return (
              <g
                key={m.id}
                className="pointer-events-auto cursor-pointer"
                onClick={() => onSelectMeasurement(m.id)}
              >
                <line
                  x1={p1.x}
                  y1={p1.y}
                  x2={p2.x}
                  y2={p2.y}
                  stroke={color}
                  strokeWidth={isSelected ? 2.8 : 2}
                />
                <circle cx={p1.x} cy={p1.y} r={4} fill={color} />
                <circle cx={p2.x} cy={p2.y} r={4} fill={color} />
                <g transform={`translate(${mx}, ${my - 14})`}>
                  <rect
                    x={-54}
                    y={-12}
                    width={108}
                    height={22}
                    rx={6}
                    fill={labelBg}
                    stroke={labelBorder}
                  />
                  <text
                    textAnchor="middle"
                    dominantBaseline="central"
                    fill={labelText}
                    fontSize={11}
                    fontWeight={700}
                    fontFamily="var(--font-mono)"
                  >
                    {formatLength(m.primaryValue, insunits)}
                  </text>
                </g>
              </g>
            );
          }

          if (m.kind === 'area' && m.points.length >= 3) {
            const screenPts = m.points.map(toScreen).filter(Boolean) as Array<{
              x: number;
              y: number;
            }>;
            if (screenPts.length < 3) return null;
            const ptsAttr = screenPts.map((p) => `${p.x},${p.y}`).join(' ');
            const cx = screenPts.reduce((s, p) => s + p.x, 0) / screenPts.length;
            const cy = screenPts.reduce((s, p) => s + p.y, 0) / screenPts.length;
            return (
              <g
                key={m.id}
                className="pointer-events-auto cursor-pointer"
                onClick={() => onSelectMeasurement(m.id)}
              >
                <polygon
                  points={ptsAttr}
                  fill={isSelected ? 'rgba(245,158,11,0.22)' : 'rgba(37,99,235,0.16)'}
                  stroke={color}
                  strokeWidth={2}
                />
                {screenPts.map((p, idx) => (
                  <circle key={idx} cx={p.x} cy={p.y} r={3.5} fill={color} />
                ))}
                <g transform={`translate(${cx}, ${cy})`}>
                  <rect
                    x={-72}
                    y={-18}
                    width={144}
                    height={36}
                    rx={8}
                    fill={labelBg}
                    stroke={labelBorder}
                  />
                  <text
                    y={-5}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fill={labelText}
                    fontSize={11}
                    fontWeight={700}
                    fontFamily="var(--font-mono)"
                  >
                    {formatAreaInUnit(m.primaryValue, insunits, areaUnit)}
                  </text>
                  {m.secondaryValue !== undefined && (
                    <text
                      y={9}
                      textAnchor="middle"
                      dominantBaseline="central"
                      fill={isDark ? '#94A3B8' : '#475569'}
                      fontSize={9.5}
                      fontWeight={600}
                      fontFamily="var(--font-mono)"
                    >
                      P: {formatLength(m.secondaryValue, insunits)}
                    </text>
                  )}
                </g>
              </g>
            );
          }

          if (m.kind === 'angle' && m.points.length >= 3) {
            const pA = toScreen(m.points[0]);
            const pV = toScreen(m.points[1]);
            const pB = toScreen(m.points[2]);
            if (!pA || !pV || !pB) return null;
            return (
              <g
                key={m.id}
                className="pointer-events-auto cursor-pointer"
                onClick={() => onSelectMeasurement(m.id)}
              >
                <line x1={pV.x} y1={pV.y} x2={pA.x} y2={pA.y} stroke={color} strokeWidth={2} />
                <line x1={pV.x} y1={pV.y} x2={pB.x} y2={pB.y} stroke={color} strokeWidth={2} />
                <circle cx={pV.x} cy={pV.y} r={4.5} fill={strokeAccent} />
                <g transform={`translate(${pV.x}, ${pV.y - 20})`}>
                  <rect
                    x={-36}
                    y={-11}
                    width={72}
                    height={22}
                    rx={6}
                    fill={labelBg}
                    stroke={labelBorder}
                  />
                  <text
                    textAnchor="middle"
                    dominantBaseline="central"
                    fill={labelText}
                    fontSize={11}
                    fontWeight={700}
                    fontFamily="var(--font-mono)"
                  >
                    {m.primaryValue.toFixed(1)}°
                  </text>
                </g>
              </g>
            );
          }

          if ((m.kind === 'radius' || m.kind === 'coordinate' || m.kind === 'length') && m.points[0]) {
            const p = toScreen(m.points[0]);
            if (!p) return null;
            const c = m.center ? toScreen(m.center) : null;
            return (
              <g
                key={m.id}
                className="pointer-events-auto cursor-pointer"
                onClick={() => onSelectMeasurement(m.id)}
              >
                {c && (
                  <>
                    <line
                      x1={c.x}
                      y1={c.y}
                      x2={p.x}
                      y2={p.y}
                      stroke={strokeAccent}
                      strokeWidth={1.8}
                      strokeDasharray="4 3"
                    />
                    <circle cx={c.x} cy={c.y} r={3.5} fill={strokeAccent} />
                  </>
                )}
                <circle cx={p.x} cy={p.y} r={4.5} fill={color} />
                <g transform={`translate(${p.x}, ${p.y - 18})`}>
                  <rect
                    x={-68}
                    y={-11}
                    width={136}
                    height={22}
                    rx={6}
                    fill={labelBg}
                    stroke={labelBorder}
                  />
                  <text
                    textAnchor="middle"
                    dominantBaseline="central"
                    fill={labelText}
                    fontSize={10.5}
                    fontWeight={700}
                    fontFamily="var(--font-mono)"
                  >
                    {m.label}
                  </text>
                </g>
              </g>
            );
          }

          return null;
        })}

      {/* Live Draft Preview */}
      {draftPoints.length > 0 && (() => {
        const screenDraft = draftPoints.map(toScreen).filter(Boolean) as Array<{
          x: number;
          y: number;
        }>;
        const hoverTarget = activeSnap ?? hoverWorld;
        const screenHover = hoverTarget ? toScreen(hoverTarget) : null;

        if (activeTool === 'area' && screenDraft.length >= 1) {
          const allPts = screenHover ? [...screenDraft, screenHover] : screenDraft;
          const polyPts = allPts.map((p) => `${p.x},${p.y}`).join(' ');
          const worldPts = hoverTarget ? [...draftPoints, hoverTarget] : draftPoints;
          const { area } = computePolygonAreaAndPerimeter(worldPts);
          return (
            <g>
              {allPts.length >= 3 && (
                <polygon
                  points={polyPts}
                  fill="rgba(13,148,136,0.14)"
                  stroke={strokeAccent}
                  strokeWidth={2}
                  strokeDasharray="5 4"
                />
              )}
              {allPts.length === 2 && (
                <line
                  x1={allPts[0].x}
                  y1={allPts[0].y}
                  x2={allPts[1].x}
                  y2={allPts[1].y}
                  stroke={strokeAccent}
                  strokeWidth={2}
                  strokeDasharray="5 4"
                />
              )}
              {screenDraft.map((p, i) => (
                <circle key={i} cx={p.x} cy={p.y} r={4.5} fill={strokeAccent} />
              ))}
              {screenHover && area > 0 && (
                <g transform={`translate(${screenHover.x}, ${screenHover.y - 26})`}>
                  <rect
                    x={-64}
                    y={-12}
                    width={128}
                    height={22}
                    rx={6}
                    fill={labelBg}
                    stroke={strokeAccent}
                  />
                  <text
                    textAnchor="middle"
                    dominantBaseline="central"
                    fill={labelText}
                    fontSize={10.5}
                    fontWeight={700}
                    fontFamily="var(--font-mono)"
                  >
                    {formatAreaInUnit(area, insunits, areaUnit)}
                  </text>
                </g>
              )}
            </g>
          );
        }

        if (activeTool === 'distance' && screenDraft.length === 1 && screenHover && hoverTarget) {
          const d = computeDistance(draftPoints[0], hoverTarget).distance;
          return (
            <g>
              <line
                x1={screenDraft[0].x}
                y1={screenDraft[0].y}
                x2={screenHover.x}
                y2={screenHover.y}
                stroke={strokeAccent}
                strokeWidth={2}
                strokeDasharray="5 4"
              />
              <circle cx={screenDraft[0].x} cy={screenDraft[0].y} r={4.5} fill={strokeAccent} />
              <g transform={`translate(${screenHover.x}, ${screenHover.y - 26})`}>
                <rect
                  x={-54}
                  y={-11}
                  width={108}
                  height={22}
                  rx={6}
                  fill={labelBg}
                  stroke={strokeAccent}
                />
                <text
                  textAnchor="middle"
                  dominantBaseline="central"
                  fill={labelText}
                  fontSize={11}
                  fontWeight={700}
                  fontFamily="var(--font-mono)"
                >
                  {formatLength(d, insunits)}
                </text>
              </g>
            </g>
          );
        }

        if (activeTool === 'angle' && screenDraft.length >= 1) {
          const allPts = screenHover ? [...screenDraft, screenHover] : screenDraft;
          const deg =
            draftPoints.length === 2 && hoverTarget
              ? computeAngleDegrees(draftPoints[0], draftPoints[1], hoverTarget)
              : null;
          return (
            <g>
              {allPts.length >= 2 && (
                <polyline
                  points={allPts.map((p) => `${p.x},${p.y}`).join(' ')}
                  fill="none"
                  stroke={strokeAccent}
                  strokeWidth={2}
                  strokeDasharray="5 4"
                />
              )}
              {screenDraft.map((p, i) => (
                <circle key={i} cx={p.x} cy={p.y} r={4.5} fill={strokeAccent} />
              ))}
              {screenHover && deg !== null && (
                <g transform={`translate(${screenHover.x}, ${screenHover.y - 26})`}>
                  <rect
                    x={-36}
                    y={-11}
                    width={72}
                    height={22}
                    rx={6}
                    fill={labelBg}
                    stroke={strokeAccent}
                  />
                  <text
                    textAnchor="middle"
                    dominantBaseline="central"
                    fill={labelText}
                    fontSize={11}
                    fontWeight={700}
                    fontFamily="var(--font-mono)"
                  >
                    {deg.toFixed(1)}°
                  </text>
                </g>
              )}
            </g>
          );
        }

        return null;
      })()}

      {/* High-Contrast Precision Reticle (always visible when measuring/inspecting) */}
      {activeTool !== 'pan' && (activeSnap || hoverWorld) && (() => {
        const target = activeSnap ?? hoverWorld!;
        const s = toScreen(target);
        if (!s) return null;
        return (
          <g transform={`translate(${s.x}, ${s.y})`}>
            {/* High-contrast halo so reticle is visible on both light paper and dark slate */}
            <line x1={-16} y1={0} x2={-5} y2={0} stroke={isDark ? '#0B0F19' : '#FFFFFF'} strokeWidth={3.5} />
            <line x1={5} y1={0} x2={16} y2={0} stroke={isDark ? '#0B0F19' : '#FFFFFF'} strokeWidth={3.5} />
            <line x1={0} y1={-16} x2={0} y2={-5} stroke={isDark ? '#0B0F19' : '#FFFFFF'} strokeWidth={3.5} />
            <line x1={0} y1={5} x2={0} y2={16} stroke={isDark ? '#0B0F19' : '#FFFFFF'} strokeWidth={3.5} />

            <line x1={-15} y1={0} x2={-5} y2={0} stroke={strokeMain} strokeWidth={1.8} />
            <line x1={5} y1={0} x2={15} y2={0} stroke={strokeMain} strokeWidth={1.8} />
            <line x1={0} y1={-15} x2={0} y2={-5} stroke={strokeMain} strokeWidth={1.8} />
            <line x1={0} y1={5} x2={0} y2={15} stroke={strokeMain} strokeWidth={1.8} />
            <circle cx={0} cy={0} r={3.2} fill="none" stroke={strokeMain} strokeWidth={1.6} />
          </g>
        );
      })()}

      {/* Object Snap Marker */}
      {activeSnap && (() => {
        const s = toScreen(activeSnap);
        if (!s) return null;
        return (
          <g transform={`translate(${s.x}, ${s.y})`}>
            {activeSnap.kind === 'endpoint' && (
              <rect
                x={-6}
                y={-6}
                width={12}
                height={12}
                fill="none"
                stroke="#10B981"
                strokeWidth={2.2}
              />
            )}
            {activeSnap.kind === 'midpoint' && (
              <polygon
                points="0,-7 6.5,5 -6.5,5"
                fill="none"
                stroke="#10B981"
                strokeWidth={2.2}
              />
            )}
            {activeSnap.kind === 'center' && (
              <circle
                cx={0}
                cy={0}
                r={6.5}
                fill="none"
                stroke="#10B981"
                strokeWidth={2.2}
              />
            )}
            {activeSnap.kind === 'intersection' && (
              <>
                <line x1={-6} y1={-6} x2={6} y2={6} stroke="#10B981" strokeWidth={2.2} />
                <line x1={6} y1={-6} x2={-6} y2={6} stroke="#10B981" strokeWidth={2.2} />
              </>
            )}
            <g transform="translate(14, -14)">
              <rect
                x={0}
                y={-10}
                width={86}
                height={18}
                rx={4}
                fill="rgba(6, 78, 59, 0.92)"
              />
              <text
                x={43}
                y={-1}
                textAnchor="middle"
                dominantBaseline="central"
                fill="#ECFDF5"
                fontSize={9.5}
                fontWeight={700}
              >
                {SNAP_LABELS[activeSnap.kind]}
              </text>
            </g>
          </g>
        );
      })()}
    </svg>
  );
}
