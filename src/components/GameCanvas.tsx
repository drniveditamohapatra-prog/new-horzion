import React, { useEffect, useRef, useState } from 'react';
import { Pause, Volume2, VolumeX, RotateCcw } from 'lucide-react';
import { AntiCheatMonitor } from '../game/antiCheat';
import { PARTY_QUICK_EMOTES, getMutatorDef } from '../game/partyData';
import { OUTFITS } from '../game/progression';
import { sound } from '../game/sound';
import {
  AntiCheatCategory,
  AntiCheatSeverity,
  GhostFrame,
  GhostRecord,
  PartyMemberTelemetry,
  PartyMutator,
  PlayerSave,
  StageDef,
  StageRunSummary,
} from '../game/types';
import { WORLD_THEMES } from '../game/worldData';

interface GameCanvasProps {
  stage: StageDef;
  save: PlayerSave;
  isSpeedRace: boolean;
  raceGhost?: GhostRecord | null;
  myUid?: string;
  partyMembers?: PartyMemberTelemetry[];
  partyMutator?: PartyMutator;
  onPublishPartyState?: (telemetry: {
    x: number;
    y: number;
    facing: 1 | -1;
    dashing: boolean;
    surgeActive: boolean;
    hp: number;
    shards: number;
    finished: boolean;
    finishTimeMs: number;
  }) => void;
  onSendPartyEmote?: (emote: string) => void;
  paused: boolean;
  onTogglePause: () => void;
  onToggleMute: () => void;
  onStageClear: (summary: StageRunSummary, recordedGhost: GhostRecord) => void;
  onGameOver: () => void;
  onAntiCheatIncident?: (incident: {
    category: AntiCheatCategory;
    severity: AntiCheatSeverity;
    detail: string;
    stageOrZone: string;
    actionTaken: string;
  }) => void;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
}

interface Afterimage {
  x: number;
  y: number;
  facing: 1 | -1;
  alpha: number;
  color: string;
}

interface Projectile {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  fromPlayer: boolean;
  color: string;
  life: number;
}

interface RuntimePlatform {
  baseX: number;
  baseY: number;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  w: number;
  h: number;
  kind: NonNullable<StageDef['platforms'][number]['kind']>;
  moveX: number;
  moveY: number;
  speed: number;
  crumbleTimer: number; // >0 counting down once stepped on; <0 respawn timer
  broken: boolean;
}

interface RuntimeEnemy {
  id: string;
  kind: 'stalker' | 'drone' | 'sentinel';
  x: number;
  y: number;
  baseX: number;
  baseY: number;
  w: number;
  h: number;
  vx: number;
  patrolWidth: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  fireTimer: number;
  hitFlash: number;
}

interface RuntimeBoss {
  name: string;
  title: string;
  archetype: NonNullable<StageDef['boss']>['archetype'];
  x: number;
  y: number;
  vx: number;
  vy: number;
  w: number;
  h: number;
  hp: number;
  maxHp: number;
  phase: 1 | 2;
  state: 'idle' | 'telegraph' | 'attack' | 'recover';
  stateTimer: number;
  attackPattern: number;
  hitFlash: number;
  defeated: boolean;
}

interface HudSnapshot {
  hp: number;
  maxHp: number;
  surge: number;
  surgeActive: boolean;
  shards: number;
  totalShards: number;
  keys: number;
  combo: number;
  timeMs: number;
  dashReady: boolean;
  bossName?: string;
  bossHp?: number;
  bossMaxHp?: number;
  bossPhase?: 1 | 2;
}

const VIEW_W = 1120;
const VIEW_H = 620;

