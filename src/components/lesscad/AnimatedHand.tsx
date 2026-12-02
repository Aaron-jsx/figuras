import { motion } from 'motion/react';

export type HandGesture = 'point' | 'drag' | 'pinch' | 'cursor';

interface AnimatedHandProps {
  gesture: HandGesture;
  isTouchDevice: boolean;
  replayKey?: number;
}

function WhiteHandSvg({ className = 'h-11 w-11' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 48 48"
      className={`${className} drop-shadow-[0_6px_14px_rgba(15,23,42,0.35)]`}
      aria-hidden="true"
    >
      {/* Minimalist expressive white pointing hand */}
      <path
        d="M21 7.5C21 5.6 22.5 4 24.4 4C26.3 4 27.8 5.6 27.8 7.5V20.5C28.8 19.8 30.2 19.6 31.5 20.2C32.8 20.8 33.6 22 33.8 23.3C34.9 22.8 36.2 22.9 37.3 23.6C38.4 24.3 39.1 25.5 39.1 26.8V31.5C39.1 38.4 33.7 43.8 26.8 43.8H22.2C17.8 43.8 14 41.2 12.1 37.2L8.7 29.9C7.9 28.2 8.6 26.2 10.3 25.4C11.9 24.6 13.8 25.2 14.7 26.7L17.4 30.8V19.5L21 20.2V7.5Z"
        fill="#FFFFFF"
        stroke="#0F172A"
        strokeWidth="2.1"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      {/* Subtle knuckle contour */}
      <path
        d="M21 20.2V26.5M27.8 20.5V25.5M33.8 23.3V26.5"
        stroke="#0F172A"
        strokeWidth="1.5"
        strokeLinecap="round"
        opacity="0.35"
      />
    </svg>
  );
}

function DesktopCursorSvg() {
  return (
    <svg
      viewBox="0 0 32 32"
      className="h-9 w-9 drop-shadow-[0_4px_10px_rgba(15,23,42,0.35)]"
      aria-hidden="true"
    >
      <path
        d="M6 4L25 14.5L16.2 17.2L12.5 26L6 4Z"
        fill="#FFFFFF"
        stroke="#0F172A"
        strokeWidth="2.1"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function AnimatedHand({ gesture, isTouchDevice, replayKey = 0 }: AnimatedHandProps) {
  if (gesture === 'pinch') {
    if (!isTouchDevice) {
      // Desktop scroll-zoom gesture indicator
      return (
        <div key={replayKey} className="pointer-events-none relative flex items-center justify-center">
          <motion.div
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: [0.3, 1, 0.3], scale: [0.92, 1.15, 0.92] }}
            transition={{ duration: 1.6, repeat: Infinity, ease: 'easeInOut' }}
            className="h-14 w-14 rounded-full border-2 border-blue-500/60 bg-blue-500/10"
          />
          <motion.div
            animate={{ y: [-4, 4, -4] }}
            transition={{ duration: 1.2, repeat: Infinity, ease: 'easeInOut' }}
            className="absolute"
          >
            <DesktopCursorSvg />
          </motion.div>
        </div>
      );
    }

    // Two-finger pinch-out gesture for mobile
    return (
      <div key={replayKey} className="pointer-events-none relative h-28 w-40">
        {/* Expanding touch ripple */}
        <motion.div
          animate={{ scale: [0.6, 1.5], opacity: [0.55, 0] }}
          transition={{ duration: 1.7, repeat: Infinity, ease: 'easeOut' }}
          className="absolute top-1/2 left-1/2 h-14 w-14 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-blue-400"
        />

        {/* Left-down finger */}
        <motion.div
          animate={{ x: [14, -26, 14], y: [10, -14, 10] }}
          transition={{ duration: 1.7, repeat: Infinity, ease: [0.32, 0.72, 0, 1] }}
          className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2"
        >
          <span className="absolute -top-1.5 left-1/2 h-4 w-4 -translate-x-1/2 rounded-full bg-blue-500/35 ring-2 ring-blue-500/70" />
          <WhiteHandSvg className="h-10 w-10 -rotate-25" />
        </motion.div>

        {/* Right-up finger */}
        <motion.div
          animate={{ x: [-14, 26, -14], y: [-10, 14, -10] }}
          transition={{ duration: 1.7, repeat: Infinity, ease: [0.32, 0.72, 0, 1] }}
          className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2"
        >
          <span className="absolute -top-1.5 left-1/2 h-4 w-4 -translate-x-1/2 rounded-full bg-blue-500/35 ring-2 ring-blue-500/70" />
          <WhiteHandSvg className="h-10 w-10 rotate-15" />
        </motion.div>
      </div>
    );
  }

  if (gesture === 'drag') {
    return (
      <div key={replayKey} className="pointer-events-none relative flex h-20 w-44 items-center justify-center">
        {/* Dashed drag trail */}
        <svg viewBox="0 0 140 24" className="absolute h-6 w-36 opacity-60" aria-hidden="true">
          <line
            x1="18"
            y1="12"
            x2="122"
            y2="12"
            stroke="#3B82F6"
            strokeWidth="2.5"
            strokeDasharray="5 5"
            strokeLinecap="round"
          />
        </svg>

        <motion.div
          animate={{ x: [-44, 44, -44], y: [2, -4, 2] }}
          transition={{ duration: 2.0, repeat: Infinity, ease: [0.32, 0.72, 0, 1] }}
          className="relative"
        >
          <span className="absolute -top-1 left-1/2 h-4 w-4 -translate-x-1/2 rounded-full bg-blue-500/35 ring-2 ring-blue-500/70" />
          {isTouchDevice ? <WhiteHandSvg /> : <DesktopCursorSvg />}
        </motion.div>
      </div>
    );
  }

  // 'point' or 'cursor' pointing at a real UI element
  return (
    <div key={replayKey} className="pointer-events-none relative flex items-center justify-center">
      <motion.div
        animate={{ scale: [0.85, 1.35], opacity: [0.65, 0] }}
        transition={{ duration: 1.25, repeat: Infinity, ease: 'easeOut' }}
        className="absolute -top-1.5 h-6 w-6 rounded-full border-2 border-blue-500"
      />
      <motion.div
        animate={{ y: [0, -7, 0] }}
        transition={{ duration: 1.1, repeat: Infinity, ease: 'easeInOut' }}
      >
        {isTouchDevice ? <WhiteHandSvg className="h-11 w-11" /> : <DesktopCursorSvg />}
      </motion.div>
    </div>
  );
}
