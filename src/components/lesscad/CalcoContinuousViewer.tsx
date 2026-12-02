import { useEffect, useRef, useState } from 'react';
import type { AcDbDatabase } from '@mlightcad/data-model';
import { Maximize2, Sparkles } from 'lucide-react';
import { getCalcoSheetScene } from '../../lesscad/calcoHierarchy';
import {
  type CalcoCategory,
  type CalcoSceneData,
  computePixelsPerDrawingUnit,
} from '../../lesscad/calcoModel';
import { CalcoLightTableRenderer } from '../../lesscad/calcoRenderer';
import type { ExerciseSheet } from '../../lesscad/types';

interface CalcoContinuousViewerProps {
  db: AcDbDatabase | null;
  sheets: ExerciseSheet[];
  activeSheetIdx: number;
  isLocked: boolean;
  hideFrame: boolean;
  principalWidthPx: number;
  auxiliarWidthPx: number;
  distinguishAux: boolean;
  contrastPct: number;
  invertColors: boolean;
  visibleCats: Record<CalcoCategory, boolean>;
  hiddenLayers: Set<string>;
  activeScaleDenom: number | null;
  pxPerCm: number;
  rotationDeg: number;
  flipX: boolean;
  scrollContainerRef: React.RefObject<HTMLDivElement | null>;
  onActiveSheetChange: (idx: number) => void;
  onOpenSheetMode: (idx: number, mode: 'individual' | 'figure') => void;
}

interface VirtualSheetPageProps {
  db: AcDbDatabase | null;
  sheet: ExerciseSheet;
  index: number;
  total: number;
  isLocked: boolean;
  hideFrame: boolean;
  principalWidthPx: number;
  auxiliarWidthPx: number;
  distinguishAux: boolean;
  contrastPct: number;
  invertColors: boolean;
  visibleCats: Record<CalcoCategory, boolean>;
  hiddenLayers: Set<string>;
  activeScaleDenom: number | null;
  pxPerCm: number;
  rotationDeg: number;
  flipX: boolean;
  onVisible: (idx: number, ratio: number) => void;
  onOpenSheetMode: (idx: number, mode: 'individual' | 'figure') => void;
}

