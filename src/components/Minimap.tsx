'use client';

import { useEffect, useRef } from 'react';
import {
  MUJ_MAP_BOUNDS,
  REAL_BUILDINGS,
  REAL_PITCHES,
  REAL_ROADS,
  type OsmBuildingCategory,
} from '@/engine/data/mujRealMap';
import { LANDMARKS } from '@/engine/systems/landmarks';

interface MinimapProps {
  playerX: number;
  playerY: number;
  playerZ: number;
  yaw: number;
  discoveredIds: string[];
  zoneName: string;
}

const SIZE = 176;
const PAD = 8;
const WORLD_W = MUJ_MAP_BOUNDS.maxX - MUJ_MAP_BOUNDS.minX;
const WORLD_H = MUJ_MAP_BOUNDS.maxZ - MUJ_MAP_BOUNDS.minZ;
const SCALE = (SIZE - PAD * 2) / Math.max(WORLD_W, WORLD_H);
const OFFSET_X = (SIZE - WORLD_W * SCALE) / 2;
const OFFSET_Y = (SIZE - WORLD_H * SCALE) / 2;

function worldToMap(x: number, z: number): { mx: number; my: number } {
  return {
    mx: OFFSET_X + (x - MUJ_MAP_BOUNDS.minX) * SCALE,
    my: OFFSET_Y + (z - MUJ_MAP_BOUNDS.minZ) * SCALE,
  };
}

function getBuildingColor(cat: OsmBuildingCategory): { fill: string; stroke?: string } | null {
  switch (cat) {
    case 'dome':
      return { fill: '#ea580c', stroke: '#ffdba9' };
    case 'oldmess':
      return { fill: '#f59e0b', stroke: '#fde68a' };
    case 'hostel_boys':
      return { fill: 'rgba(56, 189, 248, 0.72)', stroke: 'rgba(186, 230, 253, 0.45)' };
    case 'hostel_girls':
      return { fill: 'rgba(244, 114, 182, 0.72)', stroke: 'rgba(251, 207, 232, 0.45)' };
    case 'mess_ghs':
      return { fill: 'rgba(250, 204, 21, 0.85)', stroke: 'rgba(254, 240, 138, 0.55)' };
    case 'ab1':
    case 'ab2':
    case 'ab3':
    case 'lhc':
    case 'nbc':
    case 'auditorium':
    case 'knowledge':
      return { fill: 'rgba(218, 162, 112, 0.78)', stroke: 'rgba(255, 228, 196, 0.4)' };
    case 'workshop':
      return { fill: 'rgba(196, 148, 108, 0.66)', stroke: 'rgba(255, 228, 196, 0.28)' };
    case 'pool_house':
      return null;
    case 'faculty':
      return { fill: 'rgba(203, 213, 225, 0.55)' };
    case 'subway':
      return { fill: 'rgba(167, 139, 250, 0.82)' };
    default:
      return { fill: 'rgba(148, 163, 184, 0.42)' };
  }
}

function getPitchStyle(sport: string): { fill: string; stroke?: string } | null {
  switch (sport) {
    case 'cricket':
    case 'soccer':
    case 'american_football':
      return { fill: 'rgba(46, 142, 74, 0.62)', stroke: 'rgba(134, 239, 172, 0.35)' };
    case 'running':
      return { fill: 'rgba(190, 72, 52, 0.58)', stroke: 'rgba(252, 165, 165, 0.32)' };
    case 'swimming':
      return null;
    case 'basketball':
      return { fill: 'rgba(217, 119, 6, 0.58)', stroke: 'rgba(253, 224, 71, 0.32)' };
    case 'tennis':
      return { fill: 'rgba(20, 184, 166, 0.56)', stroke: 'rgba(153, 246, 228, 0.32)' };
    case 'badminton':
    case 'volleyball':
      return { fill: 'rgba(59, 130, 246, 0.52)', stroke: 'rgba(191, 219, 254, 0.28)' };
    default:
      return { fill: 'rgba(74, 138, 92, 0.5)' };
  }
}

