'use client';

import { Compass, Footprints, Plane, Sparkles } from 'lucide-react';
import type { StartPreset } from '@/types/campus';

interface WelcomeOverlayProps {
  visible: boolean;
  onStart: (preset: StartPreset) => void;
}

export default function WelcomeOverlay({ visible, onStart }: WelcomeOverlayProps) {
  return (
    <div className={`welcome-overlay${visible ? '' : ' hidden'}`} aria-hidden={!visible}>
      <div className="welcome-card">
        <div className="muj-crest-badge">
          <Sparkles size={13} />
          <span>Dehmi Kalan • Jaipur, Rajasthan</span>
        </div>

        <h1 className="welcome-title">Manipal University Jaipur</h1>
        <p className="welcome-subtitle">
          A walkable 3D digital twin of the 150-acre sandstone campus — from the iconic Dome Atrium,
          Grand Staircase, and AB1–AB3 to Dr. Ramdas Pai Amphitheatre, Old Mess, the Highway Underpass,
          and GHS Hostels.
        </p>

        <div className="welcome-actions">
          <button
            type="button"
            className="btn-primary"
            onClick={() => onStart('stairs')}
          >
            <Compass size={17} />
            Explore From Grand Stairs
          </button>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => onStart('gate')}
          >
            <Footprints size={16} />
            Walk From Main Gate 2
          </button>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => onStart('drone')}
          >
            <Plane size={16} />
            Aerial Drone Tour
          </button>
        </div>

        <div className="controls-grid">
          <span>
            <span className="kbd">WASD</span>Move
          </span>
          <span>
            <span className="kbd">Drag</span>Look Around
          </span>
          <span>
            <span className="kbd">Shift</span>Sprint
          </span>
          <span>
            <span className="kbd">Space</span>Jump
          </span>
          <span>
            <span className="kbd">F</span>E-Scooter
          </span>
          <span>
            <span className="kbd">V</span>Drone Fly
          </span>
          <span>
            <span className="kbd">E</span>Interact
          </span>
          <span>
            <span className="kbd">T</span>Fast Travel
          </span>
        </div>
      </div>
    </div>
  );
}