export const GameCanvas: React.FC<GameCanvasProps> = ({
  stage,
  save,
  isSpeedRace,
  raceGhost,
  myUid,
  partyMembers,
  partyMutator = 'none',
  onPublishPartyState,
  onSendPartyEmote,
  paused,
  onTogglePause,
  onToggleMute,
  onStageClear,
  onGameOver,
  onAntiCheatIncident,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const partyMembersRef = useRef<PartyMemberTelemetry[]>(partyMembers || []);
  partyMembersRef.current = partyMembers || [];
  const onPublishPartyStateRef = useRef(onPublishPartyState);
  onPublishPartyStateRef.current = onPublishPartyState;
  const onAntiCheatRef = useRef(onAntiCheatIncident);
  onAntiCheatRef.current = onAntiCheatIncident;

  const [hud, setHud] = useState<HudSnapshot>({
    hp: 4 + (save.skills.surv_hearts || 0),
    maxHp: 4 + (save.skills.surv_hearts || 0),
    surge: 0,
    surgeActive: false,
    shards: 0,
    totalShards: stage.collectibles.filter((c) => c.kind === 'shard').length,
    keys: 0,
    combo: 0,
    timeMs: 0,
    dashReady: true,
    bossName: stage.boss?.name,
    bossHp: stage.boss?.maxHp,
    bossMaxHp: stage.boss?.maxHp,
    bossPhase: 1,
  });

  const [restartToken, setRestartToken] = useState(0);

  // Input state shared between keyboard and virtual touch buttons
  const inputRef = useRef({
    left: false,
    right: false,
    jumpHeld: false,
    jumpJustPressed: false,
    dashJustPressed: false,
    spinJustPressed: false,
    surgeJustPressed: false,
  });

  const [isTouchViewport, setIsTouchViewport] = useState(false);

  useEffect(() => {
    const checkTouch = () => {
      setIsTouchViewport(window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 900);
    };
    checkTouch();
    window.addEventListener('resize', checkTouch);
    return () => window.removeEventListener('resize', checkTouch);
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault();
      }
      if (e.code === 'Escape' || e.code === 'KeyP') {
        onTogglePause();
        return;
      }
      if (e.repeat) return;

      const isJkl = save.settings.controlPreset === 'wasd_jkl';
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') inputRef.current.left = true;
      if (e.code === 'ArrowRight' || e.code === 'KeyD') inputRef.current.right = true;

      const isJump =
        e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW';
      const isDash = isJkl
        ? e.code === 'KeyK' || e.code === 'ShiftLeft' || e.code === 'ShiftRight'
        : e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'KeyK';
      const isSpin = isJkl ? e.code === 'KeyJ' || e.code === 'KeyX' : e.code === 'KeyX' || e.code === 'KeyJ';
      const isSurge = isJkl ? e.code === 'KeyL' || e.code === 'KeyZ' : e.code === 'KeyZ' || e.code === 'KeyL';

      if (isJump) {
        inputRef.current.jumpHeld = true;
        inputRef.current.jumpJustPressed = true;
      }
      if (isDash) inputRef.current.dashJustPressed = true;
      if (isSpin) inputRef.current.spinJustPressed = true;
      if (isSurge) inputRef.current.surgeJustPressed = true;
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') inputRef.current.left = false;
      if (e.code === 'ArrowRight' || e.code === 'KeyD') inputRef.current.right = false;
      if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
        inputRef.current.jumpHeld = false;
      }
    };

    window.addEventListener('keydown', handleKeyDown, { passive: false });
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, [onTogglePause, save.settings.controlPreset]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const theme = WORLD_THEMES[stage.worldId];
    const isWorldRestored = save.restoredWorlds.includes(stage.worldId);
    const outfit = OUTFITS.find((o) => o.id === save.selectedOutfit) || OUTFITS[0];

    // Derived player stats from skill tree + Party Synergy + Spice Mutators
    const skillVal = (id: string) => (isSpeedRace ? 1 : save.skills[id] || 0);
    const teammateCount = Math.max(0, (partyMembersRef.current?.length || 1) - 1);
    const maxHp = 4 + skillVal('surv_hearts');
    const mutSpeedMult = partyMutator === 'turbo_stride' ? 1.25 : 1.0;
    const mutDashCdMult = partyMutator === 'turbo_stride' ? 0.7 : 1.0;
    const mutAirMult = partyMutator === 'low_gravity_dash' ? 1.6 : 1.0;
    const mutSpinBonus = partyMutator === 'titan_clash' ? 1 : 0;
    const mutSurgeBonus = (partyMutator === 'titan_clash' ? 0.35 : 0) + teammateCount * 0.15;
    const mutMagnetBonus = partyMutator === 'shard_frenzy' ? 95 : 0;

    const runSpeed = 325 * (1 + skillVal('vel_speed') * 0.1) * mutSpeedMult;
    const dashCooldownMax = (0.85 - skillVal('vel_cooldown') * 0.14) * mutDashCdMult;
    const airBoostMax = (0.45 + skillVal('vel_airboost') * 0.18) * mutAirMult;
    const spinPower = 1 + skillVal('aeth_spin') + mutSpinBonus;
    const surgeChargeMult = 1 + skillVal('aeth_surge') * 0.25 + mutSurgeBonus;
    const magnetRadius = 48 + skillVal('aeth_magnet') * 36 + mutMagnetBonus;
    const invulnDuration = 1.1 + skillVal('surv_shield') * 0.35;
    const checkpointHeal = skillVal('surv_checkpoint');

    // Runtime world objects
    const platforms: RuntimePlatform[] = stage.platforms.map((p) => ({
      baseX: p.x,
      baseY: p.y,
      x: p.x,
      y: p.y,
      prevX: p.x,
      prevY: p.y,
      w: p.w,
      h: p.h,
      kind: p.kind || 'solid',
      moveX: p.moveX || 0,
      moveY: p.moveY || 0,
      speed: p.speed || 1,
      crumbleTimer: 0,
      broken: false,
    }));

    const collectibles = stage.collectibles.map((c) => ({
      ...c,
      collected: false,
      bobOffset: Math.random() * Math.PI * 2,
    }));

    const enemies: RuntimeEnemy[] = stage.enemies.map((e) => ({
      id: e.id,
      kind: e.kind,
      x: e.x,
      y: e.y,
      baseX: e.x,
      baseY: e.y,
      w: e.kind === 'sentinel' ? 36 : 30,
      h: e.kind === 'sentinel' ? 42 : 32,
      vx: e.kind === 'sentinel' ? 68 : 95,
      patrolWidth: e.patrolWidth || 140,
      hp: e.kind === 'sentinel' ? 3 : e.kind === 'drone' ? 2 : 1,
      maxHp: e.kind === 'sentinel' ? 3 : e.kind === 'drone' ? 2 : 1,
      alive: true,
      fireTimer: 1.4 + Math.random(),
      hitFlash: 0,
    }));

    const checkpoints = stage.checkpoints.map((cp) => ({ ...cp, activated: false }));

    const boss: RuntimeBoss | null = stage.boss
      ? {
          name: stage.boss.name,
          title: stage.boss.title,
          archetype: stage.boss.archetype,
          x: stage.boss.x,
          y: stage.boss.y,
          vx: 0,
          vy: 0,
          w: stage.boss.archetype === 'vorax' ? 56 : 68,
          h: stage.boss.archetype === 'vorax' ? 78 : 82,
          hp: stage.boss.maxHp,
          maxHp: stage.boss.maxHp,
          phase: 1,
          state: 'idle',
          stateTimer: 1.1,
          attackPattern: 0,
          hitFlash: 0,
          defeated: false,
        }
      : null;

    const player = {
      x: stage.spawn.x,
      y: stage.spawn.y,
      w: 28,
      h: 42,
      vx: 0,
      vy: 0,
      facing: 1 as 1 | -1,
      grounded: false,
      coyoteTimer: 0,
      jumpBuffer: 0,
      doubleJumpAvailable: true,
      airBoostRemaining: airBoostMax,
      dashTimer: 0,
      dashCooldown: 0,
      spinTimer: 0,
      spinCooldown: 0,
      invulnTimer: 0,
      hp: maxHp,
      surge: 0,
      surgeTimer: 0,
      respawnX: stage.spawn.x,
      respawnY: stage.spawn.y,
      scarfPoints: Array.from({ length: 6 }, () => ({ x: stage.spawn.x, y: stage.spawn.y + 12 })),
    };

    const antiCheat = new AntiCheatMonitor((trigger) => {
      onAntiCheatRef.current?.({
        category: trigger.category,
        severity: trigger.severity,
        detail: trigger.detail,
        stageOrZone: stage.name,
        actionTaken: trigger.actionTaken,
      });
    });
    antiCheat.grantGraceWindow(1000, player.x, player.y, 0);

    const particles: Particle[] = [];
    const afterimages: Afterimage[] = [];
    const projectiles: Projectile[] = [];
    const ghostFrames: GhostFrame[] = [];
    let lastGhostSampleMs = -100;

    let camX = Math.max(0, player.x - VIEW_W * 0.35);
    let camY = Math.max(0, Math.min(stage.height - VIEW_H, player.y - VIEW_H * 0.55));
    let shakeTime = 0;
    let shakeIntensity = 0;

    let elapsedMs = 0;
    let shardsCollected = 0;
    const keysFound: string[] = [];
    const memoriesFound: string[] = [];
    let enemiesDefeated = 0;
    let damageTaken = 0;
    let combo = 0;
    let comboTimer = 0;
    let maxCombo = 0;
    let partySyncTick = 0;
    let ended = false;
    let hudTick = 0;

    const totalShards = stage.collectibles.filter((c) => c.kind === 'shard').length;

    const spawnParticles = (
      x: number,
      y: number,
      count: number,
      color: string,
      speed = 180,
      life = 0.45
    ) => {
      for (let i = 0; i < count; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = speed * (0.3 + Math.random() * 0.85);
        particles.push({
          x,
          y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 30,
          life,
          maxLife: life,
          size: 2.5 + Math.random() * 3.5,
          color,
        });
      }
    };

    const triggerShake = (intensity: number, duration = 0.2) => {
      if (save.settings.reducedShake) return;
      shakeIntensity = Math.max(shakeIntensity, intensity);
      shakeTime = Math.max(shakeTime, duration);
    };

    const hurtPlayer = (knockDir: number) => {
      if (player.invulnTimer > 0 || player.dashTimer > 0 || player.surgeTimer > 0 || ended) return;
      player.hp = Math.max(0, player.hp - 1);
      damageTaken += 1;
      player.invulnTimer = invulnDuration;
      player.vy = -340;
      player.vx = knockDir * 240;
      sound.hurt();
      triggerShake(7, 0.24);
      spawnParticles(player.x + player.w / 2, player.y + player.h / 2, 14, '#ef4444', 220, 0.5);

      if (player.hp <= 0) {
        ended = true;
        onGameOver();
      }
    };

    const rectsOverlap = (
      ax: number,
      ay: number,
      aw: number,
      ah: number,
      bx: number,
      by: number,
      bw: number,
      bh: number
    ) => ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;

    const stepPhysics = (dt: number) => {
      elapsedMs += dt * 1000;
      const worldTime = elapsedMs / 1000;

      // Update moving & crumbling platforms
      for (const p of platforms) {
        p.prevX = p.x;
        p.prevY = p.y;
        if (p.moveX !== 0) {
          p.x = p.baseX + Math.sin(worldTime * p.speed) * p.moveX;
        }
        if (p.moveY !== 0) {
          p.y = p.baseY + Math.sin(worldTime * p.speed) * p.moveY;
        }
        if (p.kind === 'crumble') {
          if (p.crumbleTimer > 0) {
            p.crumbleTimer -= dt;
            if (p.crumbleTimer <= 0) {
              p.broken = true;
              p.crumbleTimer = -2.4; // respawn after 2.4s
              spawnParticles(p.x + p.w / 2, p.y + p.h / 2, 10, theme.accentColor, 130, 0.45);
            }
          } else if (p.crumbleTimer < 0) {
            p.crumbleTimer += dt;
            if (p.crumbleTimer >= 0) {
              p.crumbleTimer = 0;
              p.broken = false;
            }
          }
        }
      }

      // Check environmental modifiers (updraft / lowgrav)
      let inUpdraft = false;
      let inLowGrav = false;
      let onBoostRail = false;
      for (const p of platforms) {
        if (p.broken) continue;
        if (p.kind === 'updraft' && rectsOverlap(player.x, player.y, player.w, player.h, p.x, p.y, p.w, p.h)) {
          inUpdraft = true;
        }
        if (p.kind === 'lowgrav' && rectsOverlap(player.x, player.y, player.w, player.h, p.x, p.y, p.w, p.h)) {
          inLowGrav = true;
        }
      }

      // Consume buffered inputs
      const inp = inputRef.current;
      if (inp.jumpJustPressed) {
        player.jumpBuffer = 0.13;
        inp.jumpJustPressed = false;
      } else {
        player.jumpBuffer = Math.max(0, player.jumpBuffer - dt);
      }

      player.dashCooldown = Math.max(0, player.dashCooldown - dt);
      player.spinCooldown = Math.max(0, player.spinCooldown - dt);
      player.invulnTimer = Math.max(0, player.invulnTimer - dt);
      if (player.surgeTimer > 0) {
        player.surgeTimer = Math.max(0, player.surgeTimer - dt);
      }

      // Aether Surge Activation (Z)
      if (inp.surgeJustPressed) {
        inp.surgeJustPressed = false;
        if (player.surge >= 100 && player.surgeTimer <= 0) {
          player.surge = 0;
          player.surgeTimer = 5.0;
          player.doubleJumpAvailable = true;
          player.dashCooldown = 0;
          sound.surge();
          triggerShake(9, 0.3);
          spawnParticles(player.x + player.w / 2, player.y + player.h / 2, 28, '#fbbf24', 320, 0.7);
          // Radial damage burst
          for (const e of enemies) {
            if (!e.alive) continue;
            const dx = e.x + e.w / 2 - (player.x + player.w / 2);
            const dy = e.y + e.h / 2 - (player.y + player.h / 2);
            if (Math.hypot(dx, dy) < 220) {
              e.hp -= 3;
              e.hitFlash = 0.2;
              if (e.hp <= 0) {
                e.alive = false;
                enemiesDefeated += 1;
                spawnParticles(e.x + e.w / 2, e.y + e.h / 2, 16, theme.accentColor, 200, 0.5);
              }
            }
          }
          if (boss && !boss.defeated) {
            const dx = boss.x + boss.w / 2 - (player.x + player.w / 2);
            const dy = boss.y + boss.h / 2 - (player.y + player.h / 2);
            if (Math.hypot(dx, dy) < 250) {
              boss.hp = Math.max(0, boss.hp - 4);
              boss.hitFlash = 0.25;
            }
          }
        }
      }

      // Velocity Dash (Shift)
      if (inp.dashJustPressed) {
        inp.dashJustPressed = false;
        if (player.dashCooldown <= 0 && player.dashTimer <= 0) {
          player.dashTimer = 0.19;
          player.dashCooldown = player.surgeTimer > 0 ? dashCooldownMax * 0.45 : dashCooldownMax;
          player.vx = player.facing * (player.surgeTimer > 0 ? 780 : 690);
          player.vy = 0;
          sound.dash();
          spawnParticles(player.x + player.w / 2, player.y + player.h / 2, 10, outfit.glowColor, 150, 0.32);
        }
      }

      // Energy Spin (X)
      if (inp.spinJustPressed) {
        inp.spinJustPressed = false;
        if (player.spinCooldown <= 0) {
          player.spinTimer = 0.24;
          player.spinCooldown = 0.36;
          sound.spin();
        }
      }

      // Horizontal Movement
      const moveDir = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
      if (moveDir !== 0 && player.dashTimer <= 0) {
        player.facing = moveDir as 1 | -1;
      }

      const speedBoostMult = player.surgeTimer > 0 ? 1.32 : 1.0;
      const targetMaxSpeed = runSpeed * speedBoostMult;

      if (player.dashTimer > 0) {
        player.dashTimer -= dt;
        player.vy = 0;
        afterimages.push({
          x: player.x,
          y: player.y,
          facing: player.facing,
          alpha: 0.55,
          color: outfit.scarfColor,
        });
      } else {
        const accel = player.grounded ? 2600 : 1850;
        const friction = player.grounded ? 2300 : 850;
        if (moveDir !== 0) {
          const desired = moveDir * targetMaxSpeed;
          if (Math.abs(player.vx) <= targetMaxSpeed || Math.sign(player.vx) !== moveDir) {
            player.vx += Math.sign(desired - player.vx) * Math.min(Math.abs(desired - player.vx), accel * dt);
          } else {
            // Preserve excess dash momentum briefly in air
            player.vx += Math.sign(desired - player.vx) * Math.min(Math.abs(desired - player.vx), 650 * dt);
          }
        } else {
          const decel = Math.min(Math.abs(player.vx), friction * dt);
          player.vx -= Math.sign(player.vx) * decel;
        }
      }

      // Coyote time
      if (player.grounded) {
        player.coyoteTimer = 0.11;
        player.doubleJumpAvailable = true;
        player.airBoostRemaining = airBoostMax;
      } else {
        player.coyoteTimer = Math.max(0, player.coyoteTimer - dt);
      }

      // Jump & Aether Jump (Double Jump)
      if (player.jumpBuffer > 0) {
        if (player.coyoteTimer > 0) {
          player.vy = -545;
          player.grounded = false;
          player.coyoteTimer = 0;
          player.jumpBuffer = 0;
          player.dashTimer = 0;
          sound.jump(false);
          spawnParticles(player.x + player.w / 2, player.y + player.h, 6, '#e2e8f0', 110, 0.28);
        } else if (player.doubleJumpAvailable) {
          player.vy = -515;
          player.doubleJumpAvailable = false;
          player.jumpBuffer = 0;
          player.dashTimer = 0;
          sound.jump(true);
          spawnParticles(player.x + player.w / 2, player.y + player.h, 12, outfit.glowColor, 160, 0.38);
        }
      }

      // Variable jump cut + Air Boost hover when holding Jump while falling
      if (!inp.jumpHeld && player.vy < -210) {
        player.vy *= 0.88;
      }

      if (player.dashTimer <= 0) {
        const grav = inLowGrav || partyMutator === 'low_gravity_dash' ? 760 : 1440;
        player.vy += grav * dt;

        if (inUpdraft) {
          player.vy -= 2150 * dt;
          player.vy = Math.max(-440, player.vy);
        } else if (inp.jumpHeld && !player.grounded && player.vy > 40 && player.airBoostRemaining > 0) {
          player.airBoostRemaining = Math.max(0, player.airBoostRemaining - dt);
          player.vy = Math.min(player.vy, 95);
          if (Math.random() < 0.45) {
            spawnParticles(player.x + player.w / 2, player.y + player.h, 1, outfit.glowColor, 60, 0.22);
          }
        }

        player.vy = Math.min(player.vy, 780);
      }

      // Velocity-bounded physics sub-stepping prevents tunneling through thin platforms or barriers
      const maxDisp = Math.max(Math.abs(player.vx * dt), Math.abs(player.vy * dt));
      const subSteps = Math.max(1, Math.min(8, Math.ceil(maxDisp / 8)));
      const subDt = dt / subSteps;
      let landedAnyStep = false;
      let carriedThisFrame = false;

      for (let step = 0; step < subSteps; step++) {
        // Move X & resolve solid / barrier collisions
        player.x += player.vx * subDt;
        if (player.x < 0) {
          player.x = 0;
          player.vx = 0;
        }
        if (player.x + player.w > stage.width) {
          player.x = stage.width - player.w;
          player.vx = 0;
        }

        for (const p of platforms) {
          if (p.broken || p.kind === 'oneway' || p.kind === 'updraft' || p.kind === 'lowgrav') continue;
          if (rectsOverlap(player.x, player.y, player.w, player.h, p.x, p.y, p.w, p.h)) {
            if (p.kind === 'barrier') {
              if (player.dashTimer > 0 || player.spinTimer > 0 || player.surgeTimer > 0) {
                p.broken = true;
                sound.hitEnemy();
                triggerShake(5, 0.15);
                spawnParticles(p.x + p.w / 2, p.y + p.h / 2, 18, '#fbbf24', 240, 0.55);
                continue;
              }
            }
            if (player.vx > 0) {
              player.x = p.x - player.w;
              player.vx = 0;
            } else if (player.vx < 0) {
              player.x = p.x + p.w;
              player.vx = 0;
            }
          }
        }

        // Move Y & resolve landings
        const prevBottom = player.y + player.h;
        player.y += player.vy * subDt;

        for (const p of platforms) {
          if (p.broken || p.kind === 'updraft' || p.kind === 'lowgrav') continue;
          if (!rectsOverlap(player.x, player.y, player.w, player.h, p.x, p.y, p.w, p.h)) continue;

          if (p.kind === 'oneway') {
            if (player.vy >= 0 && prevBottom <= p.y + 12) {
              player.y = p.y - player.h;
              player.vy = 0;
              landedAnyStep = true;
              if (!carriedThisFrame) {
                player.x += p.x - p.prevX;
                carriedThisFrame = true;
              }
            }
            continue;
          }

          if (player.vy >= 0) {
            player.y = p.y - player.h;
            if (p.kind === 'bounce') {
              player.vy = -740;
              landedAnyStep = false;
              player.doubleJumpAvailable = true;
              sound.bounce();
              spawnParticles(player.x + player.w / 2, p.y, 10, '#34d399', 180, 0.38);
            } else {
              player.vy = 0;
              landedAnyStep = true;
              if (!carriedThisFrame) {
                player.x += p.x - p.prevX;
                carriedThisFrame = true;
              }
              if (p.kind === 'boost') {
                onBoostRail = true;
                player.vx = Math.max(player.vx, 580);
              }
              if (p.kind === 'crumble' && p.crumbleTimer === 0) {
                p.crumbleTimer = 0.58;
              }
            }
          } else if (player.vy < 0) {
            player.y = p.y + p.h;
            player.vy = 0;
          }
        }
      }
      player.grounded = landedAnyStep;

      if (onBoostRail && Math.random() < 0.5) {
        spawnParticles(player.x, player.y + player.h, 1, '#f59e0b', 90, 0.25);
      }

      // Pitfall check -> respawn at last checkpoint with 1 damage
      if (player.y > stage.height + 60) {
        hurtPlayer(-player.facing);
        if (!ended) {
          player.x = player.respawnX;
          player.y = player.respawnY;
          player.vx = 0;
          player.vy = 0;
          antiCheat.grantGraceWindow(750, player.x, player.y, 0);
        }
      }

      // Hazards
      for (const h of stage.hazards) {
        if (h.kind === 'laser' && h.cycleMs) {
          const cyclePos = (elapsedMs % h.cycleMs) / h.cycleMs;
          if (cyclePos > 0.55) continue; // laser off 45% of cycle
        }
        if (rectsOverlap(player.x + 3, player.y + 3, player.w - 6, player.h - 4, h.x, h.y, h.w, h.h)) {
          hurtPlayer(player.x < h.x ? -1 : 1);
          if ((h.kind === 'lava' || h.kind === 'void') && !ended) {
            player.x = player.respawnX;
            player.y = player.respawnY;
            player.vx = 0;
            player.vy = 0;
            antiCheat.grantGraceWindow(750, player.x, player.y, 0);
          }
        }
      }

      const acRes = antiCheat.sampleMovement({
        x: player.x,
        y: player.y,
        z: 0,
        dt,
        grounded: player.grounded,
        maxHorizontalSpeed: Math.max(780, runSpeed * 1.45),
        inUpdraftOrLowGrav: inUpdraft || inLowGrav || partyMutator === 'low_gravity_dash',
        allowVerticalBurst: player.dashTimer > 0 || player.surgeTimer > 0 || onBoostRail,
      });
      if (acRes.clampedPosition) {
        player.x = acRes.clampedPosition.x;
        player.y = acRes.clampedPosition.y;
        player.vx = 0;
        player.vy = 0;
      }

      // Checkpoints
      for (const cp of checkpoints) {
        if (!cp.activated && rectsOverlap(player.x, player.y, player.w, player.h, cp.x - 16, cp.y - 44, 36, 68)) {
          cp.activated = true;
          player.respawnX = cp.x;
          player.respawnY = cp.y - 10;
          if (checkpointHeal > 0) {
            player.hp = Math.min(maxHp, player.hp + checkpointHeal);
          }
          sound.checkpoint();
          spawnParticles(cp.x + 10, cp.y, 16, '#10b981', 160, 0.5);
        }
      }

      // Energy Spin hitbox & projectile deflection
      const spinRadius = 46 + (spinPower - 1) * 8;
      const pcx = player.x + player.w / 2;
      const pcy = player.y + player.h / 2;

      if (player.spinTimer > 0) {
        player.spinTimer = Math.max(0, player.spinTimer - dt);
        for (const proj of projectiles) {
          if (!proj.fromPlayer && Math.hypot(proj.x - pcx, proj.y - pcy) < spinRadius + proj.radius) {
            proj.fromPlayer = true;
            proj.vx = -proj.vx * 1.4;
            proj.vy = -proj.vy * 1.4;
            proj.color = '#38bdf8';
            sound.deflect();
            spawnParticles(proj.x, proj.y, 8, '#38bdf8', 150, 0.3);
          }
        }
      }

      // Enemies update & combat
      for (const e of enemies) {
        if (!e.alive) continue;
        e.hitFlash = Math.max(0, e.hitFlash - dt);

        if (e.kind === 'drone') {
          e.x += e.vx * dt;
          e.y = e.baseY + Math.sin(worldTime * 3) * 14;
          if (Math.abs(e.x - e.baseX) > e.patrolWidth) e.vx = -e.vx;
          e.fireTimer -= dt;
          if (e.fireTimer <= 0 && Math.abs(e.x - player.x) < 460) {
            e.fireTimer = 2.1;
            const dx = pcx - (e.x + e.w / 2);
            const dy = pcy - (e.y + e.h / 2);
            const len = Math.max(1, Math.hypot(dx, dy));
            projectiles.push({
              x: e.x + e.w / 2,
              y: e.y + e.h / 2,
              vx: (dx / len) * 260,
              vy: (dy / len) * 260,
              radius: 6,
              fromPlayer: false,
              color: '#f43f5e',
              life: 2.5,
            });
          }
        } else {
          e.x += e.vx * dt;
          if (Math.abs(e.x - e.baseX) > e.patrolWidth) e.vx = -e.vx;
        }

        // Player attacking enemy via Spin, Dash, Surge, or Stomp
        const ecx = e.x + e.w / 2;
        const ecy = e.y + e.h / 2;
        const spinHit = player.spinTimer > 0 && Math.hypot(ecx - pcx, ecy - pcy) < spinRadius + 14;
        const bodyOverlap = rectsOverlap(player.x, player.y, player.w, player.h, e.x, e.y, e.w, e.h);
        const stompHit = bodyOverlap && player.vy > 40 && player.y + player.h < e.y + e.h * 0.6;
        const dashHit = bodyOverlap && (player.dashTimer > 0 || player.surgeTimer > 0);

        if (spinHit || stompHit || dashHit) {
          if (e.hitFlash <= 0) {
            const dmg = spinHit ? spinPower : stompHit ? 1 : 2;
            e.hp -= dmg;
            e.hitFlash = 0.22;
            sound.hitEnemy();
            if (stompHit || (spinHit && !player.grounded)) {
              player.vy = -370;
              player.doubleJumpAvailable = true;
            }
            spawnParticles(ecx, ecy, 10, '#fbbf24', 180, 0.35);
            if (e.hp <= 0) {
              e.alive = false;
              enemiesDefeated += 1;
              combo += 1;
              comboTimer = 3.5;
              if (combo > maxCombo) maxCombo = combo;
              const comboBoost = 1 + Math.min(1.0, combo * 0.1);
              player.surge = Math.min(100, player.surge + 16 * surgeChargeMult * comboBoost);
              triggerShake(4, 0.12);
              spawnParticles(ecx, ecy, 18, theme.accentColor, 230, 0.5);
            }
          }
        } else if (bodyOverlap) {
          hurtPlayer(pcx < ecx ? -1 : 1);
        }
      }

      // Boss AI & Multi-Phase Combat
      if (boss && !boss.defeated) {
        boss.hitFlash = Math.max(0, boss.hitFlash - dt);
        if (boss.hp <= boss.maxHp * 0.5 && boss.phase === 1) {
          boss.phase = 2;
          triggerShake(8, 0.3);
          spawnParticles(boss.x + boss.w / 2, boss.y + boss.h / 2, 26, '#f59e0b', 280, 0.65);
        }

        const speedMult = boss.phase === 2 ? 1.38 : 1.0;
        boss.stateTimer -= dt * speedMult;

        if (boss.state === 'idle') {
          const targetX = boss.archetype === 'ember_beast' ? 620 + Math.sin(worldTime * 2) * 320 : boss.x;
          if (boss.archetype === 'ember_beast') {
            boss.x += (targetX - boss.x) * 2.5 * dt;
            boss.y = 260 + Math.sin(worldTime * 3.2) * 50;
          }
          if (boss.stateTimer <= 0) {
            boss.state = 'telegraph';
            boss.stateTimer = 0.62;
            boss.attackPattern = (boss.attackPattern + 1) % 3;
          }
        } else if (boss.state === 'telegraph') {
          if (boss.stateTimer <= 0) {
            boss.state = 'attack';
            if (boss.attackPattern === 0) {
              // Charge across arena toward player
              const dir = pcx < boss.x + boss.w / 2 ? -1 : 1;
              boss.vx = dir * (boss.archetype === 'mecha_titan' ? 520 : 410) * speedMult;
              boss.stateTimer = 0.85;
            } else if (boss.attackPattern === 1) {
              // Radial or aimed energy projectiles
              const count = boss.phase === 2 ? 5 : 3;
              for (let i = 0; i < count; i++) {
                const spread = (i - (count - 1) / 2) * 0.28;
                const baseAngle = Math.atan2(pcy - (boss.y + boss.h / 2), pcx - (boss.x + boss.w / 2));
                const ang = baseAngle + spread;
                projectiles.push({
                  x: boss.x + boss.w / 2,
                  y: boss.y + boss.h / 2,
                  vx: Math.cos(ang) * 290 * speedMult,
                  vy: Math.sin(ang) * 290 * speedMult,
                  radius: 8,
                  fromPlayer: false,
                  color: theme.accentColor,
                  life: 3.2,
                });
              }
              boss.state = 'recover';
              boss.stateTimer = 1.05;
            } else {
              // Leap / shockwave slam
              boss.vy = -520;
              boss.vx = (pcx - (boss.x + boss.w / 2)) * 0.8;
              boss.stateTimer = 0.95;
            }
          }
        } else if (boss.state === 'attack') {
          boss.x += boss.vx * dt;
          if (boss.attackPattern === 2) {
            boss.vy += 1200 * dt;
            boss.y += boss.vy * dt;
            const floorY = boss.archetype === 'ember_beast' ? 350 : 590 - boss.h;
            if (boss.y >= floorY) {
              boss.y = floorY;
              boss.vy = 0;
              triggerShake(6, 0.2);
              // Ground shockwave projectiles left and right
              projectiles.push(
                { x: boss.x, y: floorY + boss.h - 12, vx: -310, vy: 0, radius: 9, fromPlayer: false, color: '#fb923c', life: 2.2 },
                { x: boss.x + boss.w, y: floorY + boss.h - 12, vx: 310, vy: 0, radius: 9, fromPlayer: false, color: '#fb923c', life: 2.2 }
              );
              boss.state = 'recover';
              boss.stateTimer = 0.95;
            }
          }
          boss.x = Math.max(80, Math.min(stage.width - boss.w - 80, boss.x));
          if (boss.stateTimer <= 0) {
            boss.vx = 0;
            boss.state = 'recover';
            boss.stateTimer = 0.85;
          }
        } else if (boss.state === 'recover') {
          if (boss.stateTimer <= 0) {
            boss.state = 'idle';
            boss.stateTimer = boss.phase === 2 ? 0.55 : 0.95;
          }
        }

        // Boss hit detection
        const bcx = boss.x + boss.w / 2;
        const bcy = boss.y + boss.h / 2;
        const spinBossHit = player.spinTimer > 0 && Math.hypot(bcx - pcx, bcy - pcy) < spinRadius + 38;
        const bossOverlap = rectsOverlap(player.x, player.y, player.w, player.h, boss.x, boss.y, boss.w, boss.h);
        const stompBoss = bossOverlap && player.vy > 30 && player.y + player.h < boss.y + boss.h * 0.55;
        const dashBoss = bossOverlap && (player.dashTimer > 0 || player.surgeTimer > 0);

        if ((spinBossHit || stompBoss || dashBoss) && boss.hitFlash <= 0) {
          const dmg = spinBossHit ? spinPower : dashBoss ? 2 : 1;
          boss.hp = Math.max(0, boss.hp - dmg);
          boss.hitFlash = 0.25;
          player.surge = Math.min(100, player.surge + 12 * surgeChargeMult);
          sound.hitEnemy();
          triggerShake(5, 0.14);
          if (stompBoss || (spinBossHit && !player.grounded)) {
            player.vy = -410;
            player.doubleJumpAvailable = true;
          }
          spawnParticles(bcx, bcy, 12, '#fbbf24', 210, 0.4);
          if (boss.hp <= 0) {
            boss.defeated = true;
            enemiesDefeated += 1;
            sound.victory();
            triggerShake(10, 0.4);
            spawnParticles(bcx, bcy, 42, theme.accentColor, 340, 0.9);
          }
        } else if (bossOverlap && boss.hitFlash <= 0 && boss.state !== 'recover') {
          hurtPlayer(pcx < bcx ? -1 : 1);
        }
      }

      // Projectiles update
      for (let i = projectiles.length - 1; i >= 0; i--) {
        const pr = projectiles[i];
        pr.x += pr.vx * dt;
        pr.y += pr.vy * dt;
        pr.life -= dt;
        if (pr.life <= 0 || pr.x < 0 || pr.x > stage.width) {
          projectiles.splice(i, 1);
          continue;
        }
        if (pr.fromPlayer) {
          // Deflected bolt hits enemies or boss
          for (const e of enemies) {
            if (e.alive && rectsOverlap(pr.x - pr.radius, pr.y - pr.radius, pr.radius * 2, pr.radius * 2, e.x, e.y, e.w, e.h)) {
              e.hp -= 2;
              e.hitFlash = 0.2;
              sound.hitEnemy();
              if (e.hp <= 0) {
                e.alive = false;
                enemiesDefeated += 1;
              }
              pr.life = 0;
            }
          }
          if (boss && !boss.defeated && rectsOverlap(pr.x - pr.radius, pr.y - pr.radius, pr.radius * 2, pr.radius * 2, boss.x, boss.y, boss.w, boss.h)) {
            boss.hp = Math.max(0, boss.hp - 2);
            boss.hitFlash = 0.2;
            sound.hitEnemy();
            pr.life = 0;
            if (boss.hp <= 0) {
              boss.defeated = true;
              sound.victory();
              spawnParticles(boss.x + boss.w / 2, boss.y + boss.h / 2, 40, theme.accentColor, 340, 0.9);
            }
          }
        } else if (rectsOverlap(pr.x - pr.radius, pr.y - pr.radius, pr.radius * 2, pr.radius * 2, player.x + 3, player.y + 3, player.w - 6, player.h - 6)) {
          hurtPlayer(pr.vx > 0 ? 1 : -1);
          projectiles.splice(i, 1);
        }
      }

      // Collectibles + Shard Magnet
      for (const c of collectibles) {
        if (c.collected) continue;
        const dist = Math.hypot(c.x - pcx, c.y - pcy);
        if (c.kind === 'shard' && dist < magnetRadius) {
          const pull = 360 * dt;
          c.x += ((pcx - c.x) / Math.max(1, dist)) * pull;
          c.y += ((pcy - c.y) / Math.max(1, dist)) * pull;
        }
        if (dist < 28) {
          c.collected = true;
          if (c.kind === 'shard') {
            const shardVal = partyMutator === 'shard_frenzy' ? 2 : 1;
            shardsCollected += shardVal;
            combo += 1;
            comboTimer = 3.5;
            if (combo > maxCombo) maxCombo = combo;
            const comboBoost = 1 + Math.min(1.0, combo * 0.08);
            player.surge = Math.min(100, player.surge + 7 * surgeChargeMult * comboBoost);
            sound.shard();
            spawnParticles(c.x, c.y, 7, '#38bdf8', 130, 0.35);
          } else if (c.kind === 'key') {
            keysFound.push(c.id);
            sound.rareCollectible();
            spawnParticles(c.x, c.y, 16, '#fbbf24', 180, 0.55);
          } else if (c.kind === 'memory' && c.memoryId) {
            memoriesFound.push(c.memoryId);
            sound.rareCollectible();
            spawnParticles(c.x, c.y, 16, '#c084fc', 180, 0.55);
          }
        }
      }

      if (comboTimer > 0) {
        comboTimer = Math.max(0, comboTimer - dt);
        if (comboTimer <= 0) combo = 0;
      }

      // Scarf trail physics
      player.scarfPoints[0] = { x: pcx - player.facing * 6, y: player.y + 15 };
      for (let i = 1; i < player.scarfPoints.length; i++) {
        const prev = player.scarfPoints[i - 1];
        const cur = player.scarfPoints[i];
        cur.x += (prev.x - player.facing * 7 - cur.x) * Math.min(1, 18 * dt);
        cur.y += (prev.y + Math.sin(worldTime * 12 + i) * 1.4 - cur.y) * Math.min(1, 18 * dt);
      }

      // Particles & afterimages
      for (let i = particles.length - 1; i >= 0; i--) {
        const pt = particles[i];
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        pt.life -= dt;
        if (pt.life <= 0) particles.splice(i, 1);
      }
      for (let i = afterimages.length - 1; i >= 0; i--) {
        afterimages[i].alpha -= dt * 3.2;
        if (afterimages[i].alpha <= 0) afterimages.splice(i, 1);
      }

      // Sample Ghost frame every 50ms
      if (elapsedMs - lastGhostSampleMs >= 50) {
        lastGhostSampleMs = elapsedMs;
        ghostFrames.push({
          t: Math.round(elapsedMs),
          x: Math.round(player.x),
          y: Math.round(player.y),
          facing: player.facing,
          dashing: player.dashTimer > 0,
        });
      }

      // Smooth Camera with look-ahead
      const targetCamX = Math.max(0, Math.min(stage.width - VIEW_W, pcx - VIEW_W * 0.38 + player.facing * 65));
      const targetCamY = Math.max(0, Math.min(stage.height - VIEW_H, pcy - VIEW_H * 0.55));
      camX += (targetCamX - camX) * Math.min(1, 8 * dt);
      camY += (targetCamY - camY) * Math.min(1, 6 * dt);
      if (shakeTime > 0) shakeTime = Math.max(0, shakeTime - dt);

      // Goal Portal check (active immediately on Main/Secret stages, or once Boss is defeated)
      const goalUnlocked = !boss || boss.defeated;
      if (goalUnlocked && Math.hypot(pcx - stage.goal.x, pcy - stage.goal.y) < 42 && !ended) {
        ended = true;
        sound.victory();
        const prevBest = save.completedStages[stage.id]?.bestTimeMs;
        const isNewRecord = !prevBest || elapsedMs < prevBest;
        const worldJustRestored =
          stage.type === 'BOSS' && !save.restoredWorlds.includes(stage.worldId);
        const xpEarned =
          120 +
          shardsCollected * 4 +
          enemiesDefeated * 12 +
          maxCombo * 3 +
          (damageTaken === 0 ? 60 : 0);

        if (onPublishPartyStateRef.current) {
          onPublishPartyStateRef.current({
            x: Math.round(player.x),
            y: Math.round(player.y),
            facing: player.facing,
            dashing: player.dashTimer > 0,
            surgeActive: player.surgeTimer > 0,
            hp: player.hp,
            shards: shardsCollected,
            finished: true,
            finishTimeMs: Math.round(elapsedMs),
          });
        }

        const ghost: GhostRecord = {
          stageId: stage.id,
          runnerName: 'Kai (You)',
          timeMs: Math.round(elapsedMs),
          frames: ghostFrames,
          recordedAt: new Date().toISOString(),
        };

        onStageClear(
          {
            stageId: stage.id,
            stageName: stage.name,
            worldId: stage.worldId,
            timeMs: Math.round(elapsedMs),
            parTimeMs: stage.parTimeSec * 1000,
            shardsCollected,
            totalShards,
            enemiesDefeated,
            keysFound,
            memoriesFound,
            damageTaken,
            xpEarned,
            isNewRecord,
            worldJustRestored,
            isFinalBoss: stage.id === 'w5_boss',
          },
          ghost
        );
      }

      // Broadcast throttled party telemetry (~7Hz)
      partySyncTick += dt;
      if (partySyncTick >= 0.14 && onPublishPartyStateRef.current && !ended) {
        partySyncTick = 0;
        onPublishPartyStateRef.current({
          x: Math.round(player.x),
          y: Math.round(player.y),
          facing: player.facing,
          dashing: player.dashTimer > 0,
          surgeActive: player.surgeTimer > 0,
          hp: player.hp,
          shards: shardsCollected,
          finished: false,
          finishTimeMs: 0,
        });
      }

      // Throttle React HUD sync to ~15fps
      hudTick += dt;
      if (hudTick >= 0.065) {
        hudTick = 0;
        setHud({
          hp: player.hp,
          maxHp,
          surge: Math.round(player.surge),
          surgeActive: player.surgeTimer > 0,
          shards: shardsCollected,
          totalShards,
          keys: keysFound.length,
          combo,
          timeMs: Math.round(elapsedMs),
          dashReady: player.dashCooldown <= 0,
          bossName: boss?.name,
          bossHp: boss?.hp,
          bossMaxHp: boss?.maxHp,
          bossPhase: boss?.phase,
        });
      }
    };

    const renderScene = () => {
      const worldTime = elapsedMs / 1000;
      const sx = shakeTime > 0 ? (Math.random() - 0.5) * shakeIntensity * 2 : 0;
      const sy = shakeTime > 0 ? (Math.random() - 0.5) * shakeIntensity * 2 : 0;

      // Sky gradient (shifts when World is restored!)
      const skyGrad = ctx.createLinearGradient(0, 0, 0, VIEW_H);
      skyGrad.addColorStop(0, isWorldRestored ? theme.restoredSkyTop : theme.skyTop);
      skyGrad.addColorStop(1, isWorldRestored ? theme.restoredSkyBottom : theme.skyBottom);
      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);

      // Far parallax silhouettes
      ctx.fillStyle = theme.parallaxFar;
      for (let i = -1; i < 6; i++) {
        const px = ((i * 340 - camX * 0.18) % (VIEW_W + 340)) - 120;
        ctx.beginPath();
        ctx.moveTo(px, VIEW_H);
        ctx.lineTo(px + 170, 210 + ((i % 2) * 55));
        ctx.lineTo(px + 360, VIEW_H);
        ctx.closePath();
        ctx.fill();
      }

      // Near parallax silhouettes
      ctx.fillStyle = theme.parallaxNear;
      for (let i = -1; i < 7; i++) {
        const px = ((i * 260 - camX * 0.36) % (VIEW_W + 260)) - 100;
        ctx.beginPath();
        ctx.moveTo(px, VIEW_H);
        ctx.lineTo(px + 120, 320 + ((i % 3) * 38));
        ctx.lineTo(px + 260, VIEW_H);
        ctx.closePath();
        ctx.fill();
      }

      // World Restored ambient fireflies / blossoms
      if (isWorldRestored) {
        ctx.fillStyle = 'rgba(253, 224, 71, 0.45)';
        for (let i = 0; i < 16; i++) {
          const fx = ((i * 197 + worldTime * 22) % VIEW_W);
          const fy = 90 + ((i * 83 + Math.sin(worldTime * 2 + i) * 28) % 420);
          ctx.beginPath();
          ctx.arc(fx, fy, 2.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      ctx.save();
      ctx.translate(-Math.round(camX - sx), -Math.round(camY - sy));

      // Platforms
      for (const p of platforms) {
        if (p.broken) continue;
        if (p.kind === 'updraft') {
          const grad = ctx.createLinearGradient(p.x, p.y + p.h, p.x, p.y);
          grad.addColorStop(0, 'rgba(56, 189, 248, 0.25)');
          grad.addColorStop(1, 'rgba(56, 189, 248, 0.02)');
          ctx.fillStyle = grad;
          ctx.fillRect(p.x, p.y, p.w, p.h);
          ctx.strokeStyle = 'rgba(125, 211, 252, 0.35)';
          ctx.lineWidth = 1.5;
          for (let line = 0; line < 3; line++) {
            const lx = p.x + (p.w / 4) * (line + 1);
            const offset = ((worldTime * 140 + line * 60) % p.h);
            ctx.beginPath();
            ctx.moveTo(lx, p.y + p.h - offset);
            ctx.lineTo(lx, Math.max(p.y, p.y + p.h - offset - 32));
            ctx.stroke();
          }
          continue;
        }
        if (p.kind === 'lowgrav') {
          ctx.fillStyle = 'rgba(167, 139, 250, 0.10)';
          ctx.fillRect(p.x, p.y, p.w, p.h);
          ctx.strokeStyle = 'rgba(167, 139, 250, 0.3)';
          ctx.strokeRect(p.x, p.y, p.w, p.h);
          continue;
        }
        if (p.kind === 'barrier') {
          ctx.fillStyle = 'rgba(251, 191, 36, 0.28)';
          ctx.fillRect(p.x, p.y, p.w, p.h);
          ctx.strokeStyle = '#fbbf24';
          ctx.lineWidth = 2;
          ctx.strokeRect(p.x, p.y, p.w, p.h);
          continue;
        }

        // Solid / Oneway / Boost / Crumble / Bounce
        if (p.kind === 'crumble') {
          ctx.fillStyle = p.crumbleTimer > 0 ? '#93c5fd' : '#1e3a8a';
          ctx.fillRect(p.x, p.y, p.w, p.h);
          ctx.fillStyle = '#38bdf8';
          ctx.fillRect(p.x, p.y, p.w, 4);
        } else if (p.kind === 'boost') {
          ctx.fillStyle = '#292524';
          ctx.fillRect(p.x, p.y, p.w, p.h);
          ctx.fillStyle = '#f59e0b';
          ctx.fillRect(p.x, p.y, p.w, 5);
          // Animated chevron arrows
          ctx.fillStyle = '#fde047';
          const shift = (worldTime * 180) % 40;
          for (let ax = p.x + shift; ax < p.x + p.w - 16; ax += 40) {
            ctx.beginPath();
            ctx.moveTo(ax, p.y + 8);
            ctx.lineTo(ax + 10, p.y + 13);
            ctx.lineTo(ax, p.y + 18);
            ctx.fill();
          }
        } else if (p.kind === 'bounce') {
          ctx.fillStyle = '#065f46';
          ctx.fillRect(p.x, p.y, p.w, p.h);
          ctx.fillStyle = '#34d399';
          ctx.fillRect(p.x, p.y, p.w, 6);
        } else if (p.kind === 'oneway') {
          ctx.fillStyle = theme.groundFill;
          ctx.fillRect(p.x, p.y, p.w, p.h);
          ctx.fillStyle = theme.groundTop;
          ctx.fillRect(p.x, p.y, p.w, 4);
        } else {
          ctx.fillStyle = theme.groundFill;
          ctx.fillRect(p.x, p.y, p.w, p.h);
          ctx.fillStyle = theme.groundTop;
          ctx.fillRect(p.x, p.y, p.w, 6);
        }
      }

      // Hazards
      for (const h of stage.hazards) {
        if (h.kind === 'spikes') {
          ctx.fillStyle = '#f43f5e';
          const teeth = Math.max(2, Math.floor(h.w / 14));
          const tw = h.w / teeth;
          for (let i = 0; i < teeth; i++) {
            ctx.beginPath();
            ctx.moveTo(h.x + i * tw, h.y + h.h);
            ctx.lineTo(h.x + i * tw + tw / 2, h.y);
            ctx.lineTo(h.x + (i + 1) * tw, h.y + h.h);
            ctx.closePath();
            ctx.fill();
          }
        } else if (h.kind === 'lava') {
          ctx.fillStyle = '#ea580c';
          ctx.fillRect(h.x, h.y, h.w, h.h);
          ctx.fillStyle = '#fb923c';
          ctx.fillRect(h.x, h.y, h.w, 8);
        } else if (h.kind === 'laser') {
          const active = !h.cycleMs || (elapsedMs % h.cycleMs) / h.cycleMs <= 0.55;
          ctx.fillStyle = '#475569';
          ctx.fillRect(h.x - 4, h.y - 6, h.w + 8, 8);
          if (active) {
            ctx.fillStyle = 'rgba(244, 63, 94, 0.85)';
            ctx.fillRect(h.x + 4, h.y, h.w - 8, h.h);
          } else {
            ctx.fillStyle = 'rgba(244, 63, 94, 0.18)';
            ctx.fillRect(h.x + 7, h.y, 2, h.h);
          }
        }
      }

      // Checkpoints
      for (const cp of checkpoints) {
        ctx.fillStyle = '#475569';
        ctx.fillRect(cp.x + 8, cp.y - 36, 4, 80);
        ctx.fillStyle = cp.activated ? '#10b981' : '#94a3b8';
        ctx.beginPath();
        ctx.moveTo(cp.x + 12, cp.y - 34);
        ctx.lineTo(cp.x + 36, cp.y - 24);
        ctx.lineTo(cp.x + 12, cp.y - 14);
        ctx.closePath();
        ctx.fill();
      }

      // Goal Aether Gate
      const goalUnlocked = !boss || boss.defeated;
      ctx.save();
      ctx.translate(stage.goal.x, stage.goal.y);
      ctx.strokeStyle = goalUnlocked ? '#fbbf24' : '#475569';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(0, 0, 26 + Math.sin(worldTime * 4) * 2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = goalUnlocked ? 'rgba(251, 191, 36, 0.25)' : 'rgba(71, 85, 105, 0.2)';
      ctx.beginPath();
      ctx.arc(0, 0, 20, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Collectibles
      for (const c of collectibles) {
        if (c.collected) continue;
        const bobY = c.y + Math.sin(worldTime * 4 + c.bobOffset) * 5;
        ctx.save();
        ctx.translate(c.x, bobY);
        if (c.kind === 'shard') {
          ctx.fillStyle = '#38bdf8';
          ctx.beginPath();
          ctx.moveTo(0, -10);
          ctx.lineTo(7, 0);
          ctx.lineTo(0, 10);
          ctx.lineTo(-7, 0);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = '#e0f2fe';
          ctx.beginPath();
          ctx.moveTo(0, -5);
          ctx.lineTo(3, 0);
          ctx.lineTo(0, 5);
          ctx.lineTo(-3, 0);
          ctx.closePath();
          ctx.fill();
        } else if (c.kind === 'key') {
          ctx.fillStyle = '#fbbf24';
          ctx.beginPath();
          ctx.arc(0, -4, 7, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillRect(-2, 2, 4, 12);
          ctx.fillRect(2, 8, 5, 3);
        } else {
          // Memory Fragment
          ctx.fillStyle = '#c084fc';
          ctx.beginPath();
          ctx.arc(0, 0, 10, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#f3e8ff';
          ctx.lineWidth = 2;
          ctx.stroke();
        }
        ctx.restore();
      }

      // Ghost Runner (Speed Race or Personal Best Ghost)
      if (raceGhost && raceGhost.frames.length > 1) {
        const gf = raceGhost.frames;
        let idx = 0;
        while (idx < gf.length - 1 && gf[idx + 1].t < elapsedMs) {
          idx++;
        }
        const a = gf[idx];
        const b = gf[Math.min(gf.length - 1, idx + 1)];
        const span = Math.max(1, b.t - a.t);
        const frac = Math.max(0, Math.min(1, (elapsedMs - a.t) / span));
        const gx = a.x + (b.x - a.x) * frac;
        const gy = a.y + (b.y - a.y) * frac;

        ctx.save();
        ctx.globalAlpha = 0.42;
        ctx.fillStyle = '#38bdf8';
        ctx.fillRect(gx + 4, gy + 12, 20, 26);
        ctx.beginPath();
        ctx.arc(gx + 14, gy + 8, 8, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Live Party Teammates (real-time synced ghosts with outfits & emotes)
      const nowMs = Date.now();
      for (const mate of partyMembersRef.current) {
        if (myUid && mate.uid === myUid) continue;
        const mateOutfit = OUTFITS.find((o) => o.id === mate.outfitId) || OUTFITS[0];
        ctx.save();
        ctx.globalAlpha = 0.85;
        // Flowing scarf
        ctx.strokeStyle = mateOutfit.scarfColor;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(mate.x + 14 - mate.facing * 6, mate.y + 16);
        ctx.lineTo(mate.x + 14 - mate.facing * 24, mate.y + 18 + Math.sin(worldTime * 10) * 3);
        ctx.stroke();

        // Body
        ctx.fillStyle = mate.surgeActive ? '#f59e0b' : mateOutfit.primaryColor;
        ctx.fillRect(mate.x + 4, mate.y + 12, 20, 28);
        ctx.beginPath();
        ctx.arc(mate.x + 14, mate.y + 8, 9, 0, Math.PI * 2);
        ctx.fill();
        // Eye visor
        ctx.fillStyle = mateOutfit.glowColor;
        ctx.fillRect(mate.x + (mate.facing === 1 ? 15 : 8), mate.y + 6, 5, 3);

        // Callsign badge
        ctx.font = 'bold 11px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
        const label = mate.displayName.slice(0, 14);
        const tw = ctx.measureText(label).width + 10;
        ctx.fillRect(mate.x + 14 - tw / 2, mate.y - 22, tw, 15);
        ctx.fillStyle = '#e2e8f0';
        ctx.fillText(label, mate.x + 14, mate.y - 11);

        // Quick emote bubble (3.5s)
        if (mate.emote && nowMs - mate.emoteAt < 3500) {
          const emW = ctx.measureText(mate.emote).width + 12;
          ctx.fillStyle = '#f59e0b';
          ctx.fillRect(mate.x + 14 - emW / 2, mate.y - 42, emW, 17);
          ctx.fillStyle = '#0f172a';
          ctx.fillText(mate.emote, mate.x + 14, mate.y - 30);
        }
        ctx.restore();
      }

      // Enemies
      for (const e of enemies) {
        if (!e.alive) continue;
        ctx.save();
        ctx.fillStyle = e.hitFlash > 0 ? '#ffffff' : e.kind === 'sentinel' ? '#64748b' : e.kind === 'drone' ? '#be123c' : '#3f3f46';
        ctx.fillRect(e.x, e.y, e.w, e.h);
        ctx.fillStyle = '#fb7185';
        ctx.fillRect(e.x + (e.vx > 0 ? e.w - 10 : 4), e.y + 8, 6, 6);
        ctx.restore();
      }

      // Boss Rendering
      if (boss && !boss.defeated) {
        ctx.save();
        const isTelegraph = boss.state === 'telegraph';
        ctx.fillStyle =
          boss.hitFlash > 0
            ? '#ffffff'
            : isTelegraph
              ? '#fbbf24'
              : boss.archetype === 'vorax'
                ? '#18181b'
                : boss.archetype === 'ember_beast'
                  ? '#ea580c'
                  : boss.archetype === 'mecha_titan'
                    ? '#475569'
                    : boss.archetype === 'crystal_golem'
                      ? '#0284c7'
                      : '#065f46';
        ctx.fillRect(boss.x, boss.y, boss.w, boss.h);
        ctx.strokeStyle = boss.phase === 2 ? '#fbbf24' : theme.accentColor;
        ctx.lineWidth = 3;
        ctx.strokeRect(boss.x, boss.y, boss.w, boss.h);

        // Eyes / Core visor
        ctx.fillStyle = isTelegraph ? '#ffffff' : '#f43f5e';
        ctx.fillRect(boss.x + 14, boss.y + 20, 12, 8);
        ctx.fillRect(boss.x + boss.w - 26, boss.y + 20, 12, 8);
        ctx.restore();
      }

      // Projectiles
      for (const pr of projectiles) {
        ctx.fillStyle = pr.color;
        ctx.beginPath();
        ctx.arc(pr.x, pr.y, pr.radius, 0, Math.PI * 2);
        ctx.fill();
      }

      // Afterimages
      for (const ai of afterimages) {
        ctx.save();
        ctx.globalAlpha = ai.alpha;
        ctx.fillStyle = ai.color;
        ctx.fillRect(ai.x + 4, ai.y + 12, 20, 26);
        ctx.restore();
      }

      // Kai (Protagonist)
      const flashHide = player.invulnTimer > 0 && Math.floor(worldTime * 18) % 2 === 0;
      if (!flashHide) {
        // Flowing Scarf
        ctx.strokeStyle = outfit.scarfColor;
        ctx.lineWidth = 6;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(player.scarfPoints[0].x, player.scarfPoints[0].y);
        for (let i = 1; i < player.scarfPoints.length; i++) {
          ctx.lineTo(player.scarfPoints[i].x, player.scarfPoints[i].y);
        }
        ctx.stroke();

        // Body
        ctx.fillStyle = player.surgeTimer > 0 ? '#f59e0b' : outfit.primaryColor;
        ctx.fillRect(player.x + 4, player.y + 14, 20, 22);

        // Boots
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(player.x + 5, player.y + 35, 7, 7);
        ctx.fillRect(player.x + 16, player.y + 35, 7, 7);

        // Head
        ctx.fillStyle = '#fde68a';
        ctx.beginPath();
        ctx.arc(player.x + 14, player.y + 10, 9, 0, Math.PI * 2);
        ctx.fill();

        // Hair
        ctx.fillStyle = '#1e293b';
        ctx.beginPath();
        ctx.arc(player.x + 14, player.y + 7, 9, Math.PI, Math.PI * 2);
        ctx.fill();

        // Glowing Gauntlet
        ctx.fillStyle = outfit.glowColor;
        ctx.fillRect(
          player.facing === 1 ? player.x + 18 : player.x + 2,
          player.y + 20,
          8,
          8
        );
      }

      // Energy Spin Visual Arc
      if (player.spinTimer > 0) {
        ctx.save();
        ctx.strokeStyle = outfit.glowColor;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(
          player.x + player.w / 2,
          player.y + player.h / 2,
          44 + (spinPower - 1) * 8,
          worldTime * 22,
          worldTime * 22 + Math.PI * 1.4
        );
        ctx.stroke();
        ctx.restore();
      }

      // Particles
      for (const pt of particles) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
        ctx.fillStyle = pt.color;
        ctx.fillRect(pt.x - pt.size / 2, pt.y - pt.size / 2, pt.size, pt.size);
        ctx.restore();
      }

      ctx.restore();
    };

    let rafId = 0;
    let lastTime = performance.now();
    let accumulator = 0;
    const FIXED_DT = 1 / 60;

    const frame = (now: number) => {
      const delta = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      if (!pausedRef.current && !ended) {
        accumulator += delta;
        while (accumulator >= FIXED_DT) {
          stepPhysics(FIXED_DT);
          accumulator -= FIXED_DT;
        }
      }
      renderScene();
      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafId);
  }, [stage, save, isSpeedRace, raceGhost, partyMutator, myUid, restartToken, onStageClear, onGameOver]);

  const formatTime = (ms: number) => {
    const totalSec = ms / 1000;
    const mins = Math.floor(totalSec / 60);
    const secs = Math.floor(totalSec % 60);
    const hundredths = Math.floor((ms % 1000) / 10);
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
  };

  const showMobilePad = save.settings.showTouchControls || isTouchViewport;

  return (
    <div className="flex flex-col items-center w-full max-w-[1160px] mx-auto px-2.5 sm:px-6 py-2 sm:py-3 select-none">
      {/* Unobtrusive Top Game HUD */}
      <div className="w-full flex flex-wrap items-center justify-between gap-2.5 sm:gap-4 bg-slate-900/95 border border-slate-800 rounded-xl px-3 sm:px-4 py-2 sm:py-2.5 mb-2.5 sm:mb-3">
        <div className="flex flex-wrap items-center gap-3 sm:gap-5 min-w-0">
          <div className="flex items-center gap-1.5 sm:gap-2">
            <span className="text-xs font-medium text-slate-400">HP</span>
            <div className="flex items-center gap-1" aria-label={`Health ${hud.hp} of ${hud.maxHp}`}>
              {Array.from({ length: hud.maxHp }).map((_, i) => (
                <span
                  key={i}
                  className={`inline-block w-3 h-3 sm:w-3.5 sm:h-3.5 rounded-sm transition-colors ${
                    i < hud.hp ? 'bg-rose-500' : 'bg-slate-800 border border-slate-700'
                  }`}
                />
              ))}
            </div>
            <span className="text-xs font-mono tabular-nums text-slate-200">
              {hud.hp}/{hud.maxHp}
            </span>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            <span className="text-xs font-medium text-slate-400">Surge</span>
            <div className="w-16 sm:w-24 h-2.5 bg-slate-800 rounded-full overflow-hidden border border-slate-700">
              <div
                className={`h-full transition-all duration-150 ${
                  hud.surgeActive ? 'bg-amber-400' : hud.surge >= 100 ? 'bg-amber-500' : 'bg-sky-400'
                }`}
                style={{ width: `${hud.surgeActive ? 100 : hud.surge}%` }}
              />
            </div>
            <span className="text-xs font-mono tabular-nums text-slate-200 whitespace-nowrap">
              {hud.surgeActive ? 'ACTIVE' : hud.surge >= 100 ? 'READY' : `${hud.surge}%`}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between sm:justify-end gap-3 sm:gap-5 w-full sm:w-auto text-xs sm:text-sm">
          <div className="flex items-center gap-3 sm:gap-4">
            <div className="flex items-center gap-1.5 text-sky-300 font-mono tabular-nums">
              <span>Shards</span>
              <span className="font-semibold text-white">
                {hud.shards}/{hud.totalShards}
              </span>
            </div>
            {hud.keys > 0 && (
              <div className="flex items-center gap-1.5 text-amber-300 font-mono tabular-nums">
                <span>Keys</span>
                <span className="font-semibold text-white">{hud.keys}</span>
              </div>
            )}
            <div className="font-mono tabular-nums text-slate-100 font-semibold">
              {formatTime(hud.timeMs)}
            </div>
            {hud.combo >= 2 && (
              <div className="px-2 py-0.5 rounded bg-amber-500/20 border border-amber-500/40 text-amber-300 font-mono text-xs font-semibold">
                {hud.combo}x Combo
              </div>
            )}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setRestartToken((t) => t + 1)}
              className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors"
              title="Quick Restart Stage"
              aria-label="Quick Restart Stage"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onToggleMute}
              className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors"
              title={save.settings.muted ? 'Unmute Audio' : 'Mute Audio'}
              aria-label={save.settings.muted ? 'Unmute Audio' : 'Mute Audio'}
            >
              {save.settings.muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={onTogglePause}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-medium transition-colors whitespace-nowrap shrink-0"
            >
              <Pause className="w-3.5 h-3.5" />
              Pause
            </button>
          </div>
        </div>
      </div>

      {/* Party Live Progress & Quick Emotes Strip */}
      {partyMembers && partyMembers.length > 0 && (
        <div className="w-full flex flex-wrap items-center justify-between gap-2 bg-slate-900/90 border border-slate-800 rounded-xl px-3 py-2 mb-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-3 min-w-0">
            <span className={`font-semibold ${getMutatorDef(partyMutator).accentClass}`}>
              Party ({partyMembers.length}) · {getMutatorDef(partyMutator).name}
            </span>
            {partyMembers
              .filter((m) => !myUid || m.uid !== myUid)
              .map((m) => {
                const pct = m.finished
                  ? 100
                  : Math.max(0, Math.min(99, Math.round((m.x / Math.max(1, stage.goal.x)) * 100)));
                return (
                  <span key={m.uid} className="text-slate-300 font-mono tabular-nums truncate">
                    {m.displayName}:{' '}
                    <strong className={m.finished ? 'text-emerald-400' : 'text-sky-300'}>
                      {m.finished ? 'Goal!' : `${pct}%`}
                    </strong>
                  </span>
                );
              })}
          </div>
          {onSendPartyEmote && (
            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              {PARTY_QUICK_EMOTES.map((em) => (
                <button
                  key={em}
                  type="button"
                  onClick={() => onSendPartyEmote(em)}
                  className="px-2 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-[11px] font-medium text-amber-300"
                >
                  {em}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Boss Health Bar (only during Boss encounters) */}
      {hud.bossName && hud.bossMaxHp && (
        <div className="w-full bg-slate-900/95 border border-slate-800 rounded-lg px-3 sm:px-4 py-2 mb-2.5 flex items-center justify-between gap-3 sm:gap-4">
          <div className="flex items-center gap-1.5 sm:gap-2 text-xs sm:text-sm font-medium text-slate-100 whitespace-nowrap truncate">
            <span>{hud.bossName}</span>
            <span className="text-slate-500" aria-hidden="true">·</span>
            <span className="text-amber-400">Phase {hud.bossPhase}</span>
          </div>
          <div className="flex-1 h-2.5 bg-slate-800 rounded-full overflow-hidden min-w-[60px]">
            <div
              className="h-full bg-rose-500 transition-all duration-150"
              style={{ width: `${Math.max(0, ((hud.bossHp || 0) / hud.bossMaxHp) * 100)}%` }}
            />
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-300 shrink-0">
            {hud.bossHp}/{hud.bossMaxHp}
          </span>
        </div>
      )}

      {/* Main Playfield Canvas */}
      <div className="relative w-full aspect-[1120/620] bg-slate-950 rounded-xl overflow-hidden border border-slate-800 shadow-2xl">
        <canvas
          ref={canvasRef}
          width={VIEW_W}
          height={VIEW_H}
          className="w-full h-full block"
        />
      </div>

      {/* Desktop Control Strip */}
      <div className="hidden sm:flex w-full flex-wrap items-center justify-between gap-3 mt-3 px-1 text-xs text-slate-400">
        <div className="flex flex-wrap items-center gap-4">
          <span>Move: A/D or Arrows</span>
          <span aria-hidden="true">·</span>
          <span>Jump / Air Boost: Space</span>
          <span aria-hidden="true">·</span>
          <span>Velocity Dash: {save.settings.controlPreset === 'wasd_jkl' ? 'K' : 'Shift'}</span>
          <span aria-hidden="true">·</span>
          <span>Energy Spin: {save.settings.controlPreset === 'wasd_jkl' ? 'J' : 'X'}</span>
          <span aria-hidden="true">·</span>
          <span>Aether Surge: {save.settings.controlPreset === 'wasd_jkl' ? 'L' : 'Z'}</span>
        </div>
        <span className="font-mono tabular-nums text-slate-400">
          Par Time: {stage.parTimeSec}s
        </span>
      </div>

      {/* Responsive Mobile Virtual Touch Controls (fits 320px+ with zero horizontal swipe) */}
      {showMobilePad && (
        <div
          className="w-full flex items-end justify-between gap-2 mt-3 px-0.5 touch-none select-none"
          onContextMenu={(e) => e.preventDefault()}
        >
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                inputRef.current.left = true;
              }}
              onPointerUp={() => (inputRef.current.left = false)}
              onPointerLeave={() => (inputRef.current.left = false)}
              onPointerCancel={() => (inputRef.current.left = false)}
              className="w-14 h-14 sm:w-16 sm:h-14 rounded-xl bg-slate-800 active:bg-slate-700 border border-slate-700 text-slate-100 font-semibold text-sm touch-none"
            >
              Left
            </button>
            <button
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                inputRef.current.right = true;
              }}
              onPointerUp={() => (inputRef.current.right = false)}
              onPointerLeave={() => (inputRef.current.right = false)}
              onPointerCancel={() => (inputRef.current.right = false)}
              className="w-14 h-14 sm:w-16 sm:h-14 rounded-xl bg-slate-800 active:bg-slate-700 border border-slate-700 text-slate-100 font-semibold text-sm touch-none"
            >
              Right
            </button>
          </div>

          <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 shrink-0">
            <button
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                inputRef.current.spinJustPressed = true;
              }}
              className="w-14 h-12 sm:h-14 rounded-xl bg-slate-800 active:bg-slate-700 border border-slate-700 text-sky-300 font-semibold text-xs touch-none"
            >
              Spin
            </button>
            <button
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                inputRef.current.dashJustPressed = true;
              }}
              className="w-14 h-12 sm:h-14 rounded-xl bg-slate-800 active:bg-slate-700 border border-slate-700 text-amber-300 font-semibold text-xs touch-none"
            >
              Dash
            </button>
            <button
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                inputRef.current.surgeJustPressed = true;
              }}
              className="w-14 h-12 sm:h-14 rounded-xl bg-amber-600/30 active:bg-amber-600/50 border border-amber-500/50 text-amber-200 font-semibold text-xs touch-none"
            >
              Surge
            </button>
            <button
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                inputRef.current.jumpHeld = true;
                inputRef.current.jumpJustPressed = true;
              }}
              onPointerUp={() => (inputRef.current.jumpHeld = false)}
              onPointerLeave={() => (inputRef.current.jumpHeld = false)}
              onPointerCancel={() => (inputRef.current.jumpHeld = false)}
              className="w-14 h-12 sm:w-16 sm:h-14 rounded-xl bg-emerald-600 active:bg-emerald-500 text-white font-semibold text-xs sm:text-sm touch-none"
            >
              Jump
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