function drawPolygon(
  ctx: CanvasRenderingContext2D,
  polygon: readonly [number, number][],
  fill: string,
  stroke?: string,
  lineWidth = 0.55
): void {
  if (polygon.length < 3) return;
  ctx.beginPath();
  const first = worldToMap(polygon[0][0], polygon[0][1]);
  ctx.moveTo(first.mx, first.my);
  for (let i = 1; i < polygon.length; i++) {
    const pt = worldToMap(polygon[i][0], polygon[i][1]);
    ctx.lineTo(pt.mx, pt.my);
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
}

function renderStaticBase(dpr: number): HTMLCanvasElement {
  const off = document.createElement('canvas');
  off.width = SIZE * dpr;
  off.height = SIZE * dpr;
  const ctx = off.getContext('2d');
  if (!ctx) return off;

  ctx.save();
  ctx.scale(dpr, dpr);

  // Dark radar background
  const bg = ctx.createRadialGradient(SIZE / 2, SIZE / 2, 10, SIZE / 2, SIZE / 2, SIZE * 0.68);
  bg.addColorStop(0, '#1d1820');
  bg.addColorStop(1, '#0e0b11');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, SIZE, SIZE);

  // Subtle coordinate grid
  ctx.strokeStyle = 'rgba(232, 164, 92, 0.075)';
  ctx.lineWidth = 0.5;
  for (let i = 1; i < 6; i++) {
    const p = (SIZE / 6) * i;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, SIZE);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(SIZE, p);
    ctx.stroke();
  }

  // 1. All Real OSM Pitches & Courts (excluding removed swimming pool)
  for (let i = 0; i < REAL_PITCHES.length; i++) {
    const pitch = REAL_PITCHES[i];
    const style = getPitchStyle(pitch.sport);
    if (!style) continue;
    drawPolygon(ctx, pitch.polygon, style.fill, style.stroke, 0.45);
  }

  // 2. All 195 Real OSM Roads & Walkways
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < REAL_ROADS.length; i++) {
      const road = REAL_ROADS[i];
      if (
        road.points.length < 2 ||
        road.id === 1154143679 ||
        road.id === 1154143680 ||
        road.id === 1154145948 ||
        road.id === 1154145949 ||
        road.id === 1164502067 ||
        road.id === 1245026709 ||
        road.id === 1245026710
      ) continue;
      const isMajor = road.kind === 'road' || road.kind === 'service';
      if ((pass === 0 && isMajor) || (pass === 1 && !isMajor)) continue;

      ctx.beginPath();
      const p0 = worldToMap(road.points[0][0], road.points[0][1]);
      ctx.moveTo(p0.mx, p0.my);
      for (let j = 1; j < road.points.length; j++) {
        const pt = worldToMap(road.points[j][0], road.points[j][1]);
        ctx.lineTo(pt.mx, pt.my);
      }

      if (road.kind === 'road') {
        ctx.strokeStyle = 'rgba(71, 76, 92, 0.92)';
        ctx.lineWidth = Math.max(1.6, road.width * SCALE);
      } else if (road.kind === 'service') {
        ctx.strokeStyle = 'rgba(92, 95, 110, 0.72)';
        ctx.lineWidth = Math.max(1.0, road.width * SCALE);
      } else if (road.kind === 'steps') {
        ctx.strokeStyle = 'rgba(245, 158, 11, 0.65)';
        ctx.lineWidth = 1.25;
      } else {
        ctx.strokeStyle = 'rgba(218, 186, 150, 0.28)';
        ctx.lineWidth = 0.65;
      }
      ctx.stroke();
    }
  }

  // 3. All Real OSM Buildings (excluding removed pool house)
  for (let i = 0; i < REAL_BUILDINGS.length; i++) {
    const b = REAL_BUILDINGS[i];
    const color = getBuildingColor(b.category);
    if (!color) continue;
    drawPolygon(
      ctx,
      b.polygon,
      color.fill,
      color.stroke,
      b.category === 'dome' || b.category === 'oldmess' ? 0.85 : 0.4
    );
  }

  // 4. Dashed Subway Underpass Line (-132, 108) -> (-172, 122)
  const subA = worldToMap(-132, 108);
  const subB = worldToMap(-172, 122);
  ctx.save();
  ctx.strokeStyle = '#c4b5fd';
  ctx.setLineDash([2.5, 2]);
  ctx.lineWidth = 2.1;
  ctx.beginPath();
  ctx.moveTo(subA.mx, subA.my);
  ctx.lineTo(subB.mx, subB.my);
  ctx.stroke();
  ctx.restore();

  // North marker
  ctx.fillStyle = 'rgba(248, 207, 146, 0.9)';
  ctx.font = '700 8px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('N', SIZE / 2, 10);

  ctx.restore();
  return off;
}

