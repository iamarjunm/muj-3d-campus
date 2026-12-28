'use client';

import type { LoadingProgress } from '@/types/campus';

interface CampusLoaderProps {
  progress: LoadingProgress;
}

export default function CampusLoader({ progress }: CampusLoaderProps) {
  const clamped = Math.max(0, Math.min(100, Math.round(progress.percent)));

  return (
    <div
      className={`campus-loader${progress.ready ? ' hidden' : ''}`}
      role="status"
      aria-live="polite"
      aria-hidden={progress.ready}
    >
      <div className="loader-inner">
        <div className="loader-emblem" aria-hidden="true">
          <div className="loader-ring" />
          <svg
            viewBox="0 0 120 100"
            className="loader-dome-svg"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
          >
            {/* Finial */}
            <line x1="60" y1="7" x2="60" y2="18" stroke="#f8cf92" strokeWidth="2.4" strokeLinecap="round" />
            <circle cx="60" cy="11" r="2.2" fill="#f4c44e" />
            {/* Lantern cupola */}
            <path d="M52 24 C52 19, 68 19, 68 24 Z" fill="#ebb038" stroke="#f6f3ee" strokeWidth="1.2" />
            <rect x="53" y="24" width="14" height="5" fill="#f6f3ee" opacity="0.9" />
            {/* Saffron-ribbed lotus dome */}
            <path
              d="M28 56 C28 36, 42 29, 60 29 C78 29, 92 36, 92 56 Z"
              fill="#e6a12c"
              stroke="#fff4dc"
              strokeWidth="1.5"
            />
            <path d="M60 29 L60 56" stroke="#fff4dc" strokeWidth="1.4" opacity="0.9" />
            <path d="M60 29 C49 34, 43 43, 42 56" stroke="#fff4dc" strokeWidth="1.2" opacity="0.85" />
            <path d="M60 29 C71 34, 77 43, 78 56" stroke="#fff4dc" strokeWidth="1.2" opacity="0.85" />
            {/* Drum */}
            <rect x="24" y="56" width="72" height="10" rx="1" fill="#e9d8be" stroke="#b9472e" strokeWidth="1.2" />
            {/* Colonnade wings & pillars */}
            <rect x="8" y="66" width="104" height="22" rx="1" fill="#d9a66b" opacity="0.9" />
            <rect x="18" y="71" width="6" height="17" fill="#3a2315" opacity="0.55" />
            <rect x="30" y="71" width="6" height="17" fill="#3a2315" opacity="0.55" />
            <rect x="42" y="71" width="6" height="17" fill="#3a2315" opacity="0.55" />
            <rect x="54" y="70" width="12" height="18" rx="6" fill="#2c1910" opacity="0.7" />
            <rect x="72" y="71" width="6" height="17" fill="#3a2315" opacity="0.55" />
            <rect x="84" y="71" width="6" height="17" fill="#3a2315" opacity="0.55" />
            <rect x="96" y="71" width="6" height="17" fill="#3a2315" opacity="0.55" />
            {/* Plinth steps */}
            <rect x="4" y="88" width="112" height="5" rx="1" fill="#b9472e" />
          </svg>
        </div>

        <div className="loader-badge">3D Campus &amp; GHS Digital Twin</div>
        <h2 className="loader-title">Manipal University Jaipur</h2>

        <div className="loader-bar-track" aria-label="Loading progress">
          <div className="loader-bar-fill" style={{ width: `${clamped}%` }} />
        </div>

        <div className="loader-meta">
          <span className="loader-stage">{progress.stage}</span>
          <span className="loader-percent">{clamped}%</span>
        </div>
        <p className="loader-hint">
          Pre-warming 3D campus geometry, interiors &amp; WebGL shaders for smooth exploration
        </p>
      </div>
    </div>
  );
}
