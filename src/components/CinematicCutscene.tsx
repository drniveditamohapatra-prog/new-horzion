import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Play, Pause, Volume2, VolumeX } from 'lucide-react';
import { sound } from '../game/sound';
import { CutsceneVisual, DialogueLine } from '../game/types';
import { CharacterPortrait } from './Portraits';

interface CinematicCutsceneProps {
  title: string;
  lines: DialogueLine[];
  defaultVisual?: CutsceneVisual;
  musicMuted: boolean;
  onToggleMusic: () => void;
  onComplete: () => void;
}

const CORE_COLORS = ['#10b981', '#38bdf8', '#f59e0b', '#f97316', '#a78bfa'];

export const CinematicCutscene: React.FC<CinematicCutsceneProps> = ({
  title,
  lines,
  defaultVisual = 'valley_run',
  musicMuted,
  onToggleMusic,
  onComplete,
}) => {
  const [index, setIndex] = useState(0);
  const [charCount, setCharCount] = useState(0);
  const [autoPlay, setAutoPlay] = useState(true);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const currentLine = lines[index];
  const activeVisual: CutsceneVisual = currentLine?.visual || defaultVisual;
  const fullText = currentLine?.text || '';
  const isTyping = charCount < fullText.length;

  // Reset typewriter whenever beat changes
  useEffect(() => {
    setCharCount(0);
  }, [index]);

  // Typewriter animation + subtle speaker voice blips
  useEffect(() => {
    if (!currentLine) return;
    if (charCount >= fullText.length) return;

    const timer = window.setTimeout(() => {
      const next = Math.min(fullText.length, charCount + 2);
      setCharCount(next);
      if (next % 6 === 2 && currentLine.text[next - 1] !== ' ') {
        sound.voiceBlip(currentLine.speaker);
      }
    }, 22);

    return () => window.clearTimeout(timer);
  }, [charCount, currentLine, fullText.length]);

  // Auto-advance beats smoothly when Auto-Play is enabled
  useEffect(() => {
    if (!autoPlay || isTyping) return;
    const timer = window.setTimeout(() => {
      if (index + 1 < lines.length) {
        setIndex((i) => i + 1);
      } else {
        onComplete();
      }
    }, 2800);
    return () => window.clearTimeout(timer);
  }, [autoPlay, isTyping, index, lines.length, onComplete]);

  // 60fps animated Canvas illustration per story visual
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = 960;
    const H = 420;
    let raf = 0;
    let startTime: number | null = null;

    const drawScene = (now: number) => {
      if (startTime === null) startTime = now;
      const t = Math.max(0, (now - startTime) / 1000);
      ctx.clearRect(0, 0, W, H);

      if (activeVisual === 'age_of_cores') {
        const sky = ctx.createLinearGradient(0, 0, 0, H);
        sky.addColorStop(0, '#09192b');
        sky.addColorStop(1, '#12343b');
        ctx.fillStyle = sky;
        ctx.fillRect(0, 0, W, H);

        // Floating islands & waterfalls
        const islands = [
          { x: 140, y: 270, w: 180 },
          { x: 420, y: 245, w: 210 },
          { x: 700, y: 280, w: 170 },
        ];
        islands.forEach((isl, idx) => {
          const bob = Math.sin(t * 1.4 + idx) * 6;
          // Waterfall
          ctx.fillStyle = 'rgba(56, 189, 248, 0.35)';
          ctx.fillRect(isl.x + isl.w * 0.45, isl.y + 18 + bob, 18, 160);
          // Island rock
          ctx.fillStyle = '#1e293b';
          ctx.beginPath();
          ctx.moveTo(isl.x, isl.y + bob);
          ctx.lineTo(isl.x + isl.w, isl.y + bob);
          ctx.lineTo(isl.x + isl.w * 0.68, isl.y + 64 + bob);
          ctx.lineTo(isl.x + isl.w * 0.32, isl.y + 58 + bob);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = '#10b981';
          ctx.fillRect(isl.x, isl.y + bob, isl.w, 8);
        });

        // Orbiting 5 Aether Cores in harmony
        const cx = W / 2;
        const cy = 128;
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.25)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(cx, cy, 130, 42, 0, 0, Math.PI * 2);
        ctx.stroke();

        CORE_COLORS.forEach((col, i) => {
          const ang = t * 0.9 + (i * Math.PI * 2) / 5;
          const ox = cx + Math.cos(ang) * 130;
          const oy = cy + Math.sin(ang) * 42;
          ctx.fillStyle = col;
          ctx.beginPath();
          ctx.arc(ox, oy, 11 + Math.sin(t * 3 + i) * 1.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = 'rgba(255,255,255,0.6)';
          ctx.beginPath();
          ctx.arc(ox - 3, oy - 3, 3, 0, Math.PI * 2);
          ctx.fill();
        });
      } else if (activeVisual === 'vorax_schism') {
        const sky = ctx.createLinearGradient(0, 0, 0, H);
        sky.addColorStop(0, '#07060f');
        sky.addColorStop(1, '#23132b');
        ctx.fillStyle = sky;
        ctx.fillRect(0, 0, W, H);

        // Shattered orbital rings
        const cx = W / 2;
        const cy = 155;
        const pulse = (t * 0.8) % 1;
        ctx.strokeStyle = `rgba(251, 191, 36, ${1 - pulse})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(cx, cy, Math.max(1, 35 + pulse * 260), 0, Math.PI * 2);
        ctx.stroke();

        // Vorax silhouette
        ctx.fillStyle = '#09090b';
        ctx.fillRect(cx - 32, 130, 64, 120);
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 2.5;
        ctx.strokeRect(cx - 32, 130, 64, 120);
        // Crown horns & glowing eyes
        ctx.fillStyle = '#fbbf24';
        ctx.fillRect(cx - 16, 152, 10, 6);
        ctx.fillRect(cx + 6, 152, 10, 6);

        // Five Cores flung outward
        CORE_COLORS.forEach((col, i) => {
          const ang = -Math.PI + (i / 4) * Math.PI;
          const dist = 140 + Math.sin(t * 2 + i) * 18 + (t % 3) * 45;
          const ox = cx + Math.cos(ang) * dist;
          const oy = cy + Math.sin(ang) * (dist * 0.55);
          ctx.fillStyle = col;
          ctx.beginPath();
          ctx.arc(ox, oy, 9, 0, Math.PI * 2);
          ctx.fill();
        });

        // Obsidian cracks
        ctx.strokeStyle = 'rgba(245, 158, 11, 0.55)';
        ctx.lineWidth = 2;
        for (let b = 0; b < 6; b++) {
          const ang = (b * Math.PI) / 3 + 0.3;
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.lineTo(cx + Math.cos(ang) * 220, cy + Math.sin(ang) * 140);
          ctx.stroke();
        }
      } else if (activeVisual === 'world_fractures') {
        const sky = ctx.createLinearGradient(0, 0, 0, H);
        sky.addColorStop(0, '#120b14');
        sky.addColorStop(1, '#2a1618');
        ctx.fillStyle = sky;
        ctx.fillRect(0, 0, W, H);

        // Broken viaduct arches drifting apart
        const drift = Math.sin(t * 0.8) * 12;
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(60, 290, 260, 130);
        ctx.fillRect(360 + drift, 260, 200, 32);
        ctx.fillRect(620 - drift, 295, 280, 125);

        // Awakening hostile drones scanning
        for (let d = 0; d < 3; d++) {
          const dx = 220 + d * 250 + Math.sin(t * 2 + d) * 35;
          const dy = 120 + Math.cos(t * 2.5 + d) * 18;
          ctx.fillStyle = '#be123c';
          ctx.fillRect(dx - 16, dy - 12, 32, 24);
          ctx.fillStyle = 'rgba(244, 63, 94, 0.16)';
          ctx.beginPath();
          ctx.moveTo(dx, dy + 12);
          ctx.lineTo(dx - 45, 310);
          ctx.lineTo(dx + 45, 310);
          ctx.closePath();
          ctx.fill();
        }

        // Rising embers
        for (let e = 0; e < 24; e++) {
          const ex = (e * 67 + t * 25) % W;
          const ey = H - ((e * 41 + t * 70) % H);
          ctx.fillStyle = 'rgba(251, 146, 60, 0.65)';
          ctx.fillRect(ex, ey, 3, 3);
        }
      } else if (activeVisual === 'kai_awakening' || activeVisual === 'valley_run') {
        const sky = ctx.createLinearGradient(0, 0, 0, H);
        sky.addColorStop(0, '#0c2329');
        sky.addColorStop(1, '#173832');
        ctx.fillStyle = sky;
        ctx.fillRect(0, 0, W, H);

        // Sunlit distant monolith
        ctx.fillStyle = 'rgba(251, 191, 36, 0.18)';
        ctx.beginPath();
        ctx.arc(730, 130, 85 + Math.sin(t * 2) * 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#f59e0b';
        ctx.beginPath();
        ctx.moveTo(730, 62);
        ctx.lineTo(754, 130);
        ctx.lineTo(730, 198);
        ctx.lineTo(706, 130);
        ctx.closePath();
        ctx.fill();

        // Viaduct stone platform
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(0, 305, W, 115);
        ctx.fillStyle = '#10b981';
        ctx.fillRect(0, 305, W, 8);

        // Kai sprinting across with trailing emerald scarf
        const kx = activeVisual === 'kai_awakening' ? 280 : (t * 220) % (W + 120) - 60;
        const ky = 263 + Math.abs(Math.sin(t * 7)) * -8;

        // Scarf trail
        ctx.strokeStyle = '#10b981';
        ctx.lineWidth = 7;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(kx + 8, ky + 14);
        for (let s = 1; s <= 5; s++) {
          ctx.lineTo(kx + 8 - s * 14, ky + 14 + Math.sin(t * 14 + s) * 5);
        }
        ctx.stroke();

        // Kai figure
        ctx.fillStyle = '#334155';
        ctx.fillRect(kx + 4, ky + 14, 20, 22);
        ctx.fillStyle = '#fde68a';
        ctx.beginPath();
        ctx.arc(kx + 14, ky + 10, 9, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#1e293b';
        ctx.beginPath();
        ctx.arc(kx + 14, ky + 7, 9, Math.PI, Math.PI * 2);
        ctx.fill();
        // Glowing gauntlet spark
        ctx.fillStyle = '#fbbf24';
        ctx.beginPath();
        ctx.arc(kx + 25, ky + 24, Math.max(1, 6 + Math.sin(t * 8) * 1.5), 0, Math.PI * 2);
        ctx.fill();
      } else if (activeVisual === 'core_restored') {
        const sky = ctx.createLinearGradient(0, 0, 0, H);
        sky.addColorStop(0, '#092b28');
        sky.addColorStop(1, '#134e4a');
        ctx.fillStyle = sky;
        ctx.fillRect(0, 0, W, H);

        // Expanding restoration wave
        const waveR = Math.max(1, (t * 140) % 520);
        ctx.strokeStyle = `rgba(52, 211, 153, ${Math.max(0, 1 - waveR / 520)})`;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(W / 2, 180, waveR, 0, Math.PI * 2);
        ctx.stroke();

        // Floating Core crystal
        const cy = 180 + Math.sin(t * 2.5) * 10;
        ctx.fillStyle = '#34d399';
        ctx.beginPath();
        ctx.moveTo(W / 2, cy - 42);
        ctx.lineTo(W / 2 + 28, cy);
        ctx.lineTo(W / 2, cy + 42);
        ctx.lineTo(W / 2 - 28, cy);
        ctx.closePath();
        ctx.fill();

        // Rising golden fireflies
        for (let i = 0; i < 28; i++) {
          const fx = (i * 89 + Math.sin(t + i) * 20) % W;
          const fy = H - ((i * 53 + t * 48) % H);
          ctx.fillStyle = 'rgba(253, 224, 71, 0.7)';
          ctx.beginPath();
          ctx.arc(fx, fy, 2.5, 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        // World-specific atmospheric backdrops (crystal_echo, neon_skyline, ember_caldera, vorax_confrontation)
        const paletteMap: Record<string, [string, string, string]> = {
          crystal_echo: ['#0d1326', '#1e3a5f', '#38bdf8'],
          neon_skyline: ['#090d16', '#1b243b', '#f59e0b'],
          ember_caldera: ['#1a0c0e', '#3b1512', '#f97316'],
          vorax_confrontation: ['#07070f', '#1c1833', '#a78bfa'],
        };
        const [top, bot, acc] = paletteMap[activeVisual] || ['#0f172a', '#1e293b', '#fbbf24'];
        const sky = ctx.createLinearGradient(0, 0, 0, H);
        sky.addColorStop(0, top);
        sky.addColorStop(1, bot);
        ctx.fillStyle = sky;
        ctx.fillRect(0, 0, W, H);

        // Moving monoliths / energy streaks
        for (let i = 0; i < 12; i++) {
          const px = ((i * 110 + t * 55) % (W + 120)) - 60;
          const py = 70 + ((i * 57) % 240);
          ctx.fillStyle = acc;
          ctx.globalAlpha = 0.25;
          ctx.fillRect(px, py, 64, 4);
        }
        ctx.globalAlpha = 1;

        ctx.fillStyle = '#0f172a';
        ctx.fillRect(0, 320, W, 100);
        ctx.fillStyle = acc;
        ctx.fillRect(0, 320, W, 5);
      }

      raf = requestAnimationFrame(drawScene);
    };

    raf = requestAnimationFrame(drawScene);
    return () => cancelAnimationFrame(raf);
  }, [activeVisual]);

  const handleNextOrFinish = () => {
    sound.uiClick();
    if (isTyping) {
      setCharCount(fullText.length);
      return;
    }
    if (index + 1 < lines.length) {
      setIndex((i) => i + 1);
    } else {
      onComplete();
    }
  };

  if (!currentLine) return null;

  return (
    <main className="flex-1 flex items-center justify-center p-3 sm:p-6">
      <div className="w-full max-w-4xl bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-2xl">
        {/* Top Cutscene Header */}
        <div className="px-4 sm:px-6 py-3 border-b border-slate-800 flex items-center justify-between gap-3 bg-slate-950/60">
          <div className="flex items-center gap-2 text-xs text-slate-400 truncate">
            <span className="font-medium text-amber-400">{title}</span>
            {currentLine.captionTitle && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-slate-200 truncate">{currentLine.captionTitle}</span>
              </>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onToggleMusic}
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors"
              title={musicMuted ? 'Unmute Music' : 'Mute Music'}
              aria-label={musicMuted ? 'Unmute Music' : 'Mute Music'}
            >
              {musicMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => setAutoPlay((a) => !a)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                autoPlay
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                  : 'bg-slate-800 text-slate-300'
              }`}
            >
              {autoPlay ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
              Auto
            </button>
            <span className="font-mono tabular-nums text-xs text-slate-400">
              {index + 1}/{lines.length}
            </span>
          </div>
        </div>

        {/* Animated Cinematic Canvas Stage */}
        <div className="relative w-full aspect-[960/420] bg-slate-950">
          <canvas ref={canvasRef} width={960} height={420} className="w-full h-full block" />
          <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-slate-900 to-transparent pointer-events-none" />
        </div>

        {/* Interactive Caption & Character Frame */}
        <div
          onClick={handleNextOrFinish}
          className="p-4 sm:p-6 space-y-4 cursor-pointer"
        >
          <div className="flex items-start gap-4">
            <CharacterPortrait
              speaker={currentLine.speaker}
              alt={currentLine.name}
              className="w-16 h-16 sm:w-20 sm:h-20"
            />
            <div className="space-y-1.5 min-w-0 flex-1">
              <div className="flex items-center gap-2 text-xs">
                <span className="font-semibold text-amber-400">{currentLine.name}</span>
                <span className="text-slate-500" aria-hidden="true">·</span>
                <span className="text-slate-400">{currentLine.role}</span>
              </div>
              <p className="text-sm sm:text-base text-slate-100 leading-relaxed min-h-[3.25rem]">
                “{fullText.slice(0, charCount)}”
              </p>
            </div>
          </div>

          <div className="flex items-center justify-between pt-3 border-t border-slate-800">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                sound.uiClick();
                onComplete();
              }}
              className="text-xs font-medium text-slate-400 hover:text-slate-200 transition-colors"
            >
              Skip Cutscene
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleNextOrFinish();
              }}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              {isTyping
                ? 'Show All'
                : index + 1 < lines.length
                  ? 'Next Scene'
                  : 'Enter Stage'}
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </main>
  );
};