export default function Minimap({
  playerX,
  playerY,
  playerZ,
  yaw,
  discoveredIds,
  zoneName,
}: MinimapProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const staticLayerRef = useRef<{ dpr: number; canvas: HTMLCanvasElement } | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== SIZE * dpr || canvas.height !== SIZE * dpr) {
      canvas.width = SIZE * dpr;
      canvas.height = SIZE * dpr;
    }

    if (!staticLayerRef.current || staticLayerRef.current.dpr !== dpr) {
      staticLayerRef.current = { dpr, canvas: renderStaticBase(dpr) };
    }

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(staticLayerRef.current.canvas, 0, 0);

    ctx.scale(dpr, dpr);

    // Dynamic Landmark Dots
    const discSet = new Set(discoveredIds);
    for (let i = 0; i < LANDMARKS.length; i++) {
      const lm = LANDMARKS[i];
      const pt = worldToMap(lm.discoverCenter.x, lm.discoverCenter.z);
      const isDisc = discSet.has(lm.id);
      ctx.beginPath();
      ctx.arc(pt.mx, pt.my, isDisc ? 2.6 : 1.95, 0, Math.PI * 2);
      ctx.fillStyle = isDisc ? '#fbbf24' : 'rgba(255, 255, 255, 0.88)';
      ctx.fill();
      ctx.strokeStyle = isDisc ? '#78350f' : 'rgba(15, 12, 18, 0.9)';
      ctx.lineWidth = 0.7;
      ctx.stroke();
    }

    // Rotating Player FOV Cone & Chevron
    const clampedX = Math.max(MUJ_MAP_BOUNDS.minX, Math.min(MUJ_MAP_BOUNDS.maxX, playerX));
    const clampedZ = Math.max(MUJ_MAP_BOUNDS.minZ, Math.min(MUJ_MAP_BOUNDS.maxZ, playerZ));
    const p = worldToMap(clampedX, clampedZ);
    const inSubway = playerY < -1.5;

    ctx.save();
    ctx.translate(p.mx, p.my);
    ctx.rotate(-yaw);

    // FOV cone pointing North (-Y in canvas space)
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, 20, -Math.PI / 2 - 0.48, -Math.PI / 2 + 0.48);
    ctx.closePath();
    const cone = ctx.createRadialGradient(0, 0, 2, 0, 0, 20);
    cone.addColorStop(0, inSubway ? 'rgba(167, 139, 250, 0.52)' : 'rgba(248, 207, 146, 0.5)');
    cone.addColorStop(1, 'rgba(248, 207, 146, 0)');
    ctx.fillStyle = cone;
    ctx.fill();

    // Chevron
    ctx.beginPath();
    ctx.moveTo(0, -5.8);
    ctx.lineTo(4.2, 4.1);
    ctx.lineTo(0, 1.9);
    ctx.lineTo(-4.2, 4.1);
    ctx.closePath();
    ctx.fillStyle = inSubway ? '#c4b5fd' : '#fff3dc';
    ctx.fill();
    ctx.strokeStyle = '#d4653b';
    ctx.lineWidth = 1.15;
    ctx.stroke();
    ctx.restore();

    ctx.restore();
  }, [playerX, playerY, playerZ, yaw, discoveredIds]);

  const shortZone = zoneName.length > 26 ? `${zoneName.slice(0, 24)}…` : zoneName;

  return (
    <div className="minimap-frame" aria-label="Real-world OpenStreetMap MUJ radar">
      <canvas ref={canvasRef} className="minimap-canvas" />
      <div className="minimap-caption">{shortZone}</div>
    </div>
  );
}
