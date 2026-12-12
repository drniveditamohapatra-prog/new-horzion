import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Camera, Pause, RotateCcw, Volume2, VolumeX } from 'lucide-react';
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

interface Game3DCanvasProps {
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
  onSwitchTo2D: () => void;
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
  crumbleTimer: number;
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

interface Particle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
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

const SCALE = 0.032;
const _tmpVec = new THREE.Vector3();
const _tmpColor = new THREE.Color();
const _dummyObj = new THREE.Object3D();

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export const Game3DCanvas: React.FC<Game3DCanvasProps> = ({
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
  onSwitchTo2D,
  onStageClear,
  onGameOver,
  onAntiCheatIncident,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const partyMembersRef = useRef<PartyMemberTelemetry[]>(partyMembers || []);
  partyMembersRef.current = partyMembers || [];
  const onPublishPartyStateRef = useRef(onPublishPartyState);
  onPublishPartyStateRef.current = onPublishPartyState;
  const onAntiCheatRef = useRef(onAntiCheatIncident);
  onAntiCheatRef.current = onAntiCheatIncident;

  const [cameraPreset, setCameraPreset] = useState<'angled' | 'chase'>('angled');
  const cameraPresetRef = useRef(cameraPreset);
  cameraPresetRef.current = cameraPreset;

  const [webglError, setWebglError] = useState<string | null>(null);
  const [restartToken, setRestartToken] = useState(0);
  const [isTouchViewport, setIsTouchViewport] = useState(false);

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

  const inputRef = useRef({
    left: false,
    right: false,
    jumpHeld: false,
    jumpJustPressed: false,
    dashJustPressed: false,
    spinJustPressed: false,
    surgeJustPressed: false,
  });

  const callbacksRef = useRef({ onStageClear, onGameOver, onTogglePause });
  callbacksRef.current = { onStageClear, onGameOver, onTogglePause };

  useEffect(() => {
    const checkTouch = () => {
      setIsTouchViewport(
        window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 900
      );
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
        callbacksRef.current.onTogglePause();
        return;
      }
      if (e.repeat) return;

      const isJkl = save.settings.controlPreset === 'wasd_jkl';
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') inputRef.current.left = true;
      if (e.code === 'ArrowRight' || e.code === 'KeyD') inputRef.current.right = true;

      const isJump = e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW';
      const isDash = isJkl
        ? e.code === 'KeyK' || e.code === 'ShiftLeft' || e.code === 'ShiftRight'
        : e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'KeyK';
      const isSpin = isJkl
        ? e.code === 'KeyJ' || e.code === 'KeyX'
        : e.code === 'KeyX' || e.code === 'KeyJ';
      const isSurge = isJkl
        ? e.code === 'KeyL' || e.code === 'KeyZ'
        : e.code === 'KeyZ' || e.code === 'KeyL';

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
  }, [save.settings.controlPreset]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    setWebglError(null);
    const isSoftwareGl = detectSoftwareWebGL();

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError('WebGL 3D rendering is unavailable on this device.');
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setWebglError('3D graphics context paused. You can switch to 2D Classic anytime.');
    };
    const handleContextRestored = () => {
      setWebglError(null);
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

    const theme = WORLD_THEMES[stage.worldId];
    const isWorldRestored = save.restoredWorlds.includes(stage.worldId);
    const outfit = OUTFITS.find((o) => o.id === save.selectedOutfit) || OUTFITS[0];

    const scene = new THREE.Scene();
    const bgColorHex = isWorldRestored ? theme.restoredSkyBottom : theme.skyBottom;
    const bgColor = new THREE.Color(bgColorHex);
    scene.background = bgColor;
    scene.fog = new THREE.FogExp2(bgColorHex, 0.016);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmremGenerator.dispose();

    const width = Math.max(320, container.clientWidth || 1120);
    const height = Math.max(180, container.clientHeight || 620);
    renderer.setSize(width, height, false);

    const camera = new THREE.PerspectiveCamera(48, width / height, 0.2, 220);

    // Three-point lighting rig
    const hemiLight = new THREE.HemisphereLight(
      isWorldRestored ? theme.accentColor : '#94a3b8',
      '#0f172a',
      0.85
    );
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight('#fff4d6', 1.65);
    keyLight.position.set(16, 28, 18);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.width = 1024;
    keyLight.shadow.mapSize.height = 1024;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    const shadowBound = 24;
    keyLight.shadow.camera.left = -shadowBound;
    keyLight.shadow.camera.right = shadowBound;
    keyLight.shadow.camera.top = shadowBound;
    keyLight.shadow.camera.bottom = -shadowBound;
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 85;
    scene.add(keyLight);
    scene.add(keyLight.target);

    const rimLight = new THREE.DirectionalLight(theme.accentColor, 0.9);
    rimLight.position.set(-14, 12, -16);
    scene.add(rimLight);

    // Track disposable geometries & materials
    const disposables: { dispose: () => void }[] = [envTarget];
    const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
      disposables.push(g);
      return g;
    };
    const trackMat = <T extends THREE.Material>(m: T): T => {
      disposables.push(m);
      return m;
    };

    const to3dX = (px: number) => px * SCALE;
    const to3dY = (py: number) => (stage.height - py) * SCALE;

    // Shared Materials
    const stoneMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: theme.groundFill,
        roughness: 0.78,
        metalness: 0.14,
      })
    );
    const rimMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: theme.groundTop,
        emissive: theme.groundTop,
        emissiveIntensity: 0.28,
        roughness: 0.35,
        metalness: 0.45,
      })
    );
    const onewayMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: '#334155',
        roughness: 0.5,
        metalness: 0.35,
      })
    );
    const crumbleMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: '#38bdf8',
        emissive: '#0284c7',
        emissiveIntensity: 0.25,
        roughness: 0.4,
        metalness: 0.2,
      })
    );
    const boostMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: '#f59e0b',
        emissive: '#f59e0b',
        emissiveIntensity: 0.65,
        roughness: 0.25,
        metalness: 0.6,
      })
    );
    const bounceMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: '#34d399',
        emissive: '#10b981',
        emissiveIntensity: 0.5,
        roughness: 0.3,
        metalness: 0.35,
      })
    );
    const barrierMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: '#fbbf24',
        emissive: '#d97706',
        emissiveIntensity: 0.45,
        roughness: 0.22,
        metalness: 0.55,
      })
    );
    const fieldMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: theme.accentColor,
        emissive: theme.accentColor,
        emissiveIntensity: 0.35,
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
      })
    );

    // Scenic Instanced Background Pillars & Floating Monoliths
    const stageWidth3D = stage.width * SCALE;
    const pillarCount = 36;
    const pillarGeo = trackGeo(new THREE.BoxGeometry(1, 1, 1));
    const pillarMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: theme.parallaxNear,
        roughness: 0.85,
        metalness: 0.12,
      })
    );
    const bgInstanced = new THREE.InstancedMesh(pillarGeo, pillarMat, pillarCount);
    for (let i = 0; i < pillarCount; i++) {
      const px = (i / pillarCount) * (stageWidth3D + 24) - 8;
      const depthLayer = i % 2 === 0 ? -7.5 - (i % 5) * 1.8 : -14 - (i % 4) * 2.5;
      const h = 8 + ((i * 7) % 14);
      const w = 1.6 + ((i * 3) % 4) * 0.7;
      _dummyObj.position.set(px, h * 0.35 - 3, depthLayer);
      _dummyObj.scale.set(w, h, w * 0.9);
      _dummyObj.rotation.set(0, ((i * 19) % 30) * 0.02, 0);
      _dummyObj.updateMatrix();
      bgInstanced.setMatrixAt(i, _dummyObj.matrix);
      _tmpColor.set(i % 2 === 0 ? theme.parallaxNear : theme.parallaxFar);
      _tmpColor.offsetHSL(0, 0, ((i % 5) - 2) * 0.015);
      bgInstanced.setColorAt(i, _tmpColor);
    }
    bgInstanced.instanceMatrix.needsUpdate = true;
    if (bgInstanced.instanceColor) bgInstanced.instanceColor.needsUpdate = true;
    bgInstanced.computeBoundingSphere();
    scene.add(bgInstanced);

    // Distant floating Aether Ring accent
    const horizonRing = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(6.5, 0.22, 12, 48)),
      trackMat(
        new THREE.MeshStandardMaterial({
          color: theme.accentColor,
          emissive: theme.accentColor,
          emissiveIntensity: 0.5,
          roughness: 0.25,
          metalness: 0.75,
        })
      )
    );
    horizonRing.position.set(stageWidth3D * 0.5, 18, -26);
    scene.add(horizonRing);

    // Build Stage Platforms (Composite Groups)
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

    const platformMeshes: THREE.Group[] = platforms.map((p) => {
      const grp = new THREE.Group();
      const pw = p.w * SCALE;
      const ph = p.h * SCALE;
      const depth = p.kind === 'barrier' ? 2.4 : 3.2;

      if (p.kind === 'updraft' || p.kind === 'lowgrav') {
        const vol = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(pw, ph, 2.2)), fieldMat);
        grp.add(vol);
        const ring = new THREE.Mesh(
          trackGeo(new THREE.TorusGeometry(Math.min(pw * 0.4, 1.3), 0.06, 8, 24)),
          rimMat
        );
        ring.rotation.x = Math.PI / 2;
        grp.add(ring);
      } else if (p.kind === 'barrier') {
        const wall = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(pw, ph, depth)), barrierMat);
        wall.castShadow = true;
        wall.receiveShadow = true;
        grp.add(wall);
      } else {
        const bodyMat =
          p.kind === 'crumble'
            ? crumbleMat
            : p.kind === 'boost'
              ? boostMat
              : p.kind === 'bounce'
                ? bounceMat
                : p.kind === 'oneway'
                  ? onewayMat
                  : stoneMat;
        const body = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(pw, ph, depth)), bodyMat);
        body.castShadow = true;
        body.receiveShadow = true;
        grp.add(body);

        // Top glowing trim bar (non-z-fighting offset)
        const trimH = Math.min(0.2, ph * 0.35);
        const trim = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(pw + 0.04, trimH, depth + 0.06)),
          p.kind === 'boost' ? boostMat : p.kind === 'bounce' ? bounceMat : rimMat
        );
        trim.position.y = ph * 0.5 - trimH * 0.45 + 0.02;
        trim.receiveShadow = true;
        grp.add(trim);
      }

      grp.position.set(to3dX(p.x + p.w * 0.5), to3dY(p.y + p.h * 0.5), 0);
      scene.add(grp);
      return grp;
    });

    // Build Hazards
    const spikeGeo = trackGeo(new THREE.ConeGeometry(0.28, 0.52, 4));
    const spikeMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: '#f43f5e',
        emissive: '#be123c',
        emissiveIntensity: 0.45,
        roughness: 0.3,
        metalness: 0.65,
      })
    );
    const lavaMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: '#fb923c',
        emissive: '#ea580c',
        emissiveIntensity: 0.9,
        roughness: 0.25,
      })
    );
    const laserMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: '#fb7185',
        emissive: '#e11d48',
        emissiveIntensity: 1.2,
        roughness: 0.15,
      })
    );

    const hazardMeshes: { mesh: THREE.Object3D; hazard: StageDef['hazards'][number] }[] =
      stage.hazards.map((h) => {
        const hw = Math.max(0.3, h.w * SCALE);
        const hh = Math.max(0.3, h.h * SCALE);
        const grp = new THREE.Group();

        if (h.kind === 'spikes') {
          const count = Math.max(2, Math.floor(h.w / 18));
          for (let i = 0; i < count; i++) {
            const sp = new THREE.Mesh(spikeGeo, spikeMat);
            sp.position.x = -hw * 0.5 + ((i + 0.5) / count) * hw;
            sp.position.y = 0.05;
            grp.add(sp);
          }
        } else if (h.kind === 'laser') {
          const beam = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(hw, hh, 0.4)), laserMat);
          grp.add(beam);
        } else {
          const pool = new THREE.Mesh(
            trackGeo(new THREE.BoxGeometry(hw, hh, 3.0)),
            h.kind === 'lava' ? lavaMat : stoneMat
          );
          grp.add(pool);
        }

        grp.position.set(to3dX(h.x + h.w * 0.5), to3dY(h.y + h.h * 0.5), 0);
        scene.add(grp);
        return { mesh: grp, hazard: h };
      });

    // Build Checkpoints (3-part pedestals)
    const checkpoints = stage.checkpoints.map((cp) => ({ ...cp, activated: false }));
    const cpCrystalMatIdle = trackMat(
      new THREE.MeshStandardMaterial({ color: '#64748b', roughness: 0.4, metalness: 0.5 })
    );
    const cpCrystalMatActive = trackMat(
      new THREE.MeshStandardMaterial({
        color: '#34d399',
        emissive: '#10b981',
        emissiveIntensity: 0.85,
        roughness: 0.2,
        metalness: 0.4,
      })
    );
    const checkpointGroups = checkpoints.map((cp) => {
      const grp = new THREE.Group();
      const base = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.42, 0.52, 0.35, 8)), stoneMat);
      base.position.y = 0.175;
      const spire = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.14, 0.22, 1.1, 6)), onewayMat);
      spire.position.y = 0.85;
      const orb = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.32, 0)), cpCrystalMatIdle);
      orb.position.y = 1.65;
      grp.add(base, spire, orb);
      grp.position.set(to3dX(cp.x + 10), to3dY(cp.y + 24), -0.6);
      scene.add(grp);
      return { grp, orb };
    });

    // Build Goal Portal (4-part Archway + Spinning Core)
    const goalGroup = new THREE.Group();
    const pillarL = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.45, 3.2, 0.7)), stoneMat);
    pillarL.position.set(-1.1, 1.6, 0);
    const pillarR = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.45, 3.2, 0.7)), stoneMat);
    pillarR.position.set(1.1, 1.6, 0);
    const archTop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.8, 0.42, 0.85)), rimMat);
    archTop.position.set(0, 3.2, 0);
    const goalCore = new THREE.Mesh(
      trackGeo(new THREE.OctahedronGeometry(0.58, 0)),
      trackMat(
        new THREE.MeshStandardMaterial({
          color: '#fbbf24',
          emissive: theme.accentColor,
          emissiveIntensity: 0.85,
          roughness: 0.18,
          metalness: 0.7,
        })
      )
    );
    goalCore.position.set(0, 1.75, 0);
    goalGroup.add(pillarL, pillarR, archTop, goalCore);
    goalGroup.position.set(to3dX(stage.goal.x), to3dY(stage.goal.y + 42), 0);
    scene.add(goalGroup);

    // Build Collectibles (Composite 3D Shards, Keys, Memories)
    const collectibles = stage.collectibles.map((c) => ({
      ...c,
      collected: false,
      bobOffset: Math.random() * Math.PI * 2,
    }));

    const shardMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: '#38bdf8',
        emissive: '#0ea5e9',
        emissiveIntensity: 0.75,
        roughness: 0.15,
        metalness: 0.65,
      })
    );
    const keyMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: '#fbbf24',
        emissive: '#d97706',
        emissiveIntensity: 0.65,
        roughness: 0.2,
        metalness: 0.85,
      })
    );
    const memMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: '#c084fc',
        emissive: '#9333ea',
        emissiveIntensity: 0.8,
        roughness: 0.18,
        metalness: 0.5,
      })
    );

    const collectibleMeshes: THREE.Group[] = collectibles.map((c) => {
      const grp = new THREE.Group();
      if (c.kind === 'shard') {
        const gem = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.28, 0)), shardMat);
        const halo = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.36, 0.03, 6, 18)), shardMat);
        grp.add(gem, halo);
      } else if (c.kind === 'key') {
        const bow = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.26, 0.07, 8, 16)), keyMat);
        bow.position.y = 0.25;
        const shaft = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.06, 0.06, 0.55, 8)), keyMat);
        shaft.position.y = -0.15;
        const tooth = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.18, 0.08, 0.06)), keyMat);
        tooth.position.set(0.1, -0.34, 0);
        grp.add(bow, shaft, tooth);
      } else {
        const core = new THREE.Mesh(trackGeo(new THREE.DodecahedronGeometry(0.32, 0)), memMat);
        const ring = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.45, 0.04, 8, 22)), memMat);
        ring.rotation.x = Math.PI / 3;
        grp.add(core, ring);
      }
      grp.position.set(to3dX(c.x), to3dY(c.y), 0);
      scene.add(grp);
      return grp;
    });

    // Build Composite 3D Kai Model (8-part bottom-centered Group)
    const kaiGroup = new THREE.Group();
    const kaiArmorMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: outfit.primaryColor,
        roughness: 0.55,
        metalness: 0.28,
      })
    );
    const kaiScarfMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: outfit.scarfColor,
        emissive: outfit.scarfColor,
        emissiveIntensity: 0.35,
        roughness: 0.45,
        metalness: 0.15,
      })
    );
    const kaiGlowMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: outfit.glowColor,
        emissive: outfit.glowColor,
        emissiveIntensity: 0.9,
        roughness: 0.2,
        metalness: 0.65,
      })
    );
    const skinMat = trackMat(
      new THREE.MeshStandardMaterial({ color: '#fde68a', roughness: 0.65, metalness: 0.05 })
    );
    const bootMat = trackMat(
      new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.7, metalness: 0.2 })
    );

    const bootL = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.24, 0.26, 0.32)), bootMat);
    bootL.position.set(-0.16, 0.13, 0.14);
    bootL.castShadow = true;
    const bootR = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.24, 0.26, 0.32)), bootMat);
    bootR.position.set(0.16, 0.13, -0.14);
    bootR.castShadow = true;

    const torso = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.56, 0.62, 0.42)), kaiArmorMat);
    torso.position.set(0, 0.56, 0);
    torso.castShadow = true;

    const chestTrim = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.6, 0.16, 0.44)), kaiScarfMat);
    chestTrim.position.set(0, 0.84, 0);

    const head = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.26, 14, 12)), skinMat);
    head.position.set(0, 1.12, 0);
    head.castShadow = true;

    const hair = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.28, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.58)),
      bootMat
    );
    hair.position.set(-0.02, 1.14, 0);

    const gauntlet = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.24, 0.24, 0.24)), kaiGlowMat);
    gauntlet.position.set(0.32, 0.56, 0.2);

    const spinRing = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(1.15, 0.07, 8, 28)),
      trackMat(
        new THREE.MeshStandardMaterial({
          color: '#38bdf8',
          emissive: '#38bdf8',
          emissiveIntensity: 1.0,
          transparent: true,
          opacity: 0.85,
        })
      )
    );
    spinRing.rotation.x = Math.PI / 2;
    spinRing.position.y = 0.65;
    spinRing.visible = false;

    const scarfSegments: THREE.Mesh[] = Array.from({ length: 4 }, (_, i) => {
      const seg = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.24 - i * 0.03, 0.12, 0.18)),
        kaiScarfMat
      );
      seg.position.set(-0.35 - i * 0.22, 0.82, 0);
      return seg;
    });

    kaiGroup.add(bootL, bootR, torso, chestTrim, head, hair, gauntlet, spinRing, ...scarfSegments);
    scene.add(kaiGroup);

    // Optional Speed Race Ghost 3D runner
    let ghostGroup: THREE.Group | null = null;
    if (isSpeedRace && raceGhost && raceGhost.frames.length > 0) {
      ghostGroup = new THREE.Group();
      const ghostMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: '#38bdf8',
          emissive: '#0ea5e9',
          emissiveIntensity: 0.7,
          transparent: true,
          opacity: 0.42,
          depthWrite: false,
        })
      );
      const gBody = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.28, 0.62, 6, 12)), ghostMat);
      gBody.position.y = 0.65;
      ghostGroup.add(gBody);
      scene.add(ghostGroup);
    }

    // Pool of up to 3 Live Party Teammates in 3D space
    const partyMateMeshes = Array.from({ length: 3 }, (_, idx) => {
      const grp = new THREE.Group();
      const bodyMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: '#38bdf8',
          roughness: 0.35,
          metalness: 0.3,
          transparent: true,
          opacity: 0.92,
        })
      );
      const scarfMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: '#f59e0b',
          emissive: '#f59e0b',
          emissiveIntensity: 0.45,
        })
      );
      const body = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.28, 0.58, 6, 10)), bodyMat);
      body.position.y = 0.62;
      const head = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.23, 12, 10)), bodyMat);
      head.position.y = 1.15;
      const scarf = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.45, 0.12, 0.16)), scarfMat);
      scarf.position.set(-0.32, 0.86, 0);
      grp.add(body, head, scarf);
      grp.position.z = (idx + 1) * 0.45 * (idx % 2 === 0 ? -1 : 1);
      grp.visible = false;
      scene.add(grp);
      return { grp, bodyMat, scarfMat };
    });

    // Build Composite Enemies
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

    const enemyMatRed = trackMat(
      new THREE.MeshStandardMaterial({ color: '#e11d48', roughness: 0.4, metalness: 0.45 })
    );
    const enemyMatArmored = trackMat(
      new THREE.MeshStandardMaterial({ color: '#6d28d9', roughness: 0.35, metalness: 0.65 })
    );
    const enemyEyeMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: '#fde047',
        emissive: '#f59e0b',
        emissiveIntensity: 1.0,
      })
    );

    const enemyGroups: THREE.Group[] = enemies.map((e) => {
      const grp = new THREE.Group();
      if (e.kind === 'drone') {
        const core = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.38, 12, 10)), enemyMatRed);
        core.position.y = 0.55;
        const wingRing = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.55, 0.06, 8, 20)), enemyEyeMat);
        wingRing.rotation.x = Math.PI / 2;
        wingRing.position.y = 0.55;
        const eye = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.14, 8, 8)), enemyEyeMat);
        eye.position.set(0, 0.55, 0.34);
        grp.add(core, wingRing, eye);
      } else if (e.kind === 'sentinel') {
        const base = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.95, 0.35, 0.7)), bootMat);
        base.position.y = 0.175;
        const body = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.82, 0.78, 0.65)), enemyMatArmored);
        body.position.y = 0.74;
        const visor = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.54, 0.18, 0.68)), enemyEyeMat);
        visor.position.y = 0.84;
        const crest = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.28, 0.38, 4)), enemyMatArmored);
        crest.position.y = 1.32;
        grp.add(base, body, visor, crest);
      } else {
        const body = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.84, 0.56, 0.6)), enemyMatRed);
        body.position.y = 0.45;
        const legL = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.2, 0.25, 0.3)), bootMat);
        legL.position.set(-0.24, 0.125, 0);
        const legR = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.2, 0.25, 0.3)), bootMat);
        legR.position.set(0.24, 0.125, 0);
        const eye = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.42, 0.14, 0.62)), enemyEyeMat);
        eye.position.set(0, 0.52, 0);
        grp.add(body, legL, legR, eye);
      }
      grp.position.set(to3dX(e.x + e.w * 0.5), to3dY(e.y + e.h), 0);
      scene.add(grp);
      return grp;
    });

    // Build Composite Boss Model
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

    let bossGroup: THREE.Group | null = null;
    let bossAuraRing: THREE.Mesh | null = null;
    if (boss) {
      bossGroup = new THREE.Group();
      const bw = boss.w * SCALE;
      const bh = boss.h * SCALE;
      const bossBodyMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: boss.archetype === 'vorax' ? '#312e81' : theme.accentColor,
          roughness: 0.32,
          metalness: 0.62,
        })
      );
      const hull = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(bw * 0.85, bh * 0.72, 1.35)), bossBodyMat);
      hull.position.y = bh * 0.45;
      hull.castShadow = true;
      const pauldronL = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.55, 0.55, 1.5)), stoneMat);
      pauldronL.position.set(-bw * 0.48, bh * 0.7, 0);
      const pauldronR = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.55, 0.55, 1.5)), stoneMat);
      pauldronR.position.set(bw * 0.48, bh * 0.7, 0);
      const crown = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.6, 0.75, 4)), keyMat);
      crown.position.y = bh * 0.96;
      const visor = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(bw * 0.58, 0.24, 1.4)), enemyEyeMat);
      visor.position.y = bh * 0.64;
      bossAuraRing = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(bw * 0.85, 0.08, 8, 28)), keyMat);
      bossAuraRing.rotation.x = Math.PI / 2;
      bossAuraRing.position.y = bh * 0.45;
      bossAuraRing.visible = false;
      bossGroup.add(hull, pauldronL, pauldronR, crown, visor, bossAuraRing);
      bossGroup.position.set(to3dX(boss.x + boss.w * 0.5), to3dY(boss.y + boss.h), 0);
      scene.add(bossGroup);
    }

    // Pooled 3D Projectiles & Particles (zero runtime allocations)
    const projGeo = trackGeo(new THREE.SphereGeometry(0.24, 10, 10));
    const projEnemyMat = trackMat(
      new THREE.MeshStandardMaterial({ color: '#fb7185', emissive: '#e11d48', emissiveIntensity: 1.1 })
    );
    const projPlayerMat = trackMat(
      new THREE.MeshStandardMaterial({ color: '#38bdf8', emissive: '#0ea5e9', emissiveIntensity: 1.1 })
    );
    const projPool = Array.from({ length: 32 }, () => {
      const m = new THREE.Mesh(projGeo, projEnemyMat);
      m.visible = false;
      scene.add(m);
      return m;
    });

    const partGeo = trackGeo(new THREE.SphereGeometry(0.11, 6, 6));
    const partMats = {
      amber: trackMat(new THREE.MeshBasicMaterial({ color: '#fbbf24' })),
      sky: trackMat(new THREE.MeshBasicMaterial({ color: '#38bdf8' })),
      emerald: trackMat(new THREE.MeshBasicMaterial({ color: '#34d399' })),
      crimson: trackMat(new THREE.MeshBasicMaterial({ color: '#f43f5e' })),
    };
    const partPool = Array.from({ length: 64 }, () => {
      const m = new THREE.Mesh(partGeo, partMats.amber);
      m.visible = false;
      scene.add(m);
      return m;
    });

    // Skill-tree + Party Synergy + Spice Mutators derived constants (matched 1:1 with 2D mode)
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
    };

    const antiCheat = new AntiCheatMonitor((trigger) => {
      onAntiCheatRef.current?.({
        category: trigger.category,
        severity: trigger.severity,
        detail: trigger.detail,
        stageOrZone: `${stage.name} (3D)`,
        actionTaken: trigger.actionTaken,
      });
    });
    antiCheat.grantGraceWindow(1000, player.x, player.y, 0);

    const particles: Particle[] = [];
    const projectiles: Projectile[] = [];
    const ghostFrames: GhostFrame[] = [];
    let lastGhostSampleMs = -100;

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
    let shakeTime = 0;
    let shakeIntensity = 0;

    let camX3D = to3dX(player.x + player.w * 0.5);
    let camY3D = to3dY(player.y) + 2.4;
    camera.position.set(camX3D, camY3D + 2.6, 17);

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
        if (particles.length >= 64) particles.shift();
        const ang = Math.random() * Math.PI * 2;
        const spd = speed * (0.3 + Math.random() * 0.85);
        particles.push({
          x,
          y,
          z: (Math.random() - 0.5) * 28,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 30,
          vz: (Math.random() - 0.5) * spd * 0.45,
          life,
          maxLife: life,
          size: 0.7 + Math.random() * 0.8,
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
      triggerShake(0.35, 0.24);
      spawnParticles(player.x + player.w / 2, player.y + player.h / 2, 12, '#ef4444', 220, 0.5);

      if (player.hp <= 0) {
        ended = true;
        callbacksRef.current.onGameOver();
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

      for (const p of platforms) {
        p.prevX = p.x;
        p.prevY = p.y;
        if (p.moveX !== 0) p.x = p.baseX + Math.sin(worldTime * p.speed) * p.moveX;
        if (p.moveY !== 0) p.y = p.baseY + Math.sin(worldTime * p.speed) * p.moveY;
        if (p.kind === 'crumble') {
          if (p.crumbleTimer > 0) {
            p.crumbleTimer -= dt;
            if (p.crumbleTimer <= 0) {
              p.broken = true;
              p.crumbleTimer = -2.4;
              spawnParticles(p.x + p.w / 2, p.y + p.h / 2, 10, '#38bdf8', 130, 0.45);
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

      let inUpdraft = false;
      let inLowGrav = false;
      for (const p of platforms) {
        if (p.broken) continue;
        if (p.kind === 'updraft' && rectsOverlap(player.x, player.y, player.w, player.h, p.x, p.y, p.w, p.h)) {
          inUpdraft = true;
        }
        if (p.kind === 'lowgrav' && rectsOverlap(player.x, player.y, player.w, player.h, p.x, p.y, p.w, p.h)) {
          inLowGrav = true;
        }
      }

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
      if (player.surgeTimer > 0) player.surgeTimer = Math.max(0, player.surgeTimer - dt);

      if (inp.surgeJustPressed) {
        inp.surgeJustPressed = false;
        if (player.surge >= 100 && player.surgeTimer <= 0) {
          player.surge = 0;
          player.surgeTimer = 5.0;
          player.doubleJumpAvailable = true;
          player.dashCooldown = 0;
          sound.surge();
          triggerShake(0.4, 0.3);
          spawnParticles(player.x + player.w / 2, player.y + player.h / 2, 24, '#fbbf24', 320, 0.7);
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

      if (inp.dashJustPressed) {
        inp.dashJustPressed = false;
        if (player.dashCooldown <= 0 && player.dashTimer <= 0) {
          player.dashTimer = 0.19;
          player.dashCooldown = player.surgeTimer > 0 ? dashCooldownMax * 0.45 : dashCooldownMax;
          player.vx = player.facing * (player.surgeTimer > 0 ? 780 : 690);
          player.vy = 0;
          sound.dash();
          spawnParticles(player.x + player.w / 2, player.y + player.h / 2, 10, '#fbbf24', 150, 0.32);
        }
      }

      if (inp.spinJustPressed) {
        inp.spinJustPressed = false;
        if (player.spinCooldown <= 0) {
          player.spinTimer = 0.24;
          player.spinCooldown = 0.36;
          sound.spin();
        }
      }

      const moveDir = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
      if (moveDir !== 0 && player.dashTimer <= 0) player.facing = moveDir as 1 | -1;

      const targetMaxSpeed = runSpeed * (player.surgeTimer > 0 ? 1.32 : 1.0);
      if (player.dashTimer > 0) {
        player.dashTimer -= dt;
        player.vy = 0;
      } else {
        const accel = player.grounded ? 2600 : 1850;
        const friction = player.grounded ? 2300 : 850;
        if (moveDir !== 0) {
          const desired = moveDir * targetMaxSpeed;
          const step = Math.abs(player.vx) <= targetMaxSpeed || Math.sign(player.vx) !== moveDir ? accel : 650;
          player.vx += Math.sign(desired - player.vx) * Math.min(Math.abs(desired - player.vx), step * dt);
        } else {
          const decel = Math.min(Math.abs(player.vx), friction * dt);
          player.vx -= Math.sign(player.vx) * decel;
        }
      }

      if (player.grounded) {
        player.coyoteTimer = 0.11;
        player.doubleJumpAvailable = true;
        player.airBoostRemaining = airBoostMax;
      } else {
        player.coyoteTimer = Math.max(0, player.coyoteTimer - dt);
      }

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
          spawnParticles(player.x + player.w / 2, player.y + player.h, 10, '#fbbf24', 160, 0.38);
        }
      }

      if (!inp.jumpHeld && player.vy < -210) player.vy *= 0.88;
      if (player.dashTimer <= 0) {
        player.vy += (inLowGrav || partyMutator === 'low_gravity_dash' ? 760 : 1440) * dt;
        if (inUpdraft) {
          player.vy = Math.max(-440, player.vy - 2150 * dt);
        } else if (inp.jumpHeld && !player.grounded && player.vy > 40 && player.airBoostRemaining > 0) {
          player.airBoostRemaining = Math.max(0, player.airBoostRemaining - dt);
          player.vy = Math.min(player.vy, 95);
        }
        player.vy = Math.min(player.vy, 780);
      }

      const maxDisp = Math.max(Math.abs(player.vx * dt), Math.abs(player.vy * dt));
      const subSteps = Math.max(1, Math.min(8, Math.ceil(maxDisp / 8)));
      const subDt = dt / subSteps;
      let landedAnyStep = false;
      let carriedThisFrame = false;

      for (let step = 0; step < subSteps; step++) {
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
            if (p.kind === 'barrier' && (player.dashTimer > 0 || player.spinTimer > 0 || player.surgeTimer > 0)) {
              p.broken = true;
              sound.hitEnemy();
              triggerShake(0.25, 0.15);
              spawnParticles(p.x + p.w / 2, p.y + p.h / 2, 16, '#fbbf24', 240, 0.55);
              continue;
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
              if (p.kind === 'boost') player.vx = Math.max(player.vx, 580);
              if (p.kind === 'crumble' && p.crumbleTimer === 0) p.crumbleTimer = 0.58;
            }
          } else if (player.vy < 0) {
            player.y = p.y + p.h;
            player.vy = 0;
          }
        }
      }
      player.grounded = landedAnyStep;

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

      for (const h of stage.hazards) {
        if (h.kind === 'laser' && h.cycleMs) {
          if ((elapsedMs % h.cycleMs) / h.cycleMs > 0.55) continue;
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
        allowVerticalBurst: player.dashTimer > 0 || player.surgeTimer > 0,
      });
      if (acRes.clampedPosition) {
        player.x = acRes.clampedPosition.x;
        player.y = acRes.clampedPosition.y;
        player.vx = 0;
        player.vy = 0;
      }

      for (let i = 0; i < checkpoints.length; i++) {
        const cp = checkpoints[i];
        if (!cp.activated && rectsOverlap(player.x, player.y, player.w, player.h, cp.x - 16, cp.y - 44, 36, 68)) {
          cp.activated = true;
          checkpointGroups[i].orb.material = cpCrystalMatActive;
          player.respawnX = cp.x;
          player.respawnY = cp.y - 10;
          if (checkpointHeal > 0) player.hp = Math.min(maxHp, player.hp + checkpointHeal);
          sound.checkpoint();
          spawnParticles(cp.x + 10, cp.y, 14, '#34d399', 160, 0.5);
        }
      }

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
          }
        }
      }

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

        const ecx = e.x + e.w / 2;
        const ecy = e.y + e.h / 2;
        const spinHit = player.spinTimer > 0 && Math.hypot(ecx - pcx, ecy - pcy) < spinRadius + 14;
        const bodyOverlap = rectsOverlap(player.x, player.y, player.w, player.h, e.x, e.y, e.w, e.h);
        const stompHit = bodyOverlap && player.vy > 40 && player.y + player.h < e.y + e.h * 0.6;
        const dashHit = bodyOverlap && (player.dashTimer > 0 || player.surgeTimer > 0);

        if (spinHit || stompHit || dashHit) {
          if (e.hitFlash <= 0) {
            e.hp -= spinHit ? spinPower : stompHit ? 1 : 2;
            e.hitFlash = 0.22;
            sound.hitEnemy();
            if (stompHit || (spinHit && !player.grounded)) {
              player.vy = -370;
              player.doubleJumpAvailable = true;
            }
            if (e.hp <= 0) {
              e.alive = false;
              enemiesDefeated += 1;
              combo += 1;
              comboTimer = 3.5;
              if (combo > maxCombo) maxCombo = combo;
              const comboBoost = 1 + Math.min(1.0, combo * 0.1);
              player.surge = Math.min(100, player.surge + 16 * surgeChargeMult * comboBoost);
              spawnParticles(ecx, ecy, 14, '#fbbf24', 220, 0.5);
            }
          }
        } else if (bodyOverlap) {
          hurtPlayer(pcx < ecx ? -1 : 1);
        }
      }

      if (boss && !boss.defeated) {
        boss.hitFlash = Math.max(0, boss.hitFlash - dt);
        if (boss.hp <= boss.maxHp * 0.5 && boss.phase === 1) {
          boss.phase = 2;
          triggerShake(0.4, 0.3);
          spawnParticles(boss.x + boss.w / 2, boss.y + boss.h / 2, 22, '#fbbf24', 280, 0.65);
        }
        const speedMult = boss.phase === 2 ? 1.38 : 1.0;
        boss.stateTimer -= dt * speedMult;

        if (boss.state === 'idle') {
          if (boss.archetype === 'ember_beast') {
            const targetX = 620 + Math.sin(worldTime * 2) * 320;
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
              const dir = pcx < boss.x + boss.w / 2 ? -1 : 1;
              boss.vx = dir * (boss.archetype === 'mecha_titan' ? 520 : 410) * speedMult;
              boss.stateTimer = 0.85;
            } else if (boss.attackPattern === 1) {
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
                  color: '#f43f5e',
                  life: 3.2,
                });
              }
              boss.state = 'recover';
              boss.stateTimer = 1.05;
            } else {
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
              triggerShake(0.3, 0.2);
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

        const bcx = boss.x + boss.w / 2;
        const bcy = boss.y + boss.h / 2;
        const spinBossHit = player.spinTimer > 0 && Math.hypot(bcx - pcx, bcy - pcy) < spinRadius + 38;
        const bossOverlap = rectsOverlap(player.x, player.y, player.w, player.h, boss.x, boss.y, boss.w, boss.h);
        const stompBoss = bossOverlap && player.vy > 30 && player.y + player.h < boss.y + boss.h * 0.55;
        const dashBoss = bossOverlap && (player.dashTimer > 0 || player.surgeTimer > 0);

        if ((spinBossHit || stompBoss || dashBoss) && boss.hitFlash <= 0) {
          boss.hp = Math.max(0, boss.hp - (spinBossHit ? spinPower : dashBoss ? 2 : 1));
          boss.hitFlash = 0.25;
          player.surge = Math.min(100, player.surge + 12 * surgeChargeMult);
          sound.hitEnemy();
          if (stompBoss || (spinBossHit && !player.grounded)) {
            player.vy = -410;
            player.doubleJumpAvailable = true;
          }
          if (boss.hp <= 0) {
            boss.defeated = true;
            enemiesDefeated += 1;
            sound.victory();
            triggerShake(0.45, 0.35);
            spawnParticles(bcx, bcy, 28, '#34d399', 320, 0.85);
          }
        } else if (bossOverlap && boss.hitFlash <= 0 && boss.state !== 'recover') {
          hurtPlayer(pcx < bcx ? -1 : 1);
        }
      }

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
            }
          }
        } else if (rectsOverlap(pr.x - pr.radius, pr.y - pr.radius, pr.radius * 2, pr.radius * 2, player.x + 3, player.y + 3, player.w - 6, player.h - 6)) {
          hurtPlayer(pr.vx > 0 ? 1 : -1);
          projectiles.splice(i, 1);
        }
      }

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
            shardsCollected += partyMutator === 'shard_frenzy' ? 2 : 1;
            combo += 1;
            comboTimer = 3.5;
            if (combo > maxCombo) maxCombo = combo;
            const comboBoost = 1 + Math.min(1.0, combo * 0.08);
            player.surge = Math.min(100, player.surge + 7 * surgeChargeMult * comboBoost);
            sound.shard();
            spawnParticles(c.x, c.y, 6, '#38bdf8', 130, 0.35);
          } else if (c.kind === 'key') {
            keysFound.push(c.id);
            sound.rareCollectible();
            spawnParticles(c.x, c.y, 12, '#fbbf24', 180, 0.55);
          } else if (c.kind === 'memory' && c.memoryId) {
            memoriesFound.push(c.memoryId);
            sound.rareCollectible();
            spawnParticles(c.x, c.y, 12, '#c084fc', 180, 0.55);
          }
        }
      }

      if (comboTimer > 0) {
        comboTimer = Math.max(0, comboTimer - dt);
        if (comboTimer <= 0) combo = 0;
      }

      for (let i = particles.length - 1; i >= 0; i--) {
        const pt = particles[i];
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        pt.z += pt.vz * dt;
        pt.life -= dt;
        if (pt.life <= 0) particles.splice(i, 1);
      }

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

      const bossCleared = !boss || boss.defeated;
      if (bossCleared && Math.hypot(pcx - stage.goal.x, pcy - stage.goal.y) < 48) {
        ended = true;
        sound.victory();
        const finalTimeMs = Math.round(elapsedMs);
        const existingRecord = save.completedStages[stage.id];
        const isNewRecord = !existingRecord || finalTimeMs < existingRecord.bestTimeMs;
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
            finishTimeMs: finalTimeMs,
          });
        }
        const summary: StageRunSummary = {
          stageId: stage.id,
          stageName: stage.name,
          worldId: stage.worldId,
          timeMs: finalTimeMs,
          parTimeMs: stage.parTimeSec * 1000,
          shardsCollected,
          totalShards,
          enemiesDefeated,
          keysFound,
          memoriesFound,
          damageTaken,
          xpEarned: 60 + shardsCollected * 4 + maxCombo * 3 + (damageTaken === 0 ? 40 : 0),
          isNewRecord,
          worldJustRestored: stage.type === 'BOSS' && !save.restoredWorlds.includes(stage.worldId),
          isFinalBoss: stage.id === 'w5_boss',
        };
        const recordedGhost: GhostRecord = {
          stageId: stage.id,
          runnerName: 'Kai (You)',
          timeMs: finalTimeMs,
          frames: ghostFrames,
          recordedAt: new Date().toISOString(),
        };
        callbacksRef.current.onStageClear(summary, recordedGhost);
      }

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

      if (shakeTime > 0) shakeTime = Math.max(0, shakeTime - dt);
    };

    const sync3DScene = (dt: number) => {
      const t = elapsedMs / 1000;

      // Sync platforms
      for (let i = 0; i < platforms.length; i++) {
        const p = platforms[i];
        const grp = platformMeshes[i];
        grp.visible = !p.broken;
        grp.position.set(to3dX(p.x + p.w * 0.5), to3dY(p.y + p.h * 0.5), 0);
        if (p.kind === 'crumble' && p.crumbleTimer > 0) {
          grp.position.x += Math.sin(t * 45) * 0.06;
        }
      }

      // Sync laser hazards
      for (const hm of hazardMeshes) {
        if (hm.hazard.kind === 'laser' && hm.hazard.cycleMs) {
          hm.mesh.visible = (elapsedMs % hm.hazard.cycleMs) / hm.hazard.cycleMs <= 0.55;
        }
      }

      // Sync collectibles
      for (let i = 0; i < collectibles.length; i++) {
        const c = collectibles[i];
        const mesh = collectibleMeshes[i];
        mesh.visible = !c.collected;
        if (!c.collected) {
          mesh.position.set(
            to3dX(c.x),
            to3dY(c.y) + Math.sin(t * 3.4 + c.bobOffset) * 0.22,
            0
          );
          mesh.rotation.y = t * 2.4 + c.bobOffset;
        }
      }

      // Sync Goal Core
      goalCore.rotation.y = t * 1.8;
      goalCore.rotation.x = Math.sin(t * 1.5) * 0.25;
      horizonRing.rotation.z = t * 0.14;

      // Sync Kai composite actor
      kaiGroup.position.set(to3dX(player.x + player.w * 0.5), to3dY(player.y + player.h), 0);
      kaiGroup.rotation.y = player.facing === 1 ? 0 : Math.PI;
      kaiGroup.visible = player.invulnTimer <= 0 || Math.floor(player.invulnTimer * 18) % 2 === 0;
      const runCycle = Math.abs(player.vx) > 25 && player.grounded ? Math.sin(t * 18) * 0.22 : 0;
      bootL.position.z = 0.14 + runCycle;
      bootR.position.z = -0.14 - runCycle;
      spinRing.visible = player.spinTimer > 0 || player.surgeTimer > 0;
      if (spinRing.visible) spinRing.rotation.z = t * 14;
      for (let s = 0; s < scarfSegments.length; s++) {
        scarfSegments[s].position.y = 0.82 + Math.sin(t * 14 + s * 0.9) * 0.08;
      }

      // Sync Ghost
      if (ghostGroup && raceGhost && raceGhost.frames.length > 0) {
        const frames = raceGhost.frames;
        let gf = frames[frames.length - 1];
        for (let i = 0; i < frames.length; i++) {
          if (frames[i].t >= elapsedMs) {
            gf = frames[i];
            break;
          }
        }
        ghostGroup.position.set(to3dX(gf.x + 14), to3dY(gf.y + 42), -0.8);
      }

      // Sync Live Party 3D Runners
      const remoteMates = partyMembersRef.current.filter((m) => !myUid || m.uid !== myUid);
      for (let i = 0; i < partyMateMeshes.length; i++) {
        const entry = partyMateMeshes[i];
        const mate = remoteMates[i];
        if (mate) {
          entry.grp.visible = true;
          const mateOutfit = OUTFITS.find((o) => o.id === mate.outfitId) || OUTFITS[0];
          entry.bodyMat.color.set(mate.surgeActive ? '#f59e0b' : mateOutfit.primaryColor);
          entry.scarfMat.color.set(mateOutfit.scarfColor);
          entry.grp.position.set(to3dX(mate.x + 14), to3dY(mate.y + 42), -0.45 * (i + 1));
          entry.grp.rotation.y = mate.facing === 1 ? 0 : Math.PI;
        } else {
          entry.grp.visible = false;
        }
      }

      // Sync Enemies
      for (let i = 0; i < enemies.length; i++) {
        const e = enemies[i];
        const grp = enemyGroups[i];
        grp.visible = e.alive;
        if (e.alive) {
          grp.position.set(to3dX(e.x + e.w * 0.5), to3dY(e.y + e.h), 0);
          grp.rotation.y = e.vx >= 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
        }
      }

      // Sync Boss
      if (boss && bossGroup) {
        bossGroup.visible = !boss.defeated;
        if (!boss.defeated) {
          bossGroup.position.set(to3dX(boss.x + boss.w * 0.5), to3dY(boss.y + boss.h), 0);
          bossGroup.rotation.y = player.x < boss.x ? -Math.PI * 0.35 : Math.PI * 0.35;
          if (bossAuraRing) {
            bossAuraRing.visible = boss.phase === 2 || boss.state === 'telegraph';
            bossAuraRing.rotation.z = t * 4;
          }
        }
      }

      // Sync Projectiles
      for (let i = 0; i < projPool.length; i++) {
        const mesh = projPool[i];
        if (i < projectiles.length) {
          const pr = projectiles[i];
          mesh.visible = true;
          mesh.material = pr.fromPlayer ? projPlayerMat : projEnemyMat;
          mesh.position.set(to3dX(pr.x), to3dY(pr.y), 0);
        } else {
          mesh.visible = false;
        }
      }

      // Sync Particles
      for (let i = 0; i < partPool.length; i++) {
        const mesh = partPool[i];
        if (i < particles.length) {
          const pt = particles[i];
          mesh.visible = true;
          mesh.position.set(to3dX(pt.x), to3dY(pt.y), pt.z * SCALE);
          const s = pt.size * Math.max(0.15, pt.life / pt.maxLife);
          mesh.scale.setScalar(s);
          mesh.material =
            pt.color === '#38bdf8'
              ? partMats.sky
              : pt.color === '#34d399'
                ? partMats.emerald
                : pt.color === '#ef4444' || pt.color === '#f43f5e'
                  ? partMats.crimson
                  : partMats.amber;
        } else {
          mesh.visible = false;
        }
      }

      // Exponentially damped 3D follow camera + dynamic speed FOV
      const px3 = to3dX(player.x + player.w * 0.5);
      const py3 = to3dY(player.y + player.h * 0.5);
      const isAngled = cameraPresetRef.current === 'angled';
      const lookAheadX = (player.vx * 0.008) + player.facing * (isAngled ? 2.6 : 1.8);
      const targetCamX = px3 + lookAheadX;
      const targetCamY = Math.max(4.5, py3 + (isAngled ? 3.2 : 2.1));
      const targetCamZ = isAngled ? 16.5 : 12.8;

      camX3D = THREE.MathUtils.damp(camX3D, targetCamX, 6.5, dt);
      camY3D = THREE.MathUtils.damp(camY3D, targetCamY, 5.5, dt);
      const curZ = THREE.MathUtils.damp(camera.position.z, targetCamZ, 5.5, dt);

      const shakeX = shakeTime > 0 ? (Math.random() - 0.5) * shakeIntensity : 0;
      const shakeY = shakeTime > 0 ? (Math.random() - 0.5) * shakeIntensity : 0;

      camera.position.set(camX3D + (isAngled ? -2.2 : 0) + shakeX, camY3D + shakeY, curZ);
      _tmpVec.set(camX3D + 0.6, Math.max(2.5, py3 + 0.8), 0);
      camera.lookAt(_tmpVec);

      const desiredFov = player.dashTimer > 0 || player.surgeTimer > 0 ? 55 : 48;
      if (Math.abs(camera.fov - desiredFov) > 0.05) {
        camera.fov = THREE.MathUtils.damp(camera.fov, desiredFov, 7, dt);
        camera.updateProjectionMatrix();
      }

      // Move shadow-casting key light along with Kai for crisp shadows across whole level
      keyLight.position.set(camX3D + 12, 28, 18);
      keyLight.target.position.set(camX3D, 4, 0);
      keyLight.target.updateMatrixWorld();
    };

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(320, Math.floor(entry.contentRect.width));
        const h = Math.max(180, Math.floor(entry.contentRect.height));
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h, false);
      }
    });
    resizeObserver.observe(container);

    let frameId = 0;
    let disposed = false;
    let lastTime = performance.now();

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (typeof gl.fenceSync === 'function') {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed) return;
          const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (state === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 80);
          }
        };
        frameId = window.setTimeout(poll, 5);
      } else {
        frameId = window.setTimeout(cb, 80);
      }
    }

    const tick = () => {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min(0.033, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      if (!pausedRef.current && !ended) {
        stepPhysics(dt);
        hudTick += dt;
        if (hudTick >= 0.08) {
          hudTick = 0;
          setHud({
            hp: player.hp,
            maxHp,
            surge: Math.floor(player.surge),
            surgeActive: player.surgeTimer > 0,
            shards: shardsCollected,
            totalShards,
            keys: keysFound.length,
            combo,
            timeMs: Math.round(elapsedMs),
            dashReady: player.dashCooldown <= 0,
            bossName: boss && !boss.defeated ? boss.name : undefined,
            bossHp: boss ? boss.hp : undefined,
            bossMaxHp: boss ? boss.maxHp : undefined,
            bossPhase: boss ? boss.phase : undefined,
          });
        }
      }

      sync3DScene(dt);
      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    sync3DScene(0.016);
    if (isSoftwareGl) {
      renderer.render(scene, camera);
      afterDraw(tick);
    } else {
      frameId = requestAnimationFrame(tick);
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);
      for (const item of disposables) {
        item.dispose();
      }
      renderer.dispose();
      container.innerHTML = '';
    };
  }, [stage, isSpeedRace, raceGhost, partyMutator, myUid, save.selectedOutfit, save.skills, save.settings.reducedShake, save.restoredWorlds, restartToken]);

  const formatTime = (ms: number) => {
    const s = Math.floor(ms / 1000);
    const cs = Math.floor((ms % 1000) / 10);
    return `${s}.${String(cs).padStart(2, '0')}s`;
  };

  const showMobilePad = isTouchViewport || save.settings.showTouchControls;

  return (
    <div className="w-full max-w-[1160px] mx-auto px-3 sm:px-6 py-2 sm:py-3 select-none">
      {/* Top HUD Bar */}
      <div className="w-full flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 bg-slate-900 border border-slate-800 rounded-xl px-3 sm:px-4 py-2.5 mb-2.5">
        <div className="flex flex-wrap items-center justify-between sm:justify-start gap-3 sm:gap-5">
          <div className="flex items-center gap-1.5" aria-label="Health">
            {Array.from({ length: hud.maxHp }).map((_, i) => (
              <span
                key={i}
                className={`w-3 h-3 rounded-sm transition-colors ${
                  i < hud.hp ? 'bg-emerald-400' : 'bg-slate-700'
                }`}
              />
            ))}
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
              onClick={() => setCameraPreset((c) => (c === 'angled' ? 'chase' : 'angled'))}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-sky-300 text-xs font-medium transition-colors whitespace-nowrap"
              title="Toggle 3D Camera Angle"
            >
              <Camera className="w-3.5 h-3.5" />
              {cameraPreset === 'angled' ? 'Wide 3D' : 'Close 3D'}
            </button>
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
        <div className="w-full flex flex-wrap items-center justify-between gap-2 bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 mb-2.5 text-xs">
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
                const recentEmote = m.emote && Date.now() - m.emoteAt < 3500 ? ` · "${m.emote}"` : '';
                return (
                  <span key={m.uid} className="text-slate-300 font-mono tabular-nums truncate">
                    {m.displayName}:{' '}
                    <strong className={m.finished ? 'text-emerald-400' : 'text-sky-300'}>
                      {m.finished ? 'Goal!' : `${pct}%`}
                    </strong>
                    {recentEmote && <span className="text-amber-300 font-sans">{recentEmote}</span>}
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

      {/* Boss Health Bar */}
      {hud.bossName && hud.bossMaxHp && (
        <div className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 sm:px-4 py-2 mb-2.5 flex items-center justify-between gap-3 sm:gap-4">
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

      {/* 3D WebGL Playfield Viewport (zero backdrop-blur over WebGL) */}
      <div className="relative w-full aspect-[1120/620] bg-slate-950 rounded-xl overflow-hidden border border-slate-800 shadow-2xl">
        <div ref={mountRef} className="w-full h-full" />
        {webglError && (
          <div className="absolute inset-0 bg-slate-950 flex flex-col items-center justify-center p-6 text-center space-y-4">
            <p className="text-sm text-slate-300 max-w-md">{webglError}</p>
            <button
              type="button"
              onClick={onSwitchTo2D}
              className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-sm font-semibold"
            >
              Switch to 2D Classic
            </button>
          </div>
        )}
      </div>

      {/* Desktop Control Strip */}
      <div className="hidden sm:flex w-full flex-wrap items-center justify-between gap-3 mt-3 px-1 text-xs text-slate-400">
        <div className="flex flex-wrap items-center gap-4">
          <span>3D Mode Active</span>
          <span aria-hidden="true">·</span>
          <span>Move: A/D or Arrows</span>
          <span aria-hidden="true">·</span>
          <span>Jump / Air Boost: Space</span>
          <span aria-hidden="true">·</span>
          <span>Dash: {save.settings.controlPreset === 'wasd_jkl' ? 'K' : 'Shift'}</span>
          <span aria-hidden="true">·</span>
          <span>Spin: {save.settings.controlPreset === 'wasd_jkl' ? 'J' : 'X'}</span>
          <span aria-hidden="true">·</span>
          <span>Surge: {save.settings.controlPreset === 'wasd_jkl' ? 'L' : 'Z'}</span>
        </div>
        <span className="font-mono tabular-nums text-slate-400">
          Par Time: {stage.parTimeSec}s
        </span>
      </div>

      {/* Responsive Mobile Virtual Touch Controls */}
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
