'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Compass,
  Map as MapIcon,
  MapPin,
  Moon,
  Music,
  Plane,
  Sun,
  Sunrise,
  Sunset,
  Volume2,
  VolumeX,
  Zap,
  Bike,
} from 'lucide-react';
import type { HudSnapshot, LoadingProgress, StartPreset } from '@/types/campus';
import { CampusEngine } from '@/engine/CampusEngine';
import { LANDMARKS } from '@/engine/systems/landmarks';
import Minimap from '@/components/Minimap';
import CampusLoader from '@/components/CampusLoader';
import WelcomeOverlay from '@/components/WelcomeOverlay';
import TeleportDrawer from '@/components/TeleportDrawer';

const INITIAL_LOADER: LoadingProgress = {
  percent: 4,
  stage: 'Preparing WebGL Engine…',
  ready: false,
};

const INITIAL_HUD: HudSnapshot = {
  zoneName: 'Grand Staircase Plaza',
  playerX: 60,
  playerY: 0,
  playerZ: 88,
  yaw: 0.36,
  headingDeg: 339,
  headingLabel: 'NNW',
  mode: 'walk',
  timeOfDay: 10.2,
  nightFactor: 0,
  concertMode: false,
  chillMusicOn: false,
  muted: false,
  pointerLocked: false,
  speedBoostRemaining: 0,
  discoveredIds: [],
  totalLandmarks: LANDMARKS.length,
  medallionsFound: 0,
  totalMedallions: 8,
  hoopsScore: 0,
  activePrompt: null,
  toast: null,
  started: false,
  fps: 60,
};

