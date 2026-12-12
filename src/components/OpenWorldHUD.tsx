import React, { useEffect, useMemo, useRef } from 'react';
import {
  Compass,
  Feather,
  LogOut,
  Map as MapIcon,
  MapPin,
  MessageSquare,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Sun,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  groundHeightAt,
  OPEN_WORLD_RADIUS,
  OPEN_WORLD_WATER_LEVEL,
  OpenWorldBlueprint,
  OpenWorldNpcDef,
  OpenWorldPortalDef,
  OpenWorldWaystoneDef,
  riverCenterAndDepth,
} from '../game/openWorldEngine';
import { AccountRole, PartyMemberTelemetry } from '../game/types';

export type SkyTimePreset = 'day' | 'sunset' | 'dawn' | 'dusk';

export const SKY_PRESET_LABELS: Record<SkyTimePreset, string> = {
  day: 'Radiant Day',
  sunset: 'Golden Sunset',
  dawn: 'Azure Dawn',
  dusk: 'Starlit Dusk',
};

export interface OpenWorldHudState {
  hp: number;
  maxHp: number;
  stamina: number;
  gliding: boolean;
  swimming: boolean;
  surge: number;
  surgeActive: boolean;
  shardsEarned: number;
  keyCount: number;
  speedMs: number;
  altitudeM: number;
  playerX: number;
  playerZ: number;
  camYaw: number;
  biomeName: string;
  biomeSubtitle: string;
  biomeAccent: string;
  dashReady: boolean;
  nearPortal: OpenWorldPortalDef | null;
  nearWaystone: OpenWorldWaystoneDef | null;
  nearNpc: OpenWorldNpcDef | null;
}

interface OpenWorldHUDProps {
  hud: OpenWorldHudState;
  blueprint: OpenWorldBlueprint;
  discoveredWaystones: string[];
  collectedKeys: string[];
  partyMembers: PartyMemberTelemetry[];
  myUid?: string;
  displayName: string;
  accountRole: AccountRole;
  skyPreset: SkyTimePreset;
  mapOpen: boolean;
  showControlsStrip: boolean;
  zenMode: boolean;
  muted: boolean;
  discoveryBanner: { title: string; detail: string } | null;
  activeDialogue: { npc: OpenWorldNpcDef; lineIndex: number } | null;
  onToggleMap: () => void;
  onCycleSky: () => void;
  onToggleControls: () => void;
  onToggleZen: () => void;
  onResetPosition: () => void;
  onToggleMute: () => void;
  onExitOpenWorld: () => void;
  onFastTravel: (ws: OpenWorldWaystoneDef) => void;
  onEnterPortal: (portal: OpenWorldPortalDef) => void;
  onAdvanceDialogue: () => void;
  onCloseDialogue: () => void;
}