function VirtualSheetPage({
  db,
  sheet,
  index,
  total,
  isLocked,
  hideFrame,
  principalWidthPx,
  auxiliarWidthPx,
  distinguishAux,
  contrastPct,
  invertColors,
  visibleCats,
  hiddenLayers,
  activeScaleDenom,
  pxPerCm,
  rotationDeg,
  flipX,
  onVisible,
  onOpenSheetMode,
}: VirtualSheetPageProps) {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<CalcoLightTableRenderer | null>(null);
  const [inView, setInView] = useState(index === 0);
  const [scene, setScene] = useState<CalcoSceneData | null>(null);

  // IntersectionObserver for virtualization & active-sheet tracking
  useEffect(() => {
    const el = cardRef.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          setInView(entry.isIntersecting);
          if (entry.isIntersecting) {
            onVisible(index, entry.intersectionRatio);
          }
        }
      },
      { rootMargin: '420px 0px', threshold: [0.05, 0.35, 0.65] }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [index, onVisible]);

  // Lazy-extract scene only when sheet enters buffer
  useEffect(() => {
    if (!inView || !db) return;
    setScene(getCalcoSheetScene(db, sheet));
  }, [inView, db, sheet]);

  // Mount/destroy lightweight Path2D renderer only while virtualized page is inView
  useEffect(() => {
    if (!inView || !scene || !canvasRef.current) {
      rendererRef.current?.destroy();
      rendererRef.current = null;
      return;
    }

    const renderer = new CalcoLightTableRenderer(canvasRef.current);
    rendererRef.current = renderer;
    renderer.setScene(scene);

    const targetBox = hideFrame ? scene.geometryBounds : scene.bounds;
    if (activeScaleDenom) {
      const pxPerUnit = computePixelsPerDrawingUnit(pxPerCm, scene.insunits, activeScaleDenom);
      renderer.setCamera({
        centerX: (targetBox.minX + targetBox.maxX) / 2,
        centerY: (targetBox.minY + targetBox.maxY) / 2,
        pxPerUnit,
        rotationDeg,
        flipX,
      }, false);
    } else {
      renderer.fitBox(targetBox, 'contain', false, 14);
      if (rotationDeg !== 0 || flipX) {
        renderer.setCamera({ rotationDeg, flipX }, false);
      }
    }

    const onResize = () => {
      if (!activeScaleDenom) {
        renderer.fitBox(targetBox, 'contain', false, 14);
      } else {
        renderer.scheduleRender();
      }
    };
    window.addEventListener('resize', onResize);

    return () => {
      window.removeEventListener('resize', onResize);
      renderer.destroy();
      rendererRef.current = null;
    };
  }, [inView, scene, hideFrame, activeScaleDenom, pxPerCm, rotationDeg, flipX]);

  // Sync style updates without re-extracting geometry
  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    renderer.updateStyle({
      principalWidthPx,
      auxiliarWidthPx,
      distinguishAux,
      contrastPct,
      invertColors,
      visibleCats: {
        ...visibleCats,
        marco: hideFrame ? false : visibleCats.marco,
      },
      hiddenLayers,
      isLocked,
    });
  }, [
    principalWidthPx,
    auxiliarWidthPx,
    distinguishAux,
    contrastPct,
    invertColors,
    visibleCats,
    hideFrame,
    hiddenLayers,
    isLocked,
  ]);

  const bw = Math.max(1, sheet.bounds.maxX - sheet.bounds.minX);
  const bh = Math.max(1, sheet.bounds.maxY - sheet.bounds.minY);
  const aspect = Math.max(0.55, Math.min(2.2, bw / bh));

  return (
    <section
      ref={cardRef}
      data-sheet-idx={index}
      className={`mx-auto w-full max-w-5xl transition-colors ${
        isLocked
          ? ''
          : invertColors
          ? 'rounded-2xl border border-white/15 bg-black shadow-2xl'
          : 'rounded-2xl border border-black/10 bg-white shadow-lg'
      }`}
    >
      {!isLocked && (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 border-b px-3.5 py-2 text-xs ${
            invertColors ? 'border-white/10 text-white/80' : 'border-black/8 text-[#0B0F19]'
          }`}
        >
          <div className="flex items-center gap-2">
            <span
              className={`rounded-md px-2 py-0.5 font-mono text-[10px] font-bold ${
                invertColors ? 'bg-white/15 text-white' : 'bg-black/8 text-[#0B0F19]'
              }`}
            >
              {sheet.code}
            </span>
            <span className="truncate font-semibold">{sheet.title}</span>
            <span className="text-[11px] opacity-50">
              ({index + 1}/{total})
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onOpenSheetMode(index, 'individual')}
              className={`flex h-7 items-center gap-1 rounded-lg px-2 text-[11px] font-bold ${
                invertColors ? 'hover:bg-white/10' : 'hover:bg-black/5'
              }`}
            >
              <Maximize2 className="h-3 w-3" />
              Individual
            </button>
            <button
              type="button"
              onClick={() => onOpenSheetMode(index, 'figure')}
              className={`flex h-7 items-center gap-1 rounded-lg px-2 text-[11px] font-bold ${
                invertColors ? 'hover:bg-white/10' : 'hover:bg-black/5'
              }`}
            >
              <Sparkles className="h-3 w-3 text-blue-600" />
              Solo figura
            </button>
          </div>
        </div>
      )}

      <div
        style={{ aspectRatio: String(aspect) }}
        className="relative w-full overflow-hidden rounded-b-2xl"
      >
        {inView ? (
          <canvas ref={canvasRef} className="h-full w-full" />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-xs opacity-35">
            {sheet.code} · En espera
          </div>
        )}
      </div>
    </section>
  );
}

export function CalcoContinuousViewer({
  db,
  sheets,
  activeSheetIdx,
  isLocked,
  hideFrame,
  principalWidthPx,
  auxiliarWidthPx,
  distinguishAux,
  contrastPct,
  invertColors,
  visibleCats,
  hiddenLayers,
  activeScaleDenom,
  pxPerCm,
  rotationDeg,
  flipX,
  scrollContainerRef,
  onActiveSheetChange,
  onOpenSheetMode,
}: CalcoContinuousViewerProps) {
  const ratiosRef = useRef<Map<number, number>>(new Map());

  const handleVisible = (idx: number, ratio: number) => {
    ratiosRef.current.set(idx, ratio);
    let bestIdx = activeSheetIdx;
    let bestRatio = -1;
    for (const [k, v] of ratiosRef.current.entries()) {
      if (v > bestRatio) {
        bestRatio = v;
        bestIdx = k;
      }
    }
    if (bestIdx !== activeSheetIdx) {
      onActiveSheetChange(bestIdx);
    }
  };

  return (
    <div
      ref={scrollContainerRef}
      className={`h-full w-full px-3 sm:px-6 ${
        isLocked
          ? 'overflow-hidden py-4'
          : 'overflow-y-auto pt-16 pb-24'
      } ${invertColors ? 'bg-black' : 'bg-[#F3F4F6]'}`}
    >
      <div className="flex flex-col gap-5">
        {sheets.map((sheet, idx) => (
          <VirtualSheetPage
            key={sheet.id}
            db={db}
            sheet={sheet}
            index={idx}
            total={sheets.length}
            isLocked={isLocked}
            hideFrame={hideFrame}
            principalWidthPx={principalWidthPx}
            auxiliarWidthPx={auxiliarWidthPx}
            distinguishAux={distinguishAux}
            contrastPct={contrastPct}
            invertColors={invertColors}
            visibleCats={visibleCats}
            hiddenLayers={hiddenLayers}
            activeScaleDenom={activeScaleDenom}
            pxPerCm={pxPerCm}
            rotationDeg={rotationDeg}
            flipX={flipX}
            onVisible={handleVisible}
            onOpenSheetMode={onOpenSheetMode}
          />
        ))}
      </div>
    </div>
  );
}
