import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import type { CadTheme } from '../../lesscad/types';

interface LessCadIntroProps {
  theme: CadTheme;
  progressPct: number;
  stageLabel: string;
  isReady: boolean;
  onFinish: () => void;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

function shouldUseLiteMode(): boolean {
  if (typeof navigator === 'undefined') return false;
  const cores = navigator.hardwareConcurrency ?? 8;
  const mem = (navigator as unknown as { deviceMemory?: number }).deviceMemory ?? 8;
  return cores <= 2 || mem <= 2;
}

function easeOutExpo(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return x === 1 ? 1 : 1 - Math.pow(2, -10 * x);
}

function easeInOutCubic(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}

/**
 * 5-Act Cinematographic Architectural Intro for LessCAD.
 * Act I  (0.00-0.22): Origin pulse, Ground Line (LT), dihedral grid & planes.
 * Act II (0.22-0.48): Descriptive projection rays, arcs, and construction lines.
 * Act III(0.48-0.76): 3D structural assembly & architectural volume extrusion.
 * Act IV (0.76-0.94): Convergence & monumental LESSCAD typographic reveal.
 * Act V  (0.94-1.00): Precision iris/zoom transition into the live DWG canvas.
 */
export function LessCadIntro({
  theme,
  progressPct,
  stageLabel,
  isReady,
  onFinish,
}: LessCadIntroProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const progressRef = useRef(progressPct);
  const readyRef = useRef(isReady);

  const [exiting, setExiting] = useState(false);
  const [actPhase, setActPhase] = useState<'build' | 'reveal' | 'out'>('build');
  const [canSkip, setCanSkip] = useState(false);
  const reducedMotion = prefersReducedMotion();
  const liteMode = shouldUseLiteMode();

  progressRef.current = progressPct;
  readyRef.current = isReady;

  useEffect(() => {
    const skipTimer = window.setTimeout(() => setCanSkip(true), 650);
    return () => window.clearTimeout(skipTimer);
  }, []);

  useEffect(() => {
    if (reducedMotion) {
      setActPhase('reveal');
      if (isReady) {
        const t = window.setTimeout(() => {
          setExiting(true);
          window.setTimeout(onFinish, 240);
        }, 320);
        return () => window.clearTimeout(t);
      }
      return;
    }

    const host = hostRef.current;
    if (!host) return;

    // Try WebGL Three.js; fallback to 2D Canvas if WebGL unavailable or liteMode
    let renderer: THREE.WebGLRenderer | null = null;
    if (!liteMode) {
      try {
        renderer = new THREE.WebGLRenderer({
          antialias: true,
          alpha: false,
          powerPreference: 'high-performance',
        });
      } catch {
        renderer = null;
      }
    }

    if (!renderer) {
      // Lightweight 2D Canvas fallback with isometric 3D projection
      const canvas = document.createElement('canvas');
      canvas.className = 'absolute inset-0 h-full w-full pointer-events-none';
      host.appendChild(canvas);
      const ctx = canvas.getContext('2d', { alpha: false });
      if (!ctx) return;

      let raf = 0;
      const start = performance.now();
      let done = false;
      const minDuration = 2200;

      const resize2d = () => {
        const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
        canvas.width = Math.floor(window.innerWidth * dpr);
        canvas.height = Math.floor(window.innerHeight * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      };
      resize2d();
      window.addEventListener('resize', resize2d);

      const draw2d = (now: number) => {
        const elapsed = now - start;
        const timeNorm = clamp01(elapsed / minDuration);
        const loadNorm = progressRef.current / 100;
        const p = readyRef.current
          ? clamp01(Math.max(timeNorm, 0.72 + (elapsed - minDuration * 0.72) / 900))
          : Math.min(0.74, timeNorm * 0.65 + loadNorm * 0.25);

        const w = window.innerWidth;
        const h = window.innerHeight;
        const cx = w / 2;
        const cy = h / 2 - 20;
        const s = Math.min(w, h) * 0.22;

        ctx.fillStyle = '#07090D';
        ctx.fillRect(0, 0, w, h);

        // Ground line & axes
        const p1 = easeOutExpo(p / 0.28);
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(cx - s * 1.8 * p1, cy + s * 0.65);
        ctx.lineTo(cx + s * 1.8 * p1, cy + s * 0.65);
        ctx.moveTo(cx, cy - s * 1.3 * p1);
        ctx.lineTo(cx, cy + s * 1.1 * p1);
        ctx.stroke();

        // Isometric wireframe volume
        const p2 = easeInOutCubic((p - 0.18) / 0.45);
        if (p2 > 0) {
          ctx.strokeStyle = '#60A5FA';
          ctx.lineWidth = 1.6;
          const r = s * 0.75 * p2;
          ctx.beginPath();
          for (let i = 0; i < 6; i++) {
            const a = (-90 + i * 60) * (Math.PI / 180);
            const x = cx + r * Math.cos(a);
            const y = cy + r * Math.sin(a);
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.closePath();
          ctx.stroke();
        }

        if (p > 0.68) setActPhase('reveal');

        if (readyRef.current && elapsed >= minDuration && p >= 0.99 && !done) {
          done = true;
          setActPhase('out');
          setExiting(true);
          window.setTimeout(onFinish, 480);
          return;
        }
        raf = requestAnimationFrame(draw2d);
      };

      raf = requestAnimationFrame(draw2d);
      return () => {
        cancelAnimationFrame(raf);
        window.removeEventListener('resize', resize2d);
        canvas.remove();
      };
    }

    // Full WebGL 3D Descriptive-Geometry Sequence
    const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    renderer.setPixelRatio(dpr);
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setClearColor(0x07090d, 1);
    renderer.domElement.className = 'absolute inset-0 h-full w-full pointer-events-none';
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x07090d, 0.032);

    const camera = new THREE.PerspectiveCamera(
      40,
      window.innerWidth / window.innerHeight,
      0.1,
      120
    );
    camera.position.set(0, 1.5, 16);

    const world = new THREE.Group();
    scene.add(world);

    // 1. Architectural Ground Grid & Dihedral Planes
    const gridMain = new THREE.GridHelper(32, 32, 0x2563eb, 0x162032);
    gridMain.position.y = -2.2;
    (gridMain.material as THREE.Material).transparent = true;
    (gridMain.material as THREE.Material).opacity = 0;
    world.add(gridMain);

    const verticalPlaneGeo = new THREE.GridHelper(24, 24, 0x1e40af, 0x111827);
    verticalPlaneGeo.rotation.x = Math.PI / 2;
    verticalPlaneGeo.position.z = -5.5;
    verticalPlaneGeo.position.y = 2.0;
    (verticalPlaneGeo.material as THREE.Material).transparent = true;
    (verticalPlaneGeo.material as THREE.Material).opacity = 0;
    world.add(verticalPlaneGeo);

    // 2. Ground Line (Línea de Tierra) & Axis Crosshairs
    const ltPoints = [
      new THREE.Vector3(-12, -2.2, 0),
      new THREE.Vector3(12, -2.2, 0),
      new THREE.Vector3(0, -2.2, -10),
      new THREE.Vector3(0, -2.2, 10),
      new THREE.Vector3(0, -2.2, 0),
      new THREE.Vector3(0, 6.5, 0),
    ];
    const ltGeo = new THREE.BufferGeometry().setFromPoints(ltPoints);
    const ltMat = new THREE.LineBasicMaterial({
      color: 0x60a5fa,
      transparent: true,
      opacity: 0,
    });
    const ltLines = new THREE.LineSegments(ltGeo, ltMat);
    world.add(ltLines);

    // 3. Projection Rays connecting 3D vertices down to Horizontal Plane (y = -2.2)
    const keyVerts = [
      new THREE.Vector3(-1.8, 1.6, 1.8),
      new THREE.Vector3(1.8, 1.6, 1.8),
      new THREE.Vector3(1.8, 1.6, -1.8),
      new THREE.Vector3(-1.8, 1.6, -1.8),
      new THREE.Vector3(0, 2.9, 0),
      new THREE.Vector3(-2.6, 0.2, 0),
      new THREE.Vector3(2.6, 0.2, 0),
      new THREE.Vector3(0, 0.2, 2.6),
    ];
    const rayPositions: number[] = [];
    for (const v of keyVerts) {
      rayPositions.push(v.x, v.y, v.z, v.x, -2.2, v.z);
    }
    const rayGeo = new THREE.BufferGeometry();
    rayGeo.setAttribute('position', new THREE.Float32BufferAttribute(rayPositions, 3));
    const rayMat = new THREE.LineDashedMaterial({
      color: 0x2dd4bf,
      dashSize: 0.22,
      gapSize: 0.16,
      transparent: true,
      opacity: 0,
    });
    const rayLines = new THREE.LineSegments(rayGeo, rayMat);
    rayLines.computeLineDistances();
    world.add(rayLines);

    // 4. Architectural Structural Assembly (nested frames, trusses & inner polyhedron)
    const structureGroup = new THREE.Group();
    structureGroup.position.y = 0.6;
    world.add(structureGroup);

    // Outer structural frame
    const outerBoxGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(3.6, 3.6, 3.6));
    const outerMat = new THREE.LineBasicMaterial({
      color: 0xf8fafc,
      transparent: true,
      opacity: 0,
    });
    const outerFrame = new THREE.LineSegments(outerBoxGeo, outerMat);
    structureGroup.add(outerFrame);

    // Secondary diagonal structural truss frame
    const midBoxGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(2.55, 2.55, 2.55));
    const midMat = new THREE.LineBasicMaterial({
      color: 0x60a5fa,
      transparent: true,
      opacity: 0,
    });
    const midFrame = new THREE.LineSegments(midBoxGeo, midMat);
    midFrame.rotation.set(Math.PI / 4, Math.PI / 4, 0);
    structureGroup.add(midFrame);

    // Inner Octahedron Core + Subtle Translucent Faces
    const coreGeo = new THREE.OctahedronGeometry(1.35, 0);
    const coreEdges = new THREE.EdgesGeometry(coreGeo);
    const coreEdgeMat = new THREE.LineBasicMaterial({
      color: 0x2dd4bf,
      transparent: true,
      opacity: 0,
    });
    const coreWire = new THREE.LineSegments(coreEdges, coreEdgeMat);
    structureGroup.add(coreWire);

    const coreFaceMat = new THREE.MeshBasicMaterial({
      color: 0x1e40af,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const coreMesh = new THREE.Mesh(coreGeo, coreFaceMat);
    structureGroup.add(coreMesh);

    // Precision Measurement Rings (equatorial & meridian arcs)
    const ringGeo = new THREE.RingGeometry(3.0, 3.03, 64);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x94a3b8,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0,
    });
    const ring1 = new THREE.Mesh(ringGeo, ringMat);
    ring1.rotation.x = Math.PI / 2;
    structureGroup.add(ring1);

    const ring2 = new THREE.Mesh(ringGeo, ringMat);
    ring2.rotation.y = Math.PI / 4;
    structureGroup.add(ring2);

    // Origin anchor node
    const originGeo = new THREE.SphereGeometry(0.09, 16, 16);
    const originMat = new THREE.MeshBasicMaterial({
      color: 0x2dd4bf,
      transparent: true,
      opacity: 1,
    });
    const originDot = new THREE.Mesh(originGeo, originMat);
    originDot.position.y = 0.6;
    world.add(originDot);

    const handleResize = () => {
      if (!renderer) return;
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(window.innerWidth, window.innerHeight);
    };
    window.addEventListener('resize', handleResize);

    let rafId = 0;
    const startTime = performance.now();
    const minChoreoMs = 2350;
    let phaseRevealSent = false;
    let finishedSent = false;

    const animate = (now: number) => {
      const elapsed = now - startTime;
      const baseTimeNorm = clamp01(elapsed / minChoreoMs);
      const realLoad = progressRef.current / 100;

      // Blend real load with narrative timeline without stalling or rushing
      let storyT: number;
      if (readyRef.current && elapsed >= minChoreoMs) {
        storyT = clamp01(0.82 + ((elapsed - minChoreoMs) / 650) * 0.18);
      } else if (readyRef.current) {
        storyT = Math.max(baseTimeNorm * 0.85, Math.min(0.84, baseTimeNorm));
      } else {
        // Hold gracefully in Act III orbit while large DWG finishes if slower
        storyT = Math.min(0.72, baseTimeNorm * 0.55 + realLoad * 0.25);
      }

      // Act I (0.00 -> 0.25): Grid & Ground Line appear
      const a1 = easeOutExpo(storyT / 0.25);
      (gridMain.material as THREE.Material).opacity = a1 * 0.55;
      (verticalPlaneGeo.material as THREE.Material).opacity = a1 * 0.22;
      ltMat.opacity = a1 * 0.75;

      // Act II (0.20 -> 0.50): Projection rays & rings expand
      const a2 = easeInOutCubic((storyT - 0.18) / 0.30);
      rayMat.opacity = a2 * 0.65;
      ringMat.opacity = a2 * 0.35;
      const ringScale = 0.4 + a2 * 0.6;
      ring1.scale.setScalar(ringScale);
      ring2.scale.setScalar(ringScale);

      // Act III (0.35 -> 0.78): Structural assembly & extrusion
      const a3 = easeOutExpo((storyT - 0.32) / 0.42);
      outerMat.opacity = a3 * 0.85;
      midMat.opacity = clamp01((storyT - 0.42) / 0.32) * 0.72;
      coreEdgeMat.opacity = clamp01((storyT - 0.48) / 0.28) * 0.95;
      coreFaceMat.opacity = clamp01((storyT - 0.52) / 0.26) * 0.18;

      const sOuter = 0.25 + a3 * 0.75;
      outerFrame.scale.set(sOuter, sOuter, sOuter);
      midFrame.scale.setScalar(0.3 + clamp01((storyT - 0.42) / 0.32) * 0.7);
      coreWire.scale.setScalar(0.2 + clamp01((storyT - 0.48) / 0.28) * 0.8);
      coreMesh.scale.copy(coreWire.scale);

      // Continuous purposeful orbital camera choreography
      const orbitAngle = -0.55 + elapsed * 0.00038 + storyT * 0.95;
      const camRadius = 15.5 - storyT * 5.2;
      const camY = 4.6 - storyT * 2.8;
      camera.position.x = Math.sin(orbitAngle) * camRadius;
      camera.position.z = Math.cos(orbitAngle) * camRadius;
      camera.position.y = camY;
      camera.lookAt(0, 0.45, 0);

      structureGroup.rotation.y = elapsed * 0.00022;
      midFrame.rotation.z = elapsed * 0.0003;

      // Act IV (0.76+): Converge & Reveal LESSCAD monumental wordmark
      if (storyT >= 0.76 && !phaseRevealSent) {
        phaseRevealSent = true;
        setActPhase('reveal');
      }

      // Act V (0.94+): Zoom-through & iris exit into the live CAD workspace
      if (storyT >= 0.92) {
        const a5 = easeInOutCubic((storyT - 0.92) / 0.08);
        camera.position.multiplyScalar(1 - a5 * 0.32);
        outerMat.opacity *= 1 - a5;
        midMat.opacity *= 1 - a5;
        coreEdgeMat.opacity *= 1 - a5;
        rayMat.opacity *= 1 - a5;
        (gridMain.material as THREE.Material).opacity *= 1 - a5;
      }

      renderer?.render(scene, camera);

      if (readyRef.current && storyT >= 0.995 && elapsed >= minChoreoMs && !finishedSent) {
        finishedSent = true;
        setActPhase('out');
        setExiting(true);
        window.setTimeout(onFinish, 520);
        return;
      }

      rafId = requestAnimationFrame(animate);
    };

    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', handleResize);
      outerBoxGeo.dispose();
      midBoxGeo.dispose();
      coreGeo.dispose();
      coreEdges.dispose();
      ringGeo.dispose();
      ltGeo.dispose();
      rayGeo.dispose();
      originGeo.dispose();
      outerMat.dispose();
      midMat.dispose();
      coreEdgeMat.dispose();
      coreFaceMat.dispose();
      ringMat.dispose();
      ltMat.dispose();
      rayMat.dispose();
      originMat.dispose();
      renderer?.dispose();
      renderer?.domElement.remove();
    };
  }, [liteMode, onFinish, reducedMotion]);

  const handleSkip = () => {
    if (!isReady) return;
    setActPhase('out');
    setExiting(true);
    window.setTimeout(onFinish, 280);
  };

  const revealActive = actPhase === 'reveal' || actPhase === 'out';

  return (
    <div
      role="status"
      aria-label="Iniciando universo LessCAD"
      className={`fixed inset-0 z-50 overflow-hidden bg-[#07090D] text-[#F8FAFC] transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
        exiting ? 'pointer-events-none scale-[1.04] opacity-0' : 'scale-100 opacity-100'
      }`}
    >
      {/* 3D WebGL / 2D Fallback Stage */}
      <div ref={hostRef} className="absolute inset-0 h-full w-full" aria-hidden="true" />

      {/* Subtle architectural vignette for typographic contrast */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 50% 48%, transparent 25%, rgba(7,9,13,0.72) 100%)',
        }}
        aria-hidden="true"
      />

      {/* Corner registration marks */}
      <div className="pointer-events-none fixed inset-4 border border-white/[0.06] sm:inset-7" aria-hidden="true" />

      {/* Monumental Brand Reveal */}
      <div className="pointer-events-none relative z-10 flex h-full w-full flex-col items-center justify-between px-6 py-[max(28px,env(safe-area-inset-top))] pb-[max(34px,env(safe-area-inset-bottom))]">
        {/* Top subtle coordinate signature */}
        <div className="flex w-full max-w-5xl items-center justify-between font-mono-tabular text-[10px] tracking-[0.22em] text-slate-400/75 uppercase">
          <span>SISTEMA DIÉDRICO · 00.0</span>
          <span className="hidden sm:inline">ARQUITECTURA &amp; INGENIERÍA</span>
        </div>

        {/* Center Monumental Wordmark */}
        <div className="flex flex-col items-center text-center">
          <div
            className={`overflow-hidden transition-all duration-700 ease-[cubic-bezier(0.16,1,0.3,1)] ${
              revealActive
                ? 'translate-y-0 opacity-100'
                : 'translate-y-4 opacity-0'
            }`}
          >
            <div className="flex items-center justify-center gap-3">
              <span className="h-px w-6 bg-blue-400/60 sm:w-12" aria-hidden="true" />
              <span className="font-mono-tabular text-[10px] font-semibold tracking-[0.35em] text-blue-300/90 uppercase sm:text-[11px]">
                UNIVERSO CAD DE PRECISIÓN
              </span>
              <span className="h-px w-6 bg-blue-400/60 sm:w-12" aria-hidden="true" />
            </div>

            <h1
              className={`mt-3 text-5xl font-extrabold tracking-[0.22em] text-white sm:text-7xl md:text-8xl ${
                revealActive ? 'tracking-[0.18em]' : 'tracking-[0.34em]'
              } transition-all duration-1000 ease-[cubic-bezier(0.16,1,0.3,1)]`}
            >
              LESS<span className="text-blue-400">CAD</span>
            </h1>

            <p className="mt-3 text-xs font-medium tracking-[0.18em] text-slate-300/85 uppercase sm:text-sm">
              OPERATIVIDAD DE LA DESCRIPTIVA
            </p>
          </div>
        </div>

        {/* Bottom Real Load Telemetry + Skip */}
        <div className="pointer-events-auto flex w-full max-w-md flex-col items-center gap-2.5">
          <div className="flex w-full items-center gap-3">
            <div className="h-[2px] flex-1 overflow-hidden rounded-full bg-white/15">
              <div
                className="h-full rounded-full bg-gradient-to-r from-blue-500 to-teal-400 transition-all duration-200"
                style={{ width: `${Math.max(6, progressPct)}%` }}
              />
            </div>
            <span className="font-mono-tabular w-10 text-right text-[11px] font-semibold text-slate-300">
              {progressPct}%
            </span>
          </div>

          <div className="flex w-full items-center justify-between text-[11px] text-slate-400">
            <span className="truncate">{stageLabel}</span>
            {canSkip && isReady && (
              <button
                type="button"
                onClick={handleSkip}
                className="ml-3 shrink-0 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-white/15"
              >
                Entrar al plano
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Preserve unused theme prop reference cleanly */}
      <span className="sr-only">{theme}</span>
    </div>
  );
}