function wrapAngleRad(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

function bakeContinentMapCanvas(size: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const img = ctx.createImageData(size, size);
  const worldSpan = OPEN_WORLD_RADIUS * 2.18;

  for (let py = 0; py < size; py++) {
    const wz = ((py / size) - 0.5) * worldSpan;
    for (let px = 0; px < size; px++) {
      const wx = ((px / size) - 0.5) * worldSpan;
      const h = groundHeightAt(wx, wz);
      const river = riverCenterAndDepth(wx, wz);
      const r = Math.hypot(wx, wz);
      const idx = (py * size + px) * 4;

      let cr = 12;
      let cg = 58;
      let cb = 92;

      if (h <= OPEN_WORLD_WATER_LEVEL || river.depth > 1.2) {
        // Ocean / River azure
        const depthTint = Math.max(0, Math.min(1, (OPEN_WORLD_WATER_LEVEL - h) / 4));
        cr = Math.round(22 - depthTint * 12);
        cg = Math.round(108 - depthTint * 42);
        cb = Math.round(158 - depthTint * 48);
      } else if (h < OPEN_WORLD_WATER_LEVEL + 0.9) {
        // Sandy shore
        cr = 186;
        cg = 172;
        cb = 136;
      } else {
        // Land tinted by biome region + elevation contour
        const elevShade = Math.max(0, Math.min(35, Math.round(h * 2.1)));
        if (r < 30) {
          cr = 95;
          cg = 108;
          cb = 122;
        } else if (wz < -28 && Math.abs(wx) <= Math.abs(wz) * 1.25) {
          cr = 46 + elevShade;
          cg = 128 + elevShade;
          cb = 70 + elevShade;
        } else if (wx > 30 && Math.abs(wx) >= Math.abs(wz) * 0.8) {
          cr = 34 + elevShade;
          cg = 118 + elevShade;
          cb = 148 + elevShade;
        } else if (wx < -30 && Math.abs(wx) >= Math.abs(wz) * 0.8) {
          cr = 72 + elevShade;
          cg = 74 + elevShade;
          cb = 148 + elevShade;
        } else if (wz > 128) {
          cr = 76 + elevShade;
          cg = 44 + elevShade;
          cb = 112 + elevShade;
        } else {
          cr = 120 + elevShade;
          cg = 68 + Math.round(elevShade * 0.6);
          cb = 42;
        }
      }

      img.data[idx] = Math.min(255, cr);
      img.data[idx + 1] = Math.min(255, cg);
      img.data[idx + 2] = Math.min(255, cb);
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

export const OpenWorldHUD: React.FC<OpenWorldHUDProps> = ({
  hud,
  blueprint,
  discoveredWaystones,
  collectedKeys,
  partyMembers,
  myUid,
  displayName,
  accountRole,
  skyPreset,
  mapOpen,
  showControlsStrip,
  zenMode,
  muted,
  discoveryBanner,
  activeDialogue,
  onToggleMap,
  onCycleSky,
  onToggleControls,
  onToggleZen,
  onResetPosition,
  onToggleMute,
  onExitOpenWorld,
  onFastTravel,
  onEnterPortal,
  onAdvanceDialogue,
  onCloseDialogue,
}) => {
  const miniMapRef = useRef<HTMLCanvasElement | null>(null);
  const fullMapRef = useRef<HTMLCanvasElement | null>(null);

  const baseMapCanvas = useMemo(() => {
    if (typeof document === 'undefined') return null;
    return bakeContinentMapCanvas(256);
  }, []);

  // Camera azimuth in world XZ where 0 rad = North (-Z), +pi/2 = East (+X)
  const camAzimuth = Math.atan2(-Math.sin(hud.camYaw), Math.cos(hud.camYaw));

  // Build horizon compass pips
  const compassMarkers = useMemo(() => {
    const markers: Array<{
      id: string;
      label: string;
      kind: 'cardinal' | 'portal' | 'waystone' | 'key';
      relAngle: number;
      distM: number;
      color: string;
    }> = [];

    const cardinals: Array<[string, number]> = [
      ['N', 0],
      ['NE', Math.PI * 0.25],
      ['E', Math.PI * 0.5],
      ['SE', Math.PI * 0.75],
      ['S', Math.PI],
      ['SW', -Math.PI * 0.75],
      ['W', -Math.PI * 0.5],
      ['NW', -Math.PI * 0.25],
    ];
    for (const [label, az] of cardinals) {
      markers.push({
        id: `card_${label}`,
        label,
        kind: 'cardinal',
        relAngle: wrapAngleRad(az - camAzimuth),
        distM: 0,
        color: label === 'N' ? '#fbbf24' : '#94a3b8',
      });
    }

    for (const p of blueprint.portals) {
      const dx = p.x - hud.playerX;
      const dz = p.z - hud.playerZ;
      const dist = Math.round(Math.hypot(dx, dz));
      const az = Math.atan2(dx, -dz);
      markers.push({
        id: p.id,
        label: p.label,
        kind: 'portal',
        relAngle: wrapAngleRad(az - camAzimuth),
        distM: dist,
        color: p.color,
      });
    }

    for (const ws of blueprint.waystones) {
      const dx = ws.x - hud.playerX;
      const dz = ws.z - hud.playerZ;
      const dist = Math.round(Math.hypot(dx, dz));
      if (dist > 180) continue;
      const az = Math.atan2(dx, -dz);
      markers.push({
        id: ws.id,
        label: ws.name,
        kind: 'waystone',
        relAngle: wrapAngleRad(az - camAzimuth),
        distM: dist,
        color: discoveredWaystones.includes(ws.id) ? '#38bdf8' : '#f8fafc',
      });
    }

    return markers.filter((m) => Math.abs(m.relAngle) <= 1.15);
  }, [blueprint.portals, blueprint.waystones, camAzimuth, discoveredWaystones, hud.playerX, hud.playerZ]);

  // Draw live Mini-Map
  useEffect(() => {
    const canvas = miniMapRef.current;
    if (!canvas || !baseMapCanvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const S = canvas.width;
    const worldSpan = OPEN_WORLD_RADIUS * 2.18;
    const scalePx = S / worldSpan;

    ctx.clearRect(0, 0, S, S);
    ctx.save();
    ctx.beginPath();
    ctx.arc(S / 2, S / 2, S / 2 - 1, 0, Math.PI * 2);
    ctx.clip();

    // Rotate radar around player position & camera heading
    ctx.fillStyle = '#0c4a6e';
    ctx.fillRect(0, 0, S, S);

    ctx.save();
    ctx.translate(S / 2, S / 2);
    ctx.rotate(-camAzimuth);
    const zoom = 1.65;
    ctx.scale(zoom, zoom);
    ctx.drawImage(
      baseMapCanvas,
      -S / 2 - hud.playerX * scalePx,
      -S / 2 - hud.playerZ * scalePx,
      S,
      S
    );

    // Draw Waystones
    for (const ws of blueprint.waystones) {
      const wx = (ws.x - hud.playerX) * scalePx;
      const wy = (ws.z - hud.playerZ) * scalePx;
      ctx.fillStyle = discoveredWaystones.includes(ws.id) ? '#38bdf8' : '#e2e8f0';
      ctx.beginPath();
      ctx.moveTo(wx, wy - 4);
      ctx.lineTo(wx + 3.2, wy);
      ctx.lineTo(wx, wy + 4);
      ctx.lineTo(wx - 3.2, wy);
      ctx.closePath();
      ctx.fill();
    }

    // Draw Portals
    for (const p of blueprint.portals) {
      const px = (p.x - hud.playerX) * scalePx;
      const py = (p.z - hud.playerZ) * scalePx;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(px, py, p.islandId ? 2.8 : 3.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // Draw Uncollected Keys
    for (const c of blueprint.collectibles) {
      if (c.kind !== 'key' || collectedKeys.includes(c.id)) continue;
      const kx = (c.x - hud.playerX) * scalePx;
      const ky = (c.z - hud.playerZ) * scalePx;
      ctx.fillStyle = '#fbbf24';
      ctx.fillRect(kx - 2.2, ky - 2.2, 4.4, 4.4);
    }

    // Draw Live Party Members
    for (const mate of partyMembers) {
      if (myUid && mate.uid === myUid) continue;
      const mx = (mate.x - hud.playerX) * scalePx;
      const mz = ((typeof mate.z === 'number' ? mate.z : 0) - hud.playerZ) * scalePx;
      ctx.fillStyle = '#34d399';
      ctx.beginPath();
      ctx.arc(mx, mz, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Player cone & chevron at center pointing straight up (forward view)
    ctx.fillStyle = 'rgba(251, 191, 36, 0.22)';
    ctx.beginPath();
    ctx.moveTo(S / 2, S / 2);
    ctx.arc(S / 2, S / 2, S * 0.34, -Math.PI / 2 - 0.45, -Math.PI / 2 + 0.45);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#fbbf24';
    ctx.beginPath();
    ctx.moveTo(S / 2, S / 2 - 6);
    ctx.lineTo(S / 2 + 4.5, S / 2 + 4.5);
    ctx.lineTo(S / 2, S / 2 + 2);
    ctx.lineTo(S / 2 - 4.5, S / 2 + 4.5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }, [
    baseMapCanvas,
    blueprint.collectibles,
    blueprint.portals,
    blueprint.waystones,
    camAzimuth,
    collectedKeys,
    discoveredWaystones,
    hud.playerX,
    hud.playerZ,
    myUid,
    partyMembers,
  ]);

  // Draw Full Interactive Continent Map when open
  useEffect(() => {
    if (!mapOpen) return;
    const canvas = fullMapRef.current;
    if (!canvas || !baseMapCanvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const S = canvas.width;
    const worldSpan = OPEN_WORLD_RADIUS * 2.18;
    const toPx = (wx: number, wz: number) => ({
      x: ((wx / worldSpan) + 0.5) * S,
      y: ((wz / worldSpan) + 0.5) * S,
    });

    ctx.clearRect(0, 0, S, S);
    ctx.drawImage(baseMapCanvas, 0, 0, S, S);

    // Subtle grid lines
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 6; i++) {
      const p = (S / 6) * i;
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, S);
      ctx.moveTo(0, p);
      ctx.lineTo(S, p);
      ctx.stroke();
    }

    // Bridges
    for (const br of blueprint.bridges) {
      const p = toPx(br.x, br.z);
      ctx.fillStyle = '#e7e5e4';
      ctx.fillRect(p.x - 6, p.y - 3, 12, 6);
    }

    // Biome Labels
    ctx.font = '600 12px sans-serif';
    ctx.textAlign = 'center';
    const regionLabels: Array<[string, number, number, string]> = [
      ['Verdant Valley', 0, -140, '#bbf7d0'],
      ['Crystal Sanctum', 152, -16, '#bae6fd'],
      ['Skyward Headlands', -148, -10, '#ddd6fe'],
      ['Ember Caldera', 62, 108, '#fed7aa'],
      ['Void Citadel', -18, 190, '#e9d5ff'],
    ];
    for (const [label, lx, lz, col] of regionLabels) {
      const p = toPx(lx, lz);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
      ctx.fillText(label, p.x + 1, p.y + 1);
      ctx.fillStyle = col;
      ctx.fillText(label, p.x, p.y);
    }

    // Uncollected Keys
    for (const c of blueprint.collectibles) {
      if (c.kind !== 'key' || collectedKeys.includes(c.id)) continue;
      const p = toPx(c.x, c.z);
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath();
      ctx.arc(p.x, p.y, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // Portals
    for (const pt of blueprint.portals) {
      const p = toPx(pt.x, pt.z);
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // Waystones
    for (const ws of blueprint.waystones) {
      const unlocked = discoveredWaystones.includes(ws.id);
      const p = toPx(ws.x, ws.z);
      ctx.fillStyle = unlocked ? '#38bdf8' : '#94a3b8';
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - 7);
      ctx.lineTo(p.x + 6, p.y);
      ctx.lineTo(p.x, p.y + 7);
      ctx.lineTo(p.x - 6, p.y);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // Player Marker
    const pl = toPx(hud.playerX, hud.playerZ);
    ctx.save();
    ctx.translate(pl.x, pl.y);
    ctx.rotate(camAzimuth);
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath();
    ctx.moveTo(0, -8);
    ctx.lineTo(6, 6);
    ctx.lineTo(0, 3);
    ctx.lineTo(-6, 6);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
  }, [
    baseMapCanvas,
    blueprint.bridges,
    blueprint.collectibles,
    blueprint.portals,
    blueprint.waystones,
    camAzimuth,
    collectedKeys,
    discoveredWaystones,
    hud.playerX,
    hud.playerZ,
    mapOpen,
  ]);

  const portalReqKeys = hud.nearPortal?.requiredKeys || 0;
  const portalUnlocked = !hud.nearPortal || portalReqKeys === 0 || hud.keyCount >= portalReqKeys;

  return (
    <div className="pointer-events-none absolute inset-0 z-20 flex flex-col justify-between p-3 sm:p-4">
      {/* TOP BAND: Left Stats | Center Open-World Compass | Right Minimap & Controls */}
      <div className="flex items-start justify-between gap-3">
        {/* Top-Left Runner Vitals & Stamina */}
        {!zenMode ? (
          <div className="pointer-events-auto bg-slate-950/85 border border-slate-800 rounded-xl px-3.5 py-2.5 space-y-2 max-w-[265px]">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-1" aria-label="Health">
                {Array.from({ length: hud.maxHp }).map((_, i) => (
                  <span
                    key={i}
                    className={`w-3 h-3 rounded-sm transition-colors ${
                      i < hud.hp ? 'bg-emerald-400' : 'bg-slate-700'
                    }`}
                  />
                ))}
              </div>
              <span
                className="inline-flex items-center gap-1 text-[11px] text-emerald-300 font-medium"
                title={`Verified ${accountRole.toUpperCase()} · ${displayName}`}
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                Shield
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 text-[11px]">
              <div className="space-y-1">
                <div className="flex items-center justify-between text-slate-300">
                  <span className="inline-flex items-center gap-1">
                    <Feather className="w-3 h-3 text-emerald-300" />
                    {hud.gliding ? 'Gliding' : 'Stamina'}
                  </span>
                  <span className="font-mono tabular-nums">{Math.round(hud.stamina)}%</span>
                </div>
                <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden">
                  <div
                    className={`h-full transition-all duration-100 ${
                      hud.stamina < 25 ? 'bg-amber-400' : 'bg-emerald-400'
                    }`}
                    style={{ width: `${Math.max(0, Math.min(100, hud.stamina))}%` }}
                  />
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-slate-300">
                  <span>Surge</span>
                  <span className="font-mono tabular-nums">
                    {hud.surgeActive ? 'ON' : `${hud.surge}%`}
                  </span>
                </div>
                <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden">
                  <div
                    className={`h-full transition-all duration-100 ${
                      hud.surgeActive || hud.surge >= 100 ? 'bg-amber-400' : 'bg-sky-400'
                    }`}
                    style={{ width: `${hud.surgeActive ? 100 : hud.surge}%` }}
                  />
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-300 pt-0.5 border-t border-slate-800/80">
              <span className="text-amber-300">{hud.keyCount}/5 Keys</span>
              <span className="text-sky-300">+{hud.shardsEarned} Shards</span>
              <span>{hud.speedMs.toFixed(1)} m/s</span>
            </div>
          </div>
        ) : (
          <div />
        )}

        {/* Top-Center Horizon Compass Strip (always crisp even in open exploration!) */}
        {!zenMode && (
          <div className="hidden md:flex flex-col items-center gap-1 min-w-[380px] max-w-[480px] flex-1">
            <div className="relative w-full h-9 bg-slate-950/85 border border-slate-800 rounded-xl overflow-hidden px-3">
              <div className="absolute left-1/2 top-0 bottom-0 w-px bg-amber-400/70 -translate-x-1/2" />
              {compassMarkers.map((m) => {
                const pct = 50 + (m.relAngle / 1.1) * 48;
                return (
                  <div
                    key={m.id}
                    className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 flex flex-col items-center pointer-events-none"
                    style={{ left: `${pct}%` }}
                  >
                    {m.kind === 'cardinal' ? (
                      <span
                        className="text-[11px] font-mono font-bold tracking-wider"
                        style={{ color: m.color }}
                      >
                        {m.label}
                      </span>
                    ) : (
                      <div className="flex items-center gap-0.5">
                        <span
                          className={`inline-block w-2 h-2 ${
                            m.kind === 'waystone' ? 'rotate-45' : 'rounded-full'
                          }`}
                          style={{ backgroundColor: m.color }}
                        />
                        {m.distM <= 140 && (
                          <span className="text-[10px] font-mono text-slate-200">
                            {m.distM}m
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            <div className="flex items-center gap-2 bg-slate-950/80 border border-slate-800/90 rounded-lg px-3 py-1 text-xs">
              <Compass className="w-3.5 h-3.5 shrink-0" style={{ color: hud.biomeAccent }} />
              <span className="font-semibold text-white whitespace-nowrap">{hud.biomeName}</span>
              <span className="text-slate-400 truncate max-w-[220px]">· {hud.biomeSubtitle}</span>
            </div>
          </div>
        )}

        {/* Top-Right Minimap & Action Toolbar */}
        <div className="pointer-events-auto flex items-start gap-2.5">
          <div className="flex flex-wrap items-center justify-end gap-1.5 bg-slate-950/85 border border-slate-800 rounded-xl p-1.5">
            {!zenMode && (
              <>
                <button
                  type="button"
                  onClick={onToggleMap}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-sky-300 text-xs font-medium whitespace-nowrap"
                  title="Open Continent Map & Fast Travel (M)"
                >
                  <MapIcon className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Map</span>
                </button>
                <button
                  type="button"
                  onClick={onCycleSky}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-amber-300 text-xs font-medium whitespace-nowrap"
                  title="Cycle Sky Time of Day (T)"
                >
                  <Sun className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{SKY_PRESET_LABELS[skyPreset]}</span>
                </button>
                <button
                  type="button"
                  onClick={onResetPosition}
                  className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-200"
                  title="Return to Sanctuary Summit"
                  aria-label="Reset Position"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={onToggleMute}
                  className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-200"
                  title={muted ? 'Unmute Audio' : 'Mute Audio'}
                  aria-label="Toggle Mute"
                >
                  {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onToggleZen}
              className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-200 text-xs font-medium whitespace-nowrap"
              title="Toggle Clean Vista Mode (H)"
            >
              {zenMode ? 'Show HUD (H)' : 'Zen (H)'}
            </button>
            <button
              type="button"
              onClick={onExitOpenWorld}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              Exit
            </button>
          </div>

          {!zenMode && (
            <button
              type="button"
              onClick={onToggleMap}
              title="Click to open Full Continent Map (M)"
              className="hidden sm:block relative rounded-full border-2 border-slate-700 hover:border-amber-400 bg-slate-950 overflow-hidden shadow-lg transition-colors shrink-0"
            >
              <canvas ref={miniMapRef} width={116} height={116} className="block w-[116px] h-[116px]" />
              <span className="absolute top-1 left-1/2 -translate-x-1/2 text-[9px] font-mono font-bold text-amber-300 bg-slate-950/80 px-1 rounded">
                M
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Discovery Toast Banner */}
      {discoveryBanner && !zenMode && (
        <div className="self-center bg-slate-950/90 border border-amber-400/60 rounded-xl px-5 py-3 text-center shadow-xl max-w-md">
          <p className="text-[11px] font-medium text-amber-300">Location Discovered</p>
          <p className="text-base font-display font-bold text-white">{discoveryBanner.title}</p>
          <p className="text-xs text-slate-300">{discoveryBanner.detail}</p>
        </div>
      )}

      {/* BOTTOM BAND: Context Prompts / NPC Dialogue / Collapsible Controls Strip */}
      <div className="flex flex-col items-center gap-2">
        {activeDialogue && (
          <div className="pointer-events-auto w-full max-w-2xl bg-slate-950/92 border border-sky-400/50 rounded-xl px-4 py-3.5 shadow-2xl space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs">
                <MessageSquare className="w-4 h-4 text-sky-400" />
                <span className="font-semibold text-white">{activeDialogue.npc.name}</span>
                <span className="text-slate-400">· {activeDialogue.npc.title}</span>
              </div>
              <button
                type="button"
                onClick={onCloseDialogue}
                className="p-1 text-slate-400 hover:text-white"
                aria-label="Close dialogue"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-sm text-slate-100 leading-relaxed">
              {activeDialogue.npc.lines[activeDialogue.lineIndex]}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={onAdvanceDialogue}
                className="px-3.5 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold"
              >
                {activeDialogue.lineIndex + 1 < activeDialogue.npc.lines.length
                  ? 'Next (E)'
                  : 'Done (E)'}
              </button>
            </div>
          </div>
        )}

        {!activeDialogue && !zenMode && hud.nearPortal && (
          <div className="pointer-events-auto w-full max-w-2xl bg-slate-950/90 border border-amber-500/50 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-xs">
              <Sparkles className="w-4 h-4 text-amber-400 shrink-0" />
              <div>
                <p className="font-semibold text-white">{hud.nearPortal.label}</p>
                <p className="text-slate-300">
                  {portalUnlocked
                    ? `${hud.nearPortal.subtitle} · Press E or Enter`
                    : `Sealed Vault · Collect ${portalReqKeys} Keys (${hud.keyCount}/${portalReqKeys})`}
                </p>
              </div>
            </div>
            {portalUnlocked ? (
              <button
                type="button"
                onClick={() => hud.nearPortal && onEnterPortal(hud.nearPortal)}
                className="px-4 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold whitespace-nowrap shrink-0"
              >
                Enter {hud.nearPortal.label}
              </button>
            ) : (
              <span className="px-3.5 py-1.5 rounded-lg bg-slate-800 text-slate-300 text-xs font-medium whitespace-nowrap shrink-0">
                Needs {portalReqKeys} Keys ({hud.keyCount}/{portalReqKeys})
              </span>
            )}
          </div>
        )}

        {!activeDialogue && !zenMode && !hud.nearPortal && hud.nearNpc && (
          <div className="pointer-events-auto bg-slate-950/90 border border-sky-400/50 rounded-xl px-4 py-2 flex items-center gap-3 text-xs">
            <MessageSquare className="w-4 h-4 text-sky-400" />
            <span className="text-white font-medium">
              Press <kbd className="font-mono px-1.5 py-0.5 rounded bg-slate-800">E</kbd> to talk to{' '}
              {hud.nearNpc.name}
            </span>
          </div>
        )}

        {!activeDialogue && !zenMode && !hud.nearPortal && !hud.nearNpc && hud.nearWaystone && (
          <div className="bg-slate-950/88 border border-sky-400/40 rounded-xl px-4 py-2 flex items-center gap-2.5 text-xs">
            <MapPin className="w-3.5 h-3.5 text-sky-400" />
            <span className="text-slate-100 font-medium">
              Waystone: {hud.nearWaystone.name} · Press{' '}
              <kbd className="font-mono px-1.5 py-0.5 rounded bg-slate-800">M</kbd> for Fast Travel
            </span>
          </div>
        )}

        {!zenMode && (
          <div className="pointer-events-auto hidden sm:flex items-center gap-3 bg-slate-950/80 border border-slate-800 rounded-xl px-3.5 py-1.5 text-[11px] text-slate-300">
            <button
              type="button"
              onClick={onToggleControls}
              className="text-amber-300 font-semibold hover:text-amber-200 whitespace-nowrap"
            >
              {showControlsStrip ? 'Hide Keys' : 'Controls'}
            </button>
            {showControlsStrip && (
              <>
                <span aria-hidden="true">·</span>
                <span>Move: WASD</span>
                <span>·</span>
                <span>Sprint: Shift</span>
                <span>·</span>
                <span>Jump / Glide: Space or G</span>
                <span>·</span>
                <span>Dash: K / F</span>
                <span>·</span>
                <span>Spin: X</span>
                <span>·</span>
                <span>Look: Drag / Q·R</span>
                <span>·</span>
                <span>Map: M</span>
              </>
            )}
          </div>
        )}
      </div>

      {/* FULL INTERACTIVE CONTINENT MAP OVERLAY [M] */}
      {mapOpen && (
        <div className="pointer-events-auto fixed inset-0 z-50 bg-slate-950/90 flex items-center justify-center p-4">
          <div className="w-full max-w-[920px] bg-slate-900 border border-slate-700 rounded-2xl overflow-hidden grid grid-cols-1 md:grid-cols-12 shadow-2xl">
            <div className="md:col-span-7 p-4 bg-slate-950 flex flex-col items-center justify-center gap-2">
              <canvas
                ref={fullMapRef}
                width={480}
                height={480}
                className="w-full max-w-[460px] aspect-square rounded-xl border border-slate-800"
              />
              <div className="flex flex-wrap items-center justify-center gap-4 text-[11px] text-slate-400">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-400" />
                  You & Keys
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rotate-45 bg-sky-400" />
                  Waystone
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" />
                  Biome Gates
                </span>
              </div>
            </div>

            <div className="md:col-span-5 p-5 flex flex-col justify-between gap-4 border-t md:border-t-0 md:border-l border-slate-800">
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-lg font-display font-bold text-white">
                      Aetheria Continent Map
                    </h2>
                    <p className="text-xs text-slate-400">
                      Discovered {discoveredWaystones.length}/{blueprint.waystones.length} Waystones · {collectedKeys.length}/5 Keys
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onToggleMap}
                    className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200"
                    aria-label="Close Map"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
                  <p className="text-xs font-semibold text-slate-300">Fast-Travel Waystones</p>
                  {blueprint.waystones.map((ws) => {
                    const unlocked = discoveredWaystones.includes(ws.id);
                    const dist = Math.round(Math.hypot(ws.x - hud.playerX, ws.z - hud.playerZ));
                    return (
                      <div
                        key={ws.id}
                        className="flex items-center justify-between gap-2 bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-white truncate">{ws.name}</p>
                          <p className="text-[11px] text-slate-400 truncate">
                            {ws.region} · {dist}m away
                          </p>
                        </div>
                        {unlocked ? (
                          <button
                            type="button"
                            onClick={() => onFastTravel(ws)}
                            className="px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold whitespace-nowrap shrink-0"
                          >
                            Fast Travel
                          </button>
                        ) : (
                          <span className="px-2.5 py-1 rounded-lg bg-slate-800 text-slate-500 text-[11px] whitespace-nowrap shrink-0">
                            Undiscovered
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              <button
                type="button"
                onClick={onToggleMap}
                className="w-full py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold"
              >
                Return to World (M / Esc)
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