function formatClock(hours: number): string {
  const normalized = ((hours % 24) + 24) % 24;
  const h = Math.floor(normalized);
  const m = Math.floor((normalized - h) * 60);
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${m.toString().padStart(2, '0')} ${suffix}`;
}

export default function CampusExperience() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<CampusEngine | null>(null);
  const dockRef = useRef<HTMLDivElement | null>(null);

  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [loadProgress, setLoadProgress] = useState<LoadingProgress>(INITIAL_LOADER);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [photoMode, setPhotoMode] = useState(false);

  const toggleDrawer = useCallback(() => {
    setDrawerOpen((prev) => !prev);
  }, []);

  const togglePhotoMode = useCallback(() => {
    setPhotoMode((prev) => !prev);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const engine = new CampusEngine(canvas, (snapshot) => setHud(snapshot), {
      onToggleDrawer: () => setDrawerOpen((prev) => !prev),
      onTogglePhotoMode: () => setPhotoMode((prev) => !prev),
      onLoadProgress: (p) => setLoadProgress(p),
    });
    engineRef.current = engine;
    (window as unknown as { __mujEngine?: CampusEngine }).__mujEngine = engine;

    const observer = new ResizeObserver(() => {
      engine.resize();
    });
    observer.observe(canvas);

    return () => {
      observer.disconnect();
      delete (window as unknown as { __mujEngine?: CampusEngine }).__mujEngine;
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    engineRef.current?.setInputPaused(drawerOpen);
  }, [drawerOpen]);

  const handleStart = useCallback((preset: StartPreset) => {
    engineRef.current?.startExploring(preset);
  }, []);

  const handleTeleport = useCallback((landmarkId: string) => {
    engineRef.current?.teleportTo(landmarkId);
  }, []);

  const handleTimeChange = useCallback((hours: number) => {
    engineRef.current?.setTimeOfDay(hours);
  }, []);

  const handleToggleDrone = useCallback(() => {
    const eng = engineRef.current;
    if (!eng) return;
    eng.setMode(hud.mode === 'drone' ? 'walk' : 'drone');
  }, [hud.mode]);

  const handleToggleScooter = useCallback(() => {
    const eng = engineRef.current;
    if (!eng) return;
    eng.setMode(hud.mode === 'scooter' ? 'walk' : 'scooter');
  }, [hud.mode]);

  const handleToggleConcert = useCallback(() => {
    engineRef.current?.toggleConcertMode();
  }, []);

  const handleToggleChillMusic = useCallback(() => {
    engineRef.current?.toggleChillMusic();
  }, []);

  const handleToggleMute = useCallback(() => {
    engineRef.current?.toggleMute();
  }, []);

  const handleScrollDock = useCallback((dir: -1 | 1) => {
    const el = dockRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * 240, behavior: 'smooth' });
  }, []);

  const discoveredSet = new Set(hud.discoveredIds);

  return (
    <main className={`campus-root${photoMode ? ' photo-mode' : ''}`}>
      <canvas ref={canvasRef} className="campus-canvas" tabIndex={0} />

      <CampusLoader progress={loadProgress} />

      <WelcomeOverlay visible={loadProgress.ready && !hud.started} onStart={handleStart} />

      {hud.started && (
        <div className="hud-layer">
          {/* Top-Left Zone Badge & Mode Pills */}
          <div className="hud-top-left hud-chrome">
            <div className="zone-panel">
              <div className="zone-label">Manipal University Jaipur</div>
              <div className="zone-name">{hud.zoneName}</div>
              <div className="zone-meta">
                <span className="progress-pill">
                  <MapPin size={11} />
                  {hud.discoveredIds.length} / {hud.totalLandmarks}
                </span>
                <span className="progress-pill" title="Golden MUJ Medallions Collected">
                  ★ {hud.medallionsFound} / {hud.totalMedallions}
                </span>
                <span>{hud.fps} FPS</span>
              </div>
            </div>

            <div className="status-pills">
              {hud.mode === 'drone' && (
                <span className="mode-badge active">
                  <Plane size={11} />
                  Drone Fly
                </span>
              )}
              {hud.mode === 'scooter' && (
                <span className="mode-badge active">
                  <Bike size={11} />
                  E-Scooter
                </span>
              )}
              {hud.concertMode && (
                <span className="mode-badge concert">
                  <Music size={11} />
                  Oneiros Live
                </span>
              )}
              {hud.speedBoostRemaining > 0 && (
                <span className="mode-badge boost">
                  <Zap size={11} />
                  Chai Boost {Math.ceil(hud.speedBoostRemaining)}s
                </span>
              )}
              {hud.hoopsScore > 0 && (
                <span className="mode-badge boost">
                  🏀 Hoops: {hud.hoopsScore}
                </span>
              )}
            </div>
          </div>

          {/* Top-Center Compass */}
          <div className="compass-wrap hud-chrome" aria-label="Compass heading">
            <Compass size={13} />
            <span>{hud.headingLabel}</span>
            <span style={{ opacity: 0.72 }}>{hud.headingDeg.toString().padStart(3, '0')}°</span>
          </div>

          {/* Top-Right Minimap & Environment Controls */}
          <div className="hud-top-right hud-chrome">
            <Minimap
              playerX={hud.playerX}
              playerY={hud.playerY}
              playerZ={hud.playerZ}
              yaw={hud.yaw}
              discoveredIds={hud.discoveredIds}
              zoneName={hud.zoneName}
            />

            <div className="env-panel">
              <div className="env-row">
                <span>Campus Time</span>
                <span style={{ color: '#ffdfa9', fontWeight: 700 }}>{formatClock(hud.timeOfDay)}</span>
              </div>
              <input
                type="range"
                min={0}
                max={24}
                step={0.1}
                value={hud.timeOfDay}
                onChange={(e) => handleTimeChange(parseFloat(e.target.value))}
                className="time-slider"
                aria-label="Time of day slider"
              />
              <div className="preset-row">
                <button
                  type="button"
                  className={`icon-btn${hud.timeOfDay >= 5 && hud.timeOfDay < 8 ? ' active' : ''}`}
                  onClick={() => handleTimeChange(6.4)}
                  title="Dawn (6:24 AM)"
                >
                  <Sunrise size={11} />
                </button>
                <button
                  type="button"
                  className={`icon-btn${hud.timeOfDay >= 8 && hud.timeOfDay <= 15.5 ? ' active' : ''}`}
                  onClick={() => handleTimeChange(10.2)}
                  title="Day (10:12 AM)"
                >
                  <Sun size={11} />
                </button>
                <button
                  type="button"
                  className={`icon-btn${hud.timeOfDay > 15.5 && hud.timeOfDay < 20.5 ? ' active' : ''}`}
                  onClick={() => handleTimeChange(17.3)}
                  title="Golden Hour (5:18 PM)"
                >
                  <Sunset size={11} />
                </button>
                <button
                  type="button"
                  className={`icon-btn${hud.timeOfDay >= 20.5 || hud.timeOfDay < 5 ? ' active' : ''}`}
                  onClick={() => handleTimeChange(21.5)}
                  title="Night (9:30 PM)"
                >
                  <Moon size={11} />
                </button>
              </div>

              <div className="toggle-grid">
                <button
                  type="button"
                  className={`icon-btn${hud.mode === 'drone' ? ' active' : ''}`}
                  onClick={handleToggleDrone}
                  title="Toggle Drone Fly (V)"
                >
                  <Plane size={11} />
                  Fly (V)
                </button>
                <button
                  type="button"
                  className={`icon-btn${hud.mode === 'scooter' ? ' active' : ''}`}
                  onClick={handleToggleScooter}
                  title="Toggle E-Scooter (F)"
                >
                  <Bike size={11} />
                  Scoot (F)
                </button>
                <button
                  type="button"
                  className={`icon-btn${hud.chillMusicOn ? ' active' : ''}`}
                  onClick={handleToggleChillMusic}
                  title="Toggle Chill Campus Ambient Music (B)"
                >
                  <Music size={11} />
                  Music (B)
                </button>
                <button
                  type="button"
                  className={`icon-btn${hud.concertMode ? ' concert-active' : ''}`}
                  onClick={handleToggleConcert}
                  title="Show / Hide Oneiros Fest Stage"
                >
                  <Music size={11} />
                  Oneiros
                </button>
                <button
                  type="button"
                  className={`icon-btn${!hud.muted ? ' active' : ''}`}
                  onClick={handleToggleMute}
                  title="Toggle Audio (M)"
                >
                  {hud.muted ? <VolumeX size={11} /> : <Volume2 size={11} />}
                  Audio (M)
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={togglePhotoMode}
                  title="Hide HUD for clean screenshots (P)"
                >
                  <Camera size={11} />
                  Photo (P)
                </button>
              </div>
            </div>
          </div>

          {/* Center Reticle */}
          {!drawerOpen && <div className="reticle hud-chrome" aria-hidden="true" />}

          {/* Interaction Prompt */}
          {!drawerOpen && hud.activePrompt && (
            <button
              type="button"
              className="interact-prompt hud-chrome"
              onClick={() => engineRef.current?.triggerInteract()}
              style={{ pointerEvents: 'auto', cursor: 'pointer' }}
            >
              <span className="kbd" style={{ marginRight: 2 }}>E</span>
              <span>{hud.activePrompt}</span>
            </button>
          )}

          {/* Landmark Discovery Toast */}
          {hud.toast && (
            <div key={hud.toast.id} className="discovery-toast hud-chrome" role="status">
              <div className="toast-kicker">{hud.toast.kicker}</div>
              <div className="toast-title">{hud.toast.title}</div>
              <div className="toast-body">{hud.toast.body}</div>
            </div>
          )}

          {/* Bottom Fast-Travel Dock */}
          <div className="hud-bottom hud-chrome">
            <div className="tp-dock-shell" role="navigation" aria-label="Quick fast travel">
              <button
                type="button"
                className="tp-pill"
                onClick={toggleDrawer}
                style={{
                  background: 'rgba(212, 101, 59, 0.34)',
                  borderColor: 'var(--sand-gold)',
                  flexShrink: 0,
                }}
              >
                <MapIcon size={12} />
                Map (T)
              </button>
              <button
                type="button"
                className="tp-dock-arrow"
                onClick={() => handleScrollDock(-1)}
                aria-label="Scroll landmarks left"
              >
                <ChevronLeft size={14} />
              </button>
              <div className="tp-dock-wrap">
                <div ref={dockRef} className="tp-dock">
                  {LANDMARKS.map((lm) => {
                    const isDisc = discoveredSet.has(lm.id);
                    return (
                      <button
                        key={lm.id}
                        type="button"
                        className={`tp-pill${isDisc ? ' discovered' : ''}`}
                        onClick={() => handleTeleport(lm.id)}
                      >
                        <span
                          className="tp-pill-dot"
                          style={{ backgroundColor: isDisc ? '#fbbf24' : lm.color }}
                        />
                        {lm.shortName}
                      </button>
                    );
                  })}
                </div>
              </div>
              <button
                type="button"
                className="tp-dock-arrow"
                onClick={() => handleScrollDock(1)}
                aria-label="Scroll landmarks right"
              >
                <ChevronRight size={14} />
              </button>
            </div>
            <div className="click-hint">
              {hud.pointerLocked
                ? 'ESC to release cursor • WASD move • Shift sprint • E interact • T map'
                : 'Drag or click canvas to look • WASD move • V drone • F e-scooter • P photo'}
            </div>
          </div>

          {/* Photo Mode Exit Pill */}
          <button
            type="button"
            className="photo-exit-pill"
            onClick={togglePhotoMode}
          >
            <Camera size={14} />
            Exit Photo Mode (P)
          </button>

          {/* Teleport Drawer */}
          <TeleportDrawer
            open={drawerOpen}
            discoveredIds={hud.discoveredIds}
            onSelect={handleTeleport}
            onClose={() => setDrawerOpen(false)}
          />
        </div>
      )}
    </main>
  );
}
