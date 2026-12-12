import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { AntiCheatMonitor } from '../game/antiCheat';
import {
  buildTerrainGridAndGeometry,
  createOpenWorldBlueprint,
  getBiomeAt,
  OPEN_WORLD_RADIUS,
  OPEN_WORLD_WATER_LEVEL,
  OpenWorldNpcDef,
  OpenWorldPortalDef,
  OpenWorldWaystoneDef,
} from '../game/openWorldEngine';
import { OUTFITS } from '../game/progression';
import { sound } from '../game/sound';
import {
  AccountRole,
  AntiCheatCategory,
  AntiCheatSeverity,
  PartyMemberTelemetry,
  PlayerSave,
} from '../game/types';
import { OpenWorldHUD, OpenWorldHudState, SkyTimePreset } from './OpenWorldHUD';

interface OpenWorld3DViewProps {
  save: PlayerSave;
  displayName: string;
  accountRole: AccountRole;
  myUid?: string;
  partyMembers?: PartyMemberTelemetry[];
  onPublishPartyState?: (telemetry: {
    x: number;
    y: number;
    z?: number;
    facing: 1 | -1;
    dashing: boolean;
    surgeActive: boolean;
    hp: number;
    shards: number;
    finished: boolean;
    finishTimeMs: number;
  }) => void;
  onCollectReward: (shardsDelta: number, keyId?: string, xpDelta?: number) => void;
  onEnterBiomeStage: (stageId: string) => void;
  onExitOpenWorld: () => void;
  onToggleMute: () => void;
  onAntiCheatIncident?: (incident: {
    category: AntiCheatCategory;
    severity: AntiCheatSeverity;
    detail: string;
    stageOrZone: string;
    actionTaken: string;
  }) => void;
}

interface RuntimeProp {
  id: string;
  kind: 'orb' | 'crate';
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  radius: number;
  mass: number;
  mesh: THREE.Object3D;
}

interface RuntimeEnemy {
  id: string;
  kind: 'stalker' | 'drone';
  baseX: number;
  baseZ: number;
  x: number;
  y: number;
  z: number;
  patrolRadius: number;
  phase: number;
  hp: number;
  alive: boolean;
  respawnTimer: number;
  hitFlash: number;
  mesh: THREE.Group;
}

interface RuntimeCollectible {
  id: string;
  kind: 'shard' | 'key';
  x: number;
  y: number;
  z: number;
  collected: boolean;
  respawnTimer: number;
  bobOffset: number;
  mesh: THREE.Group;
}

interface Particle3D {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  size: number;
  kind: 'sky' | 'amber' | 'emerald' | 'crimson';
}

const _vecA = new THREE.Vector3();
const _vecB = new THREE.Vector3();
const _sunPos = new THREE.Vector3();
const _groundNormal = new THREE.Vector3();
const _axisVec = new THREE.Vector3();
const _quatTmp = new THREE.Quaternion();
const _dummyObj = new THREE.Object3D();
const _tmpColor = new THREE.Color();
const _fogTargetColor = new THREE.Color();
const _biomeFogColor = new THREE.Color();

const SKY_PRESETS: Record<
  SkyTimePreset,
  {
    elevation: number;
    azimuth: number;
    turbidity: number;
    rayleigh: number;
    mieCoeff: number;
    mieG: number;
    horizonHex: string;
    sunColor: string;
    sunIntensity: number;
    hemiSky: string;
    hemiGround: string;
    hemiIntensity: number;
    fogDensity: number;
    showStars: boolean;
    exposure: number;
  }
> = {
  day: {
    elevation: 36,
    azimuth: 145,
    turbidity: 4.2,
    rayleigh: 1.55,
    mieCoeff: 0.0042,
    mieG: 0.82,
    horizonHex: '#bae6fd',
    sunColor: '#fff6de',
    sunIntensity: 2.15,
    hemiSky: '#bae6fd',
    hemiGround: '#334155',
    hemiIntensity: 1.05,
    fogDensity: 0.0021,
    showStars: false,
    exposure: 1.05,
  },
  sunset: {
    elevation: 6.5,
    azimuth: 215,
    turbidity: 9.2,
    rayleigh: 2.75,
    mieCoeff: 0.006,
    mieG: 0.85,
    horizonHex: '#fdba74',
    sunColor: '#ffb366',
    sunIntensity: 1.9,
    hemiSky: '#fda4af',
    hemiGround: '#292524',
    hemiIntensity: 0.88,
    fogDensity: 0.0024,
    showStars: false,
    exposure: 1.0,
  },
  dawn: {
    elevation: 15,
    azimuth: 62,
    turbidity: 5.5,
    rayleigh: 2.0,
    mieCoeff: 0.005,
    mieG: 0.8,
    horizonHex: '#e0f2fe',
    sunColor: '#ffe4b5',
    sunIntensity: 1.95,
    hemiSky: '#bae6fd',
    hemiGround: '#3f3f46',
    hemiIntensity: 0.96,
    fogDensity: 0.0022,
    showStars: false,
    exposure: 1.02,
  },
  dusk: {
    elevation: -2.5,
    azimuth: 235,
    turbidity: 4.0,
    rayleigh: 1.1,
    mieCoeff: 0.004,
    mieG: 0.78,
    horizonHex: '#1e293b',
    sunColor: '#93c5fd',
    sunIntensity: 1.15,
    hemiSky: '#60a5fa',
    hemiGround: '#0f172a',
    hemiIntensity: 0.78,
    fogDensity: 0.0028,
    showStars: true,
    exposure: 0.92,
  },
};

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

function shortestAngleDiff(current: number, target: number): number {
  let diff = ((target - current + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

export const OpenWorld3DView: React.FC<OpenWorld3DViewProps> = ({
  save,
  displayName,
  accountRole,
  myUid,
  partyMembers,
  onPublishPartyState,
  onCollectReward,
  onEnterBiomeStage,
  onExitOpenWorld,
  onToggleMute,
  onAntiCheatIncident,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const partyMembersRef = useRef<PartyMemberTelemetry[]>(partyMembers || []);
  partyMembersRef.current = partyMembers || [];

  const callbacksRef = useRef({
    onCollectReward,
    onEnterBiomeStage,
    onExitOpenWorld,
    onPublishPartyState,
    onAntiCheatIncident,
  });
  callbacksRef.current = {
    onCollectReward,
    onEnterBiomeStage,
    onExitOpenWorld,
    onPublishPartyState,
    onAntiCheatIncident,
  };

  const [webglError, setWebglError] = useState<string | null>(null);
  const [resetCounter, setResetCounter] = useState(0);
  const [isTouchViewport, setIsTouchViewport] = useState(false);

  const [skyPreset, setSkyPreset] = useState<SkyTimePreset>('day');
  const skyPresetRef = useRef<SkyTimePreset>('day');
  skyPresetRef.current = skyPreset;

  const [mapOpen, setMapOpen] = useState(false);
  const mapOpenRef = useRef(false);
  mapOpenRef.current = mapOpen;

  const [showControlsStrip, setShowControlsStrip] = useState(true);
  const [zenMode, setZenMode] = useState(false);

  const [discoveredWaystones, setDiscoveredWaystones] = useState<string[]>(() => ['ws_nexus']);
  const discoveredWaystonesRef = useRef<string[]>(['ws_nexus']);
  discoveredWaystonesRef.current = discoveredWaystones;

  const [discoveryBanner, setDiscoveryBanner] = useState<{ title: string; detail: string } | null>(
    null
  );
  const bannerTimerRef = useRef<number>(0);

  const [activeDialogue, setActiveDialogue] = useState<{
    npc: OpenWorldNpcDef;
    lineIndex: number;
  } | null>(null);
  const activeDialogueRef = useRef(activeDialogue);
  activeDialogueRef.current = activeDialogue;

  const talkedNpcsRef = useRef<Set<string>>(new Set());
  const fastTravelTargetRef = useRef<OpenWorldWaystoneDef | null>(null);

  const collectedKeysRef = useRef<string[]>(save.collectedKeys);
  collectedKeysRef.current = save.collectedKeys;

  const maxHp = 4 + (save.skills.surv_hearts || 0);
  const [hud, setHud] = useState<OpenWorldHudState>({
    hp: maxHp,
    maxHp,
    stamina: 100,
    gliding: false,
    swimming: false,
    surge: 0,
    surgeActive: false,
    shardsEarned: 0,
    keyCount: save.collectedKeys.length,
    speedMs: 0,
    altitudeM: 3,
    playerX: 0,
    playerZ: 6,
    camYaw: 0,
    biomeName: 'Sanctuary Nexus Summit',
    biomeSubtitle: 'Grand Sunspire & Continent Crossroads',
    biomeAccent: '#fbbf24',
    dashReady: true,
    nearPortal: null,
    nearWaystone: null,
    nearNpc: null,
  });

  const hudRef = useRef(hud);
  hudRef.current = hud;

  const hudBlueprint = useMemo(() => createOpenWorldBlueprint(), []);

  const showDiscovery = useCallback((title: string, detail: string) => {
    window.clearTimeout(bannerTimerRef.current);
    setDiscoveryBanner({ title, detail });
    bannerTimerRef.current = window.setTimeout(() => {
      setDiscoveryBanner(null);
    }, 3600);
  }, []);

  const inputRef = useRef({
    forward: false,
    backward: false,
    left: false,
    right: false,
    yawLeft: false,
    yawRight: false,
    joyX: 0,
    joyY: 0,
    jumpHeld: false,
    jumpJustPressed: false,
    glideJustToggled: false,
    dashJustPressed: false,
    spinJustPressed: false,
    surgeJustPressed: false,
    interactJustPressed: false,
  });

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

  const cycleSkyPreset = useCallback(() => {
    sound.uiClick();
    setSkyPreset((prev) => {
      const order: SkyTimePreset[] = ['day', 'sunset', 'dawn', 'dusk'];
      return order[(order.indexOf(prev) + 1) % order.length];
    });
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault();
      }
      if (e.repeat) return;

      if (e.code === 'KeyM') {
        sound.uiClick();
        setMapOpen((prev) => !prev);
        return;
      }
      if (e.code === 'Escape') {
        if (mapOpenRef.current) {
          setMapOpen(false);
          return;
        }
        if (activeDialogueRef.current) {
          setActiveDialogue(null);
          return;
        }
      }
      if (e.code === 'KeyT') {
        cycleSkyPreset();
        return;
      }
      if (e.code === 'KeyH') {
        sound.uiClick();
        setZenMode((prev) => !prev);
        return;
      }

      const isJkl = save.settings.controlPreset === 'wasd_jkl';
      if (e.code === 'KeyW' || e.code === 'ArrowUp') inputRef.current.forward = true;
      if (e.code === 'KeyS' || e.code === 'ArrowDown') inputRef.current.backward = true;
      if (e.code === 'KeyA' || e.code === 'ArrowLeft') inputRef.current.left = true;
      if (e.code === 'KeyD' || e.code === 'ArrowRight') inputRef.current.right = true;
      if (e.code === 'KeyQ') inputRef.current.yawLeft = true;
      if (e.code === 'KeyR') inputRef.current.yawRight = true;

      const isJump = e.code === 'Space';
      const isDash = isJkl
        ? e.code === 'KeyK' || e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'KeyF'
        : e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'KeyK' || e.code === 'KeyF';
      const isSpin = isJkl ? e.code === 'KeyJ' || e.code === 'KeyX' : e.code === 'KeyX' || e.code === 'KeyJ';
      const isSurge = isJkl ? e.code === 'KeyL' || e.code === 'KeyZ' : e.code === 'KeyZ' || e.code === 'KeyL';

      if (isJump) {
        inputRef.current.jumpHeld = true;
        inputRef.current.jumpJustPressed = true;
      }
      if (e.code === 'KeyG') inputRef.current.glideJustToggled = true;
      if (isDash) inputRef.current.dashJustPressed = true;
      if (isSpin) inputRef.current.spinJustPressed = true;
      if (isSurge) inputRef.current.surgeJustPressed = true;
      if (e.code === 'KeyE' || e.code === 'Enter') inputRef.current.interactJustPressed = true;
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'KeyW' || e.code === 'ArrowUp') inputRef.current.forward = false;
      if (e.code === 'KeyS' || e.code === 'ArrowDown') inputRef.current.backward = false;
      if (e.code === 'KeyA' || e.code === 'ArrowLeft') inputRef.current.left = false;
      if (e.code === 'KeyD' || e.code === 'ArrowRight') inputRef.current.right = false;
      if (e.code === 'KeyQ') inputRef.current.yawLeft = false;
      if (e.code === 'KeyR') inputRef.current.yawRight = false;
      if (e.code === 'Space') inputRef.current.jumpHeld = false;
    };

    window.addEventListener('keydown', handleKeyDown, { passive: false });
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, [cycleSkyPreset, save.settings.controlPreset]);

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
      setWebglError('WebGL 3D rendering is unavailable on this browser.');
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.touchAction = 'none';

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setWebglError('3D graphics context paused. You can reload or exit back to World Map.');
    };
    const handleContextRestored = () => setWebglError(null);
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

    const scene = new THREE.Scene();
    const initialFogHex = SKY_PRESETS.day.horizonHex;
    scene.background = new THREE.Color(initialFogHex);
    scene.fog = new THREE.FogExp2(initialFogHex, SKY_PRESETS.day.fogDensity);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmremGenerator.dispose();

    const width = Math.max(320, container.clientWidth || window.innerWidth);
    const height = Math.max(240, container.clientHeight || window.innerHeight);
    renderer.setSize(width, height, false);

    // Wide open-world vista camera frustum (far = 950m)
    const camera = new THREE.PerspectiveCamera(56, width / height, 0.25, 950);

    // Preetham Atmospheric Sky Dome
    const sky = new Sky();
    sky.scale.setScalar(1800);
    scene.add(sky);

    // Three-point natural outdoor rig
    const hemiLight = new THREE.HemisphereLight('#bae6fd', '#334155', 1.05);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight('#fff6de', 2.15);
    keyLight.position.set(60, 85, 50);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.width = 1024;
    keyLight.shadow.mapSize.height = 1024;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.025;
    const sb = 34;
    keyLight.shadow.camera.left = -sb;
    keyLight.shadow.camera.right = sb;
    keyLight.shadow.camera.top = sb;
    keyLight.shadow.camera.bottom = -sb;
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 160;
    scene.add(keyLight);
    scene.add(keyLight.target);

    const rimLight = new THREE.DirectionalLight('#7dd3fc', 0.6);
    rimLight.position.set(-40, 26, -40);
    scene.add(rimLight);

    // Resource tracker for full disposal on unmount
    const disposables: { dispose: () => void }[] = [envTarget, sky.geometry, sky.material];
    const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
      disposables.push(g);
      return g;
    };
    const trackMat = <T extends THREE.Material>(m: T): T => {
      disposables.push(m);
      return m;
    };

    // High-altitude twinkling starfield for Dusk preset
    const starPositions = new Float32Array(360 * 3);
    for (let i = 0; i < 360; i++) {
      const th = Math.random() * Math.PI * 2;
      const ph = 0.18 + Math.random() * 1.25;
      const rr = 460;
      starPositions[i * 3] = Math.cos(ph) * Math.cos(th) * rr;
      starPositions[i * 3 + 1] = Math.sin(ph) * rr;
      starPositions[i * 3 + 2] = Math.cos(ph) * Math.sin(th) * rr;
    }
    const starGeo = trackGeo(new THREE.BufferGeometry());
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    const starMat = trackMat(new THREE.PointsMaterial({ color: '#e2e8f0', size: 2.0, transparent: true, opacity: 0.85 }));
    const starField = new THREE.Points(starGeo, starMat);
    starField.visible = false;
    scene.add(starField);

    const applySkyPreset = (presetKey: SkyTimePreset) => {
      const cfg = SKY_PRESETS[presetKey];
      const uniforms = sky.material.uniforms;
      uniforms['turbidity'].value = cfg.turbidity;
      uniforms['rayleigh'].value = cfg.rayleigh;
      uniforms['mieCoefficient'].value = cfg.mieCoeff;
      uniforms['mieDirectionalG'].value = cfg.mieG;
      const phi = THREE.MathUtils.degToRad(90 - cfg.elevation);
      const theta = THREE.MathUtils.degToRad(cfg.azimuth);
      _sunPos.setFromSphericalCoords(1, phi, theta);
      uniforms['sunPosition'].value.copy(_sunPos);

      keyLight.color.set(cfg.sunColor);
      keyLight.intensity = cfg.sunIntensity;
      hemiLight.color.set(cfg.hemiSky);
      hemiLight.groundColor.set(cfg.hemiGround);
      hemiLight.intensity = cfg.hemiIntensity;
      renderer.toneMappingExposure = cfg.exposure;
      starField.visible = cfg.showStars;
      if (scene.fog instanceof THREE.FogExp2) {
        scene.fog.density = cfg.fogDensity;
      }
    };
    let appliedSkyPreset: SkyTimePreset = skyPresetRef.current;
    applySkyPreset(appliedSkyPreset);

    // 1. Massive Seamless Continent Terrain Mesh + Shared Exact Triangle Grid
    const terrainSegs = isSoftwareGl ? 120 : 180;
    const { grid: terrain, geometry: rawTerrainGeo } = buildTerrainGridAndGeometry(terrainSegs);
    const terrainGeo = trackGeo(rawTerrainGeo);

    const terrainMat = trackMat(
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.88,
        metalness: 0.05,
      })
    );
    const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
    terrainMesh.receiveShadow = true;
    scene.add(terrainMesh);

    // 2. Vast Shimmering Coastal Sea & Aether River Water Plane + Distant Archipelago Horizon Mountains
    const waterGeo = trackGeo(new THREE.PlaneGeometry(920, 920, 32, 32));
    waterGeo.rotateX(-Math.PI / 2);
    const waterMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: '#0284c7',
        emissive: '#0c4a6e',
        emissiveIntensity: 0.2,
        roughness: 0.14,
        metalness: 0.65,
        transparent: true,
        opacity: 0.82,
      })
    );
    const waterMesh = new THREE.Mesh(waterGeo, waterMat);
    waterMesh.position.y = OPEN_WORLD_WATER_LEVEL;
    scene.add(waterMesh);

    // 18 Distant Mountain Peaks circling the vast outer sea (seamless panoramic horizon)
    const distantRockMat = trackMat(
      new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.92, metalness: 0.05 })
    );
    const distantLushMat = trackMat(
      new THREE.MeshStandardMaterial({ color: '#1e5b3f', roughness: 0.9, metalness: 0.04 })
    );
    for (let i = 0; i < 18; i++) {
      const ang = (i / 18) * Math.PI * 2 + 0.18;
      const dist = 295 + (i % 4) * 24;
      const peakH = 26 + (i % 5) * 9;
      const peakR = 24 + (i % 3) * 8;
      const mtn = new THREE.Mesh(
        trackGeo(new THREE.ConeGeometry(peakR, peakH, 7)),
        i % 2 === 0 ? distantLushMat : distantRockMat
      );
      mtn.position.set(
        Math.cos(ang) * dist,
        OPEN_WORLD_WATER_LEVEL + peakH * 0.42 - 1.5,
        Math.sin(ang) * dist
      );
      mtn.rotation.y = ang;
      scene.add(mtn);
    }

    // High-altitude Atmospheric Sky Clouds drifting slowly across the sky
    const cloudMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: '#f8fafc',
        emissive: '#cbd5e1',
        emissiveIntensity: 0.18,
        roughness: 0.95,
        transparent: true,
        opacity: 0.72,
      })
    );
    const cloudGroup = new THREE.Group();
    const cloudPuffGeo = trackGeo(new THREE.DodecahedronGeometry(6.5, 1));
    for (let i = 0; i < 18; i++) {
      const cg = new THREE.Group();
      const ang = (i / 18) * Math.PI * 2;
      const dist = 110 + (i % 4) * 52;
      for (let p = 0; p < 3; p++) {
        const puff = new THREE.Mesh(cloudPuffGeo, cloudMat);
        puff.position.set((p - 1) * 5.8, (p % 2) * 1.4, (p % 2) * 1.8);
        puff.scale.set(1.3 - Math.abs(p - 1) * 0.2, 0.48, 0.95);
        cg.add(puff);
      }
      cg.position.set(Math.cos(ang) * dist, 56 + (i % 4) * 9, Math.sin(ang) * dist);
      cg.rotation.y = -ang;
      cloudGroup.add(cg);
    }
    scene.add(cloudGroup);

    // 3. Build Continent World Blueprint
    const blueprint = createOpenWorldBlueprint(terrain.heightAt);

    // Sanctuary Summit Plaza Ring
    const stonePlazaMat = trackMat(
      new THREE.MeshStandardMaterial({ color: '#64748b', roughness: 0.76, metalness: 0.14 })
    );
    const darkStoneMat = trackMat(
      new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.82, metalness: 0.16 })
    );
    const goldMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: '#fbbf24',
        emissive: '#d97706',
        emissiveIntensity: 0.42,
        roughness: 0.25,
        metalness: 0.72,
      })
    );
    const plazaGroundY = terrain.heightAt(0, 0);
    const nexusMonument = new THREE.Group();
    const plazaStep = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(8.5, 9.4, 0.6, 28)),
      stonePlazaMat
    );
    plazaStep.position.y = -0.02;
    plazaStep.receiveShadow = true;
    const nexusRing = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(8.0, 0.16, 10, 56)),
      goldMat
    );
    nexusRing.rotation.x = Math.PI / 2;
    nexusRing.position.y = 0.3;
    nexusMonument.add(plazaStep, nexusRing);
    nexusMonument.position.set(0, plazaGroundY, 0);
    scene.add(nexusMonument);

    // Stone Arch Bridges spanning the Aether River
    for (const br of blueprint.bridges) {
      const bGrp = new THREE.Group();
      const deck = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(br.length, 0.5, br.width)),
        stonePlazaMat
      );
      deck.position.y = -0.25;
      deck.receiveShadow = true;
      deck.castShadow = true;

      const railGeo = trackGeo(new THREE.BoxGeometry(br.length, 0.75, 0.32));
      const railL = new THREE.Mesh(railGeo, darkStoneMat);
      railL.position.set(0, 0.38, -br.width * 0.5 + 0.16);
      railL.castShadow = true;
      const railR = new THREE.Mesh(railGeo, darkStoneMat);
      railR.position.set(0, 0.38, br.width * 0.5 - 0.16);
      railR.castShadow = true;

      const pierGeo = trackGeo(new THREE.BoxGeometry(1.4, 6.5, br.width * 0.88));
      const pierL = new THREE.Mesh(pierGeo, darkStoneMat);
      pierL.position.set(-br.length * 0.38, -3.3, 0);
      const pierR = new THREE.Mesh(pierGeo, darkStoneMat);
      pierR.position.set(br.length * 0.38, -3.3, 0);

      bGrp.add(deck, railL, railR, pierL, pierR);
      bGrp.position.set(br.x, br.deckY, br.z);
      bGrp.rotation.y = br.rotY;
      scene.add(bGrp);
    }

    // Towering Composite Landmarks (Orientation Anchors Visible Across the Continent!)
    const animatedRings: THREE.Mesh[] = [];
    for (const lm of blueprint.landmarks) {
      const ly = lm.kind === 'lighthouse' ? OPEN_WORLD_WATER_LEVEL - 0.2 : terrain.heightAt(lm.x, lm.z);
      const grp = new THREE.Group();
      const accentMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: lm.color,
          emissive: lm.color,
          emissiveIntensity: 0.65,
          roughness: 0.22,
          metalness: 0.65,
        })
      );

      if (lm.kind === 'sunspire') {
        const plinth = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(3.2, 4.0, 1.8, 8)), stonePlazaMat);
        plinth.position.y = 0.7;
        const shaft = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(2.3, 28, 8)), darkStoneMat);
        shaft.position.y = 15.2;
        shaft.castShadow = true;
        const halo = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(3.5, 0.22, 10, 36)), accentMat);
        halo.position.y = 26;
        const gem = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(1.5, 0)), accentMat);
        gem.position.y = 30.8;
        grp.add(plinth, shaft, halo, gem);
        animatedRings.push(halo);
      } else if (lm.kind === 'watchtower') {
        const keep = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(2.4, 3.0, 15, 8)), stonePlazaMat);
        keep.position.y = 7.2;
        keep.castShadow = true;
        const deck = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(3.4, 2.8, 1.4, 8)), darkStoneMat);
        deck.position.y = 15.2;
        const roof = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(3.7, 5.2, 8)), accentMat);
        roof.position.y = 18.4;
        grp.add(keep, deck, roof);
      } else if (lm.kind === 'cathedral') {
        const base = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(3.6, 4.4, 2.2, 6)), darkStoneMat);
        base.position.y = 0.9;
        const spireMain = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(2.2, 24, 6)), accentMat);
        spireMain.position.y = 13.5;
        const spireL = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(1.3, 15, 6)), accentMat);
        spireL.position.set(-2.5, 8.8, 0.5);
        spireL.rotation.z = 0.08;
        const spireR = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(1.3, 15, 6)), accentMat);
        spireR.position.set(2.5, 8.8, -0.5);
        spireR.rotation.z = -0.08;
        grp.add(base, spireMain, spireL, spireR);
      } else if (lm.kind === 'relay_spire') {
        const pylon = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.8, 22, 2.8)), darkStoneMat);
        pylon.position.y = 10.6;
        const r1 = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(3.2, 0.24, 8, 28)), accentMat);
        r1.rotation.x = Math.PI / 2;
        r1.position.y = 14;
        const r2 = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(2.4, 0.2, 8, 28)), accentMat);
        r2.position.y = 22.5;
        grp.add(pylon, r1, r2);
        animatedRings.push(r2);
      } else if (lm.kind === 'citadel_crown') {
        const baseL = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.6, 20, 2.8)), darkStoneMat);
        baseL.position.set(-4.2, 9.5, 0);
        const baseR = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.6, 20, 2.8)), darkStoneMat);
        baseR.position.set(4.2, 9.5, 0);
        const crown = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(4.2, 16, 6)), accentMat);
        crown.position.set(0, 28, 0);
        const ring = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(6.2, 0.28, 10, 32)), accentMat);
        ring.position.set(0, 23, 0);
        grp.add(baseL, baseR, crown, ring);
        animatedRings.push(ring);
      } else {
        // Coastal Sea Lighthouse seated on sea rock
        const rock = new THREE.Mesh(trackGeo(new THREE.DodecahedronGeometry(4.6, 0)), darkStoneMat);
        rock.scale.set(1.2, 0.55, 1.2);
        const tower = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(1.5, 2.4, 16, 10)), stonePlazaMat);
        tower.position.y = 8;
        const lantern = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(1.6, 10, 8)), accentMat);
        lantern.position.y = 17;
        grp.add(rock, tower, lantern);
      }

      grp.position.set(lm.x, ly, lm.z);
      grp.rotation.y = lm.rotY;
      grp.scale.setScalar(lm.scale);
      scene.add(grp);
    }

    // Fast-Travel Waystone Shrines
    const waystoneVisuals = new Map<string, { crystal: THREE.Mesh; ring: THREE.Mesh; mat: THREE.MeshStandardMaterial }>();
    for (const ws of blueprint.waystones) {
      const wy = terrain.heightAt(ws.x, ws.z);
      const wGrp = new THREE.Group();
      const base = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(1.5, 1.9, 0.55, 8)), stonePlazaMat);
      base.position.y = 0.15;
      base.receiveShadow = true;
      const body = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.45, 0.68, 2.8, 6)), darkStoneMat);
      body.position.y = 1.6;
      body.castShadow = true;
      const unlocked = discoveredWaystonesRef.current.includes(ws.id);
      const wMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: unlocked ? ws.color : '#94a3b8',
          emissive: unlocked ? ws.color : '#334155',
          emissiveIntensity: unlocked ? 0.95 : 0.25,
          roughness: 0.2,
          metalness: 0.6,
        })
      );
      const crystal = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.6, 0)), wMat);
      crystal.position.y = 3.8;
      const ring = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.95, 0.06, 6, 20)), wMat);
      ring.position.y = 3.8;
      wGrp.add(base, body, crystal, ring);
      wGrp.position.set(ws.x, wy, ws.z);
      scene.add(wGrp);
      waystoneVisuals.set(ws.id, { crystal, ring, mat: wMat });
    }

    // Explorer Scout NPCs
    const npcMarkers: THREE.Mesh[] = [];
    for (const npc of blueprint.npcs) {
      const ny = terrain.heightAt(npc.x, npc.z);
      const nGrp = new THREE.Group();
      const coatMat = trackMat(new THREE.MeshStandardMaterial({ color: npc.coatColor, roughness: 0.58 }));
      const scarfMat = trackMat(
        new THREE.MeshStandardMaterial({ color: npc.scarfColor, emissive: npc.scarfColor, emissiveIntensity: 0.35 })
      );
      const headMat = trackMat(new THREE.MeshStandardMaterial({ color: '#fde68a', roughness: 0.65 }));

      const legs = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.44, 0.72, 0.28)), darkStoneMat);
      legs.position.y = 0.36;
      const cloak = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.28, 0.42, 0.78, 8)), coatMat);
      cloak.position.y = 1.05;
      cloak.castShadow = true;
      const hood = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.25, 10, 10)), headMat);
      hood.position.y = 1.62;
      const scarf = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.56, 0.16, 0.36)), scarfMat);
      scarf.position.y = 1.42;
      const pack = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.42, 0.48, 0.22)), stonePlazaMat);
      pack.position.set(0, 1.08, -0.25);

      const badge = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.18, 0)), scarfMat);
      badge.position.y = 2.35;
      npcMarkers.push(badge);

      nGrp.add(legs, cloak, hood, scarf, pack, badge);
      nGrp.position.set(npc.x, ny, npc.z);
      nGrp.rotation.y = npc.rotY;
      scene.add(nGrp);
    }

    // Floating Sky Sanctuary Islands
    const islandLookup = new Map<string, (typeof blueprint.skyIslands)[0]>();
    for (const isl of blueprint.skyIslands) {
      islandLookup.set(isl.id, isl);
      const iGrp = new THREE.Group();
      const topMat = trackMat(
        new THREE.MeshStandardMaterial({ color: isl.topColor, roughness: 0.85, metalness: 0.08 })
      );
      const rockMat = trackMat(
        new THREE.MeshStandardMaterial({ color: isl.rockColor, roughness: 0.88, metalness: 0.1 })
      );
      const trimMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: isl.accentColor,
          emissive: isl.accentColor,
          emissiveIntensity: 0.38,
          roughness: 0.35,
          metalness: 0.45,
        })
      );

      const cap = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(isl.radius, isl.radius * 0.94, 0.68, 16)),
        topMat
      );
      cap.position.y = -0.34;
      cap.receiveShadow = true;
      cap.castShadow = true;

      const keel = new THREE.Mesh(
        trackGeo(new THREE.ConeGeometry(isl.radius * 0.88, isl.thickness, 9)),
        rockMat
      );
      keel.rotation.x = Math.PI;
      keel.position.y = -0.68 - isl.thickness * 0.48;
      keel.castShadow = true;

      const beaconRing = new THREE.Mesh(
        trackGeo(new THREE.TorusGeometry(isl.radius * 0.65, 0.12, 8, 28)),
        trimMat
      );
      beaconRing.rotation.x = Math.PI / 2;
      beaconRing.position.y = -0.88;

      iGrp.add(cap, keel, beaconRing);
      iGrp.position.set(isl.x, isl.y, isl.z);
      scene.add(iGrp);
    }

    // Natural Multi-Tier Trees, Boulders, Crystals & Ruin Pillars
    const treeItems = blueprint.scenery.filter((s) => s.kind === 'tree');
    const boulderItems = blueprint.scenery.filter((s) => s.kind === 'boulder' || s.kind === 'basalt');
    const crystalItems = blueprint.scenery.filter((s) => s.kind === 'crystal');
    const pillarItems = blueprint.scenery.filter((s) => s.kind === 'pillar');

    if (treeItems.length > 0) {
      const trunkGeo = trackGeo(new THREE.CylinderGeometry(0.2, 0.38, 2.5, 8));
      const trunkMat = trackMat(new THREE.MeshStandardMaterial({ color: '#6b3a19', roughness: 0.92 }));
      const lowerCanopyGeo = trackGeo(new THREE.ConeGeometry(1.55, 2.7, 8));
      const upperCanopyGeo = trackGeo(new THREE.ConeGeometry(1.12, 2.3, 8));
      const canopyMat = trackMat(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.84 }));

      const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeItems.length);
      const lowerCanopies = new THREE.InstancedMesh(lowerCanopyGeo, canopyMat, treeItems.length);
      const upperCanopies = new THREE.InstancedMesh(upperCanopyGeo, canopyMat, treeItems.length);
      trunks.castShadow = true;
      lowerCanopies.castShadow = true;
      upperCanopies.castShadow = true;
      lowerCanopies.receiveShadow = true;

      treeItems.forEach((item, i) => {
        _dummyObj.position.set(item.x, item.y + 0.8 * item.scale - 0.35, item.z);
        _dummyObj.rotation.set(0, item.rotY, 0);
        _dummyObj.scale.setScalar(item.scale);
        _dummyObj.updateMatrix();
        trunks.setMatrixAt(i, _dummyObj.matrix);

        _dummyObj.position.set(item.x, item.y + 2.3 * item.scale, item.z);
        _dummyObj.updateMatrix();
        lowerCanopies.setMatrixAt(i, _dummyObj.matrix);

        _dummyObj.position.set(item.x, item.y + 3.6 * item.scale, item.z);
        _dummyObj.rotation.set(0, item.rotY + 0.4, 0);
        _dummyObj.updateMatrix();
        upperCanopies.setMatrixAt(i, _dummyObj.matrix);

        _tmpColor.set(item.color).offsetHSL(((i % 5) - 2) * 0.015, 0, ((i % 3) - 1) * 0.03);
        lowerCanopies.setColorAt(i, _tmpColor);
        _tmpColor.offsetHSL(0, 0, 0.05);
        upperCanopies.setColorAt(i, _tmpColor);
      });
      trunks.instanceMatrix.needsUpdate = true;
      lowerCanopies.instanceMatrix.needsUpdate = true;
      upperCanopies.instanceMatrix.needsUpdate = true;
      if (lowerCanopies.instanceColor) lowerCanopies.instanceColor.needsUpdate = true;
      if (upperCanopies.instanceColor) upperCanopies.instanceColor.needsUpdate = true;
      trunks.computeBoundingSphere();
      lowerCanopies.computeBoundingSphere();
      upperCanopies.computeBoundingSphere();
      scene.add(trunks, lowerCanopies, upperCanopies);
    }

    if (boulderItems.length > 0) {
      const rockGeo = trackGeo(new THREE.DodecahedronGeometry(0.95, 0));
      const rockMat = trackMat(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.9, metalness: 0.08 }));
      const boulders = new THREE.InstancedMesh(rockGeo, rockMat, boulderItems.length);
      boulders.castShadow = true;
      boulders.receiveShadow = true;
      boulderItems.forEach((item, i) => {
        const stretchY = item.kind === 'basalt' ? 1.55 : 0.8;
        _dummyObj.position.set(item.x, item.y + 0.32 * item.scale * stretchY, item.z);
        _dummyObj.rotation.set(((i % 3) - 1) * 0.25, item.rotY, ((i % 2) - 0.5) * 0.22);
        _dummyObj.scale.set(item.scale * 1.08, item.scale * stretchY, item.scale * 0.95);
        _dummyObj.updateMatrix();
        boulders.setMatrixAt(i, _dummyObj.matrix);
        _tmpColor.set(item.color).offsetHSL(0, 0, ((i % 3) - 1) * 0.04);
        boulders.setColorAt(i, _tmpColor);
      });
      boulders.instanceMatrix.needsUpdate = true;
      if (boulders.instanceColor) boulders.instanceColor.needsUpdate = true;
      boulders.computeBoundingSphere();
      scene.add(boulders);
    }

    if (crystalItems.length > 0) {
      const shardGeo = trackGeo(new THREE.OctahedronGeometry(0.68, 0));
      const shardCrystMat = trackMat(
        new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.2, metalness: 0.55 })
      );
      const crystals = new THREE.InstancedMesh(shardGeo, shardCrystMat, crystalItems.length * 2);
      crystals.castShadow = true;
      crystalItems.forEach((item, i) => {
        _dummyObj.position.set(item.x, item.y + 0.98 * item.scale, item.z);
        _dummyObj.rotation.set(0.16, item.rotY, -0.14);
        _dummyObj.scale.set(item.scale * 0.85, item.scale * 2.25, item.scale * 0.85);
        _dummyObj.updateMatrix();
        crystals.setMatrixAt(i * 2, _dummyObj.matrix);
        _tmpColor.set(item.color);
        crystals.setColorAt(i * 2, _tmpColor);

        _dummyObj.position.set(
          item.x + Math.cos(item.rotY) * 0.5 * item.scale,
          item.y + 0.54 * item.scale,
          item.z + Math.sin(item.rotY) * 0.5 * item.scale
        );
        _dummyObj.rotation.set(-0.34, item.rotY + 1.1, 0.28);
        _dummyObj.scale.set(item.scale * 0.55, item.scale * 1.48, item.scale * 0.55);
        _dummyObj.updateMatrix();
        crystals.setMatrixAt(i * 2 + 1, _dummyObj.matrix);
        _tmpColor.offsetHSL(0.03, 0, 0.08);
        crystals.setColorAt(i * 2 + 1, _tmpColor);
      });
      crystals.instanceMatrix.needsUpdate = true;
      if (crystals.instanceColor) crystals.instanceColor.needsUpdate = true;
      crystals.computeBoundingSphere();
      scene.add(crystals);
    }

    if (pillarItems.length > 0) {
      const colGeo = trackGeo(new THREE.BoxGeometry(0.95, 3.6, 0.95));
      const colMat = trackMat(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.65, metalness: 0.25 }));
      const pillars = new THREE.InstancedMesh(colGeo, colMat, pillarItems.length);
      pillars.castShadow = true;
      pillars.receiveShadow = true;
      pillarItems.forEach((item, i) => {
        _dummyObj.position.set(item.x, item.y + 1.25 * item.scale, item.z);
        _dummyObj.rotation.set(((i % 3) - 1) * 0.05, item.rotY, 0);
        _dummyObj.scale.set(item.scale * 0.9, item.scale * 1.12, item.scale * 0.9);
        _dummyObj.updateMatrix();
        pillars.setMatrixAt(i, _dummyObj.matrix);
        _tmpColor.set(item.color);
        pillars.setColorAt(i, _tmpColor);
      });
      pillars.instanceMatrix.needsUpdate = true;
      if (pillars.instanceColor) pillars.instanceColor.needsUpdate = true;
      pillars.computeBoundingSphere();
      scene.add(pillars);
    }

    // GPU-Swaying Meadow Grass & Wildflowers (1 single InstancedMesh draw call via onBeforeCompile wind shader!)
    const windTimeUniform = { value: 0 };
    if (blueprint.grassPatches.length > 0) {
      const bladeGeo = trackGeo(new THREE.ConeGeometry(0.24, 0.78, 4));
      bladeGeo.translate(0, 0.36, 0); // pivot at bottom-center
      const grassMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: '#ffffff',
          roughness: 0.85,
          metalness: 0.02,
        })
      );
      grassMat.onBeforeCompile = (shader) => {
        shader.uniforms.uWindTime = windTimeUniform;
        shader.vertexShader = `uniform float uWindTime;\n${shader.vertexShader}`.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          float tipWeight = clamp(position.y / 0.78, 0.0, 1.0);
          #ifdef USE_INSTANCING
            vec3 instWorldPos = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
            float gust = sin(uWindTime * 2.5 + instWorldPos.x * 0.14 + instWorldPos.z * 0.11);
            transformed.x += gust * 0.18 * tipWeight * tipWeight;
            transformed.z += cos(uWindTime * 1.9 + instWorldPos.z * 0.16) * 0.1 * tipWeight;
          #endif`
        );
      };
      const grassMesh = new THREE.InstancedMesh(bladeGeo, grassMat, blueprint.grassPatches.length);
      blueprint.grassPatches.forEach((gp, i) => {
        _dummyObj.position.set(gp.x, gp.y - 0.04, gp.z);
        _dummyObj.rotation.set(0, gp.rotY, 0);
        _dummyObj.scale.set(gp.scale * 1.15, gp.scale, gp.scale * 1.15);
        _dummyObj.updateMatrix();
        grassMesh.setMatrixAt(i, _dummyObj.matrix);
        _tmpColor.set(gp.color);
        grassMesh.setColorAt(i, _tmpColor);
      });
      grassMesh.instanceMatrix.needsUpdate = true;
      if (grassMesh.instanceColor) grassMesh.instanceColor.needsUpdate = true;
      grassMesh.computeBoundingSphere();
      scene.add(grassMesh);
    }

    // Soaring Sky Birds circling high above valleys & coastlines
    const birdMat = trackMat(new THREE.MeshBasicMaterial({ color: '#f8fafc' }));
    const wingGeo = trackGeo(new THREE.BoxGeometry(0.45, 0.04, 0.16));
    const birds = Array.from({ length: 14 }, (_, i) => {
      const grp = new THREE.Group();
      const lWing = new THREE.Mesh(wingGeo, birdMat);
      lWing.position.x = -0.22;
      const rWing = new THREE.Mesh(wingGeo, birdMat);
      rWing.position.x = 0.22;
      grp.add(lWing, rWing);
      scene.add(grp);
      return {
        grp,
        lWing,
        rWing,
        centerX: Math.cos(i * 0.9) * (35 + (i % 4) * 32),
        centerZ: Math.sin(i * 0.9) * (35 + (i % 4) * 32),
        radius: 16 + (i % 3) * 12,
        altitude: 24 + (i % 5) * 6,
        speed: 0.22 + (i % 3) * 0.08,
        phase: i * 1.4,
      };
    });

    // 4. Biome & Secret Vault Portals
    const portalBeacons: { core: THREE.Mesh; ring: THREE.Mesh; base: OpenWorldPortalDef; baseY: number }[] = [];
    for (const p of blueprint.portals) {
      const py = p.islandId
        ? islandLookup.get(p.islandId)?.y || terrain.heightAt(p.x, p.z)
        : terrain.heightAt(p.x, p.z);
      const grp = new THREE.Group();
      const pad = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(2.6, 3.0, 0.44, 16)), stonePlazaMat);
      pad.position.y = -0.05;
      pad.receiveShadow = true;
      const pilL = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.56, 3.8, 0.64)), stonePlazaMat);
      pilL.position.set(-1.65, 1.8, 0);
      pilL.castShadow = true;
      const pilR = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.56, 3.8, 0.64)), stonePlazaMat);
      pilR.position.set(1.65, 1.8, 0);
      pilR.castShadow = true;
      const pMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: p.color,
          emissive: p.color,
          emissiveIntensity: 0.72,
          roughness: 0.24,
          metalness: 0.58,
        })
      );
      const lintel = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.95, 0.46, 0.76)), pMat);
      lintel.position.set(0, 3.75, 0);
      const core = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.56, 0)), pMat);
      core.position.set(0, 2.0, 0);
      const ring = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(1.16, 0.06, 8, 28)), pMat);
      ring.position.set(0, 2.0, 0);

      grp.add(pad, pilL, pilR, lintel, core, ring);
      grp.position.set(p.x, py, p.z);
      grp.lookAt(0, py, 0);
      scene.add(grp);
      portalBeacons.push({ core, ring, base: p, baseY: py });
    }

    // 5. Natural Ground Wind Wells & Swirling Wind Motes
    const windMotes: {
      mesh: THREE.InstancedMesh;
      motes: { updIndex: number; basePhase: number; radialFrac: number }[];
    } = (() => {
      const moteGeo = trackGeo(new THREE.OctahedronGeometry(0.15, 0));
      const moteMat = trackMat(
        new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.8 })
      );
      const perVent = 14;
      const totalMotes = blueprint.updrafts.length * perVent;
      const im = new THREE.InstancedMesh(moteGeo, moteMat, totalMotes);
      const motes: { updIndex: number; basePhase: number; radialFrac: number }[] = [];
      let idx = 0;
      for (let uIdx = 0; uIdx < blueprint.updrafts.length; uIdx++) {
        const u = blueprint.updrafts[uIdx];
        for (let k = 0; k < perVent; k++) {
          motes.push({
            updIndex: uIdx,
            basePhase: k / perVent,
            radialFrac: 0.25 + ((k * 37) % 10) * 0.065,
          });
          _tmpColor.set(u.color);
          im.setColorAt(idx, _tmpColor);
          idx++;
        }
      }
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      im.frustumCulled = false;
      scene.add(im);
      return { mesh: im, motes };
    })();

    const windWellMedallions: THREE.Mesh[] = [];
    for (const u of blueprint.updrafts) {
      const uy = terrain.heightAt(u.x, u.z);
      const rim = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(u.radius * 0.86, 0.3, 7, 18)), stonePlazaMat);
      rim.rotation.x = Math.PI / 2;
      rim.position.set(u.x, uy + 0.02, u.z);
      rim.receiveShadow = true;
      scene.add(rim);

      const coreMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: u.color,
          emissive: u.color,
          emissiveIntensity: 0.7,
          roughness: 0.25,
          transparent: true,
          opacity: 0.78,
        })
      );
      const disc = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(u.radius * 0.65, u.radius * 0.7, 0.14, 16)),
        coreMat
      );
      disc.position.set(u.x, uy + 0.02, u.z);
      scene.add(disc);
      windWellMedallions.push(disc);
    }

    const bounceMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: '#34d399',
        emissive: '#10b981',
        emissiveIntensity: 0.6,
        roughness: 0.25,
        metalness: 0.45,
      })
    );
    for (const bp of blueprint.bouncePads) {
      const by = terrain.heightAt(bp.x, bp.z);
      const pad = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(bp.radius, bp.radius * 1.15, 0.36, 16)),
        bounceMat
      );
      pad.position.set(bp.x, by + 0.1, bp.z);
      pad.receiveShadow = true;
      scene.add(pad);
    }

    // 6. Rigid-Body Interactive Physics Spheres & Crates
    const propGeoOrb = trackGeo(new THREE.IcosahedronGeometry(1, 2));
    const propGeoCrate = trackGeo(new THREE.BoxGeometry(1.5, 1.5, 1.5));
    const props: RuntimeProp[] = blueprint.physicsProps.map((p) => {
      const mat = trackMat(
        new THREE.MeshStandardMaterial({
          color: p.color,
          emissive: p.color,
          emissiveIntensity: 0.24,
          roughness: p.kind === 'orb' ? 0.24 : 0.6,
          metalness: p.kind === 'orb' ? 0.65 : 0.2,
        })
      );
      const mesh =
        p.kind === 'orb'
          ? new THREE.Mesh(propGeoOrb, mat)
          : new THREE.Mesh(propGeoCrate, mat);
      if (p.kind === 'orb') mesh.scale.setScalar(p.radius);
      else mesh.scale.setScalar(p.radius / 0.85);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      const py = terrain.heightAt(p.x, p.z) + p.radius;
      mesh.position.set(p.x, py, p.z);
      scene.add(mesh);
      return {
        id: p.id,
        kind: p.kind,
        x: p.x,
        y: py,
        z: p.z,
        vx: 0,
        vy: 0,
        vz: 0,
        radius: p.radius,
        mass: p.mass,
        mesh,
      };
    });

    // 7. Collectibles (Shards & Persistent Sky Keys)
    const shardMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: '#38bdf8',
        emissive: '#0ea5e9',
        emissiveIntensity: 0.85,
        roughness: 0.15,
        metalness: 0.65,
      })
    );
    const keyMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: '#fbbf24',
        emissive: '#d97706',
        emissiveIntensity: 0.78,
        roughness: 0.2,
        metalness: 0.85,
      })
    );

    const collectibles: RuntimeCollectible[] = blueprint.collectibles.map((c, idx) => {
      const grp = new THREE.Group();
      if (c.kind === 'shard') {
        const gem = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.34, 0)), shardMat);
        const halo = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.44, 0.038, 6, 18)), shardMat);
        grp.add(gem, halo);
      } else {
        const bow = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.32, 0.085, 8, 16)), keyMat);
        bow.position.y = 0.28;
        const shaft = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.065, 0.065, 0.64, 8)), keyMat);
        shaft.position.y = -0.15;
        grp.add(bow, shaft);
      }
      const baseSurfaceY = c.islandId
        ? islandLookup.get(c.islandId)?.y || terrain.heightAt(c.x, c.z)
        : terrain.heightAt(c.x, c.z);
      const cy = baseSurfaceY + c.yOffset;
      const alreadyOwned = c.kind === 'key' && collectedKeysRef.current.includes(c.id);
      grp.position.set(c.x, cy, c.z);
      grp.visible = !alreadyOwned;
      scene.add(grp);
      return {
        id: c.id,
        kind: c.kind,
        x: c.x,
        y: cy,
        z: c.z,
        collected: alreadyOwned,
        respawnTimer: 0,
        bobOffset: idx * 0.6,
        mesh: grp,
      };
    });

    // 8. Roaming Enemies
    const enemyMat = trackMat(
      new THREE.MeshStandardMaterial({ color: '#e11d48', roughness: 0.38, metalness: 0.45 })
    );
    const eyeMat = trackMat(
      new THREE.MeshStandardMaterial({ color: '#fde047', emissive: '#f59e0b', emissiveIntensity: 1.0 })
    );
    const bootMat = trackMat(
      new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.68, metalness: 0.22 })
    );

    const enemies: RuntimeEnemy[] = blueprint.enemies.map((e, idx) => {
      const grp = new THREE.Group();
      if (e.kind === 'drone') {
        const core = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.45, 12, 10)), enemyMat);
        core.position.y = 1.25;
        const wing = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.68, 0.06, 8, 22)), eyeMat);
        wing.rotation.x = Math.PI / 2;
        wing.position.y = 1.25;
        grp.add(core, wing);
      } else {
        const body = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.95, 0.68, 0.72)), enemyMat);
        body.position.y = 0.6;
        body.castShadow = true;
        const eye = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.55, 0.16, 0.76)), eyeMat);
        eye.position.y = 0.68;
        const lFoot = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.24, 0.3, 0.35)), bootMat);
        lFoot.position.set(-0.28, 0.15, 0);
        const rFoot = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.24, 0.3, 0.35)), bootMat);
        rFoot.position.set(0.28, 0.15, 0);
        grp.add(body, eye, lFoot, rFoot);
      }
      const ey = terrain.heightAt(e.x, e.z);
      grp.position.set(e.x, ey, e.z);
      scene.add(grp);
      return {
        id: e.id,
        kind: e.kind,
        baseX: e.x,
        baseZ: e.z,
        x: e.x,
        y: ey,
        z: e.z,
        patrolRadius: e.patrolRadius,
        phase: idx * 1.1,
        hp: e.kind === 'drone' ? 2 : 1,
        alive: true,
        respawnTimer: 0,
        hitFlash: 0,
        mesh: grp,
      };
    });

    // 9. Articulated Multi-Joint 3D Kai Character Rig + Aether Glider Wings + Verlet Scarf
    const outfit = OUTFITS.find((o) => o.id === save.selectedOutfit) || OUTFITS[0];
    const kaiArmorMat = trackMat(
      new THREE.MeshStandardMaterial({ color: outfit.primaryColor, roughness: 0.52, metalness: 0.28 })
    );
    const kaiScarfMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: outfit.scarfColor,
        emissive: outfit.scarfColor,
        emissiveIntensity: 0.38,
        roughness: 0.45,
      })
    );
    const kaiGlowMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: outfit.glowColor,
        emissive: outfit.glowColor,
        emissiveIntensity: 0.95,
        roughness: 0.2,
        metalness: 0.65,
      })
    );
    const gliderWingMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: outfit.glowColor,
        emissive: outfit.glowColor,
        emissiveIntensity: 0.72,
        roughness: 0.25,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
      })
    );
    const skinMat = trackMat(
      new THREE.MeshStandardMaterial({ color: '#fde68a', roughness: 0.65, metalness: 0.05 })
    );

    const kaiRoot = new THREE.Group();
    const pelvisGroup = new THREE.Group();
    pelvisGroup.position.y = 0.72;
    kaiRoot.add(pelvisGroup);

    const torsoGroup = new THREE.Group();
    pelvisGroup.add(torsoGroup);

    const torsoMesh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.52, 0.56, 0.34)), kaiArmorMat);
    torsoMesh.position.y = 0.28;
    torsoMesh.castShadow = true;
    const chestCollar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.58, 0.15, 0.38)), kaiScarfMat);
    chestCollar.position.y = 0.52;
    torsoGroup.add(torsoMesh, chestCollar);

    // Multi-Part Aether Glider Wings mounted on Kai's back
    const gliderPack = new THREE.Group();
    gliderPack.position.set(0, 0.44, -0.2);
    const wingBladeGeo = trackGeo(new THREE.BoxGeometry(1.38, 0.05, 0.54));
    const gliderLeftPivot = new THREE.Group();
    const gWingL = new THREE.Mesh(wingBladeGeo, gliderWingMat);
    gWingL.position.set(-0.72, 0.05, -0.08);
    gliderLeftPivot.add(gWingL);

    const gliderRightPivot = new THREE.Group();
    const gWingR = new THREE.Mesh(wingBladeGeo, gliderWingMat);
    gWingR.position.set(0.72, 0.05, -0.08);
    gliderRightPivot.add(gWingR);

    gliderPack.add(gliderLeftPivot, gliderRightPivot);
    gliderPack.visible = false;
    torsoGroup.add(gliderPack);

    const headGroup = new THREE.Group();
    headGroup.position.y = 0.66;
    const headMesh = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.24, 14, 12)), skinMat);
    headMesh.position.y = 0.18;
    headMesh.castShadow = true;
    const hairMesh = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.26, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.6)),
      bootMat
    );
    hairMesh.position.set(0, 0.2, -0.02);
    const visorMesh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.32, 0.08, 0.1)), kaiGlowMat);
    visorMesh.position.set(0, 0.19, 0.21);
    headGroup.add(headMesh, hairMesh, visorMesh);
    torsoGroup.add(headGroup);

    const armGeoUpper = trackGeo(new THREE.BoxGeometry(0.16, 0.3, 0.16));
    const armGeoLower = trackGeo(new THREE.BoxGeometry(0.14, 0.28, 0.14));

    const armLShoulder = new THREE.Group();
    armLShoulder.position.set(-0.36, 0.48, 0);
    const armLUpper = new THREE.Mesh(armGeoUpper, kaiArmorMat);
    armLUpper.position.y = -0.14;
    armLUpper.castShadow = true;
    const armLElbow = new THREE.Group();
    armLElbow.position.y = -0.28;
    const armLFore = new THREE.Mesh(armGeoLower, skinMat);
    armLFore.position.y = -0.13;
    armLElbow.add(armLFore);
    armLShoulder.add(armLUpper, armLElbow);
    torsoGroup.add(armLShoulder);

    const armRShoulder = new THREE.Group();
    armRShoulder.position.set(0.36, 0.48, 0);
    const armRUpper = new THREE.Mesh(armGeoUpper, kaiArmorMat);
    armRUpper.position.y = -0.14;
    armRUpper.castShadow = true;
    const armRElbow = new THREE.Group();
    armRElbow.position.y = -0.28;
    const armRFore = new THREE.Mesh(armGeoLower, skinMat);
    armRFore.position.y = -0.13;
    const gauntletMesh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.21, 0.2, 0.22)), kaiGlowMat);
    gauntletMesh.position.y = -0.22;
    armRElbow.add(armRFore, gauntletMesh);
    armRShoulder.add(armRUpper, armRElbow);
    torsoGroup.add(armRShoulder);

    const thighGeo = trackGeo(new THREE.BoxGeometry(0.2, 0.34, 0.22));
    const shinGeo = trackGeo(new THREE.BoxGeometry(0.17, 0.32, 0.18));
    const footGeo = trackGeo(new THREE.BoxGeometry(0.22, 0.16, 0.32));

    const hipL = new THREE.Group();
    hipL.position.set(-0.15, 0, 0);
    const thighL = new THREE.Mesh(thighGeo, kaiArmorMat);
    thighL.position.y = -0.17;
    thighL.castShadow = true;
    const kneeL = new THREE.Group();
    kneeL.position.y = -0.34;
    const shinL = new THREE.Mesh(shinGeo, bootMat);
    shinL.position.y = -0.16;
    const bootL = new THREE.Mesh(footGeo, bootMat);
    bootL.position.set(0, -0.32, 0.05);
    bootL.castShadow = true;
    kneeL.add(shinL, bootL);
    hipL.add(thighL, kneeL);
    pelvisGroup.add(hipL);

    const hipR = new THREE.Group();
    hipR.position.set(0.15, 0, 0);
    const thighR = new THREE.Mesh(thighGeo, kaiArmorMat);
    thighR.position.y = -0.17;
    thighR.castShadow = true;
    const kneeR = new THREE.Group();
    kneeR.position.y = -0.34;
    const shinR = new THREE.Mesh(shinGeo, bootMat);
    shinR.position.y = -0.16;
    const bootR = new THREE.Mesh(footGeo, bootMat);
    bootR.position.set(0, -0.32, 0.05);
    bootR.castShadow = true;
    kneeR.add(shinR, bootR);
    hipR.add(thighR, kneeR);
    pelvisGroup.add(hipR);

    const spinRing = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(1.35, 0.075, 8, 28)),
      kaiGlowMat
    );
    spinRing.rotation.x = Math.PI / 2;
    spinRing.position.y = 0.25;
    spinRing.visible = false;
    pelvisGroup.add(spinRing);

    const collarAnchor = new THREE.Object3D();
    collarAnchor.position.set(0, 0.5, -0.2);
    torsoGroup.add(collarAnchor);

    scene.add(kaiRoot);

    // 4-Node Verlet World-Space Scarf Physics
    const spawnFloorY = terrain.heightAt(0, 6) + 0.28;
    const scarfNodes = Array.from({ length: 4 }, (_, i) => {
      const segMesh = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.24 - i * 0.03, 0.1, 0.26 - i * 0.03)),
        kaiScarfMat
      );
      segMesh.castShadow = true;
      scene.add(segMesh);
      return {
        x: 0,
        y: spawnFloorY + 1.25,
        z: 6 - 0.25 * (i + 1),
        px: 0,
        py: spawnFloorY + 1.25,
        pz: 6 - 0.25 * (i + 1),
        mesh: segMesh,
      };
    });

    // Pool of up to 3 Live Party Teammates
    const partyMateMeshes = Array.from({ length: 3 }, () => {
      const grp = new THREE.Group();
      const bodyMat = trackMat(new THREE.MeshStandardMaterial({ color: '#38bdf8', roughness: 0.4, metalness: 0.28 }));
      const scarfMat = trackMat(new THREE.MeshStandardMaterial({ color: '#f59e0b', emissive: '#f59e0b', emissiveIntensity: 0.4 }));
      const body = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.28, 0.62, 6, 10)), bodyMat);
      body.position.y = 0.72;
      body.castShadow = true;
      const head = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.23, 12, 10)), skinMat);
      head.position.y = 1.32;
      const cape = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.36, 0.12, 0.5)), scarfMat);
      cape.position.set(0, 1.0, -0.3);
      grp.add(body, head, cape);
      grp.visible = false;
      scene.add(grp);
      return { grp, bodyMat, scarfMat };
    });

    // Particle Pool
    const partGeo = trackGeo(new THREE.SphereGeometry(0.14, 6, 6));
    const partMats = {
      sky: trackMat(new THREE.MeshBasicMaterial({ color: '#38bdf8' })),
      amber: trackMat(new THREE.MeshBasicMaterial({ color: '#fbbf24' })),
      emerald: trackMat(new THREE.MeshBasicMaterial({ color: '#34d399' })),
      crimson: trackMat(new THREE.MeshBasicMaterial({ color: '#f43f5e' })),
    };
    const partPool = Array.from({ length: 64 }, () => {
      const m = new THREE.Mesh(partGeo, partMats.sky);
      m.visible = false;
      scene.add(m);
      return m;
    });
    const particles: Particle3D[] = [];

    const spawnBurst = (
      x: number,
      y: number,
      z: number,
      count: number,
      kind: Particle3D['kind'],
      speed = 6,
      life = 0.5
    ) => {
      for (let i = 0; i < count; i++) {
        if (particles.length >= 64) particles.shift();
        const a = Math.random() * Math.PI * 2;
        const elev = (Math.random() - 0.15) * speed;
        const horiz = (0.35 + Math.random() * 0.7) * speed;
        particles.push({
          x,
          y,
          z,
          vx: Math.cos(a) * horiz,
          vy: Math.max(1.2, elev + 2.5),
          vz: Math.sin(a) * horiz,
          life,
          maxLife: life,
          size: 0.65 + Math.random() * 0.65,
          kind,
        });
      }
    };

    // Derived Skill Stats
    const skillVal = (id: string) => save.skills[id] || 0;
    const runSpeedMax = 11.4 * (1 + skillVal('vel_speed') * 0.09);
    const sprintSpeedMax = 14.8 * (1 + skillVal('vel_speed') * 0.09);
    const dashCooldownMax = 0.85 - skillVal('vel_cooldown') * 0.14;
    const spinPower = 1 + skillVal('aeth_spin');
    const magnetRadius = 2.1 + skillVal('aeth_magnet') * 1.1;

    const player = {
      x: 0,
      y: plazaGroundY + 0.28,
      z: 6,
      vx: 0,
      vy: 0,
      vz: 0,
      yaw: Math.PI,
      bankRoll: 0,
      grounded: true,
      swimming: false,
      gliding: false,
      stamina: 100,
      runDuration: 0,
      coyoteTimer: 0,
      jumpBuffer: 0,
      doubleJumpAvailable: true,
      dashTimer: 0,
      dashCooldown: 0,
      spinTimer: 0,
      spinCooldown: 0,
      invulnTimer: 0,
      surge: 0,
      surgeTimer: 0,
      hp: maxHp,
      stridePhase: 0,
      landSquash: 0,
      landSquashVel: 0,
      bounceGraceTimer: 0,
    };

    const getSupportSurfaceY = (x: number, y: number, z: number): number => {
      let floorY = terrain.heightAt(x, z);
      // Central Sanctuary Summit Plinth
      if (Math.hypot(x, z) < 8.6 && y >= plazaGroundY - 0.25) {
        floorY = Math.max(floorY, plazaGroundY + 0.28);
      }
      // Stone Arch Bridges spanning Aether River
      for (const br of blueprint.bridges) {
        const dx = x - br.x;
        const dz = z - br.z;
        const c = Math.cos(-br.rotY);
        const s = Math.sin(-br.rotY);
        const localX = dx * c - dz * s;
        const localZ = dx * s + dz * c;
        if (
          Math.abs(localX) <= br.length * 0.5 &&
          Math.abs(localZ) <= br.width * 0.5 - 0.1 &&
          y >= br.deckY - 0.55
        ) {
          floorY = Math.max(floorY, br.deckY);
        }
      }
      // Solid Floating Sky Islands
      for (const isl of blueprint.skyIslands) {
        if (Math.hypot(x - isl.x, z - isl.z) < isl.radius - 0.15 && y >= isl.y - 0.5) {
          floorY = Math.max(floorY, isl.y);
        }
      }
      return floorY;
    };

    const antiCheat = new AntiCheatMonitor((trigger) => {
      sound.hurt();
      callbacksRef.current.onAntiCheatIncident?.({
        category: trigger.category,
        severity: trigger.severity,
        detail: trigger.detail,
        stageOrZone: '3D Open World',
        actionTaken: trigger.actionTaken,
      });
    });
    antiCheat.grantGraceWindow(1400, player.x, player.y, player.z);

    // Camera Orbit State
    let camYaw = 0;
    let camPitch = 0.36;
    let camDist = 11.5;
    let camTargetX = player.x;
    let camTargetY = player.y + 1.45;
    let camTargetZ = player.z;
    let dragging = false;
    let dragLastX = 0;
    let dragLastY = 0;

    const onPointerDown = (e: PointerEvent) => {
      dragging = true;
      dragLastX = e.clientX;
      dragLastY = e.clientY;
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!dragging) return;
      const dx = e.clientX - dragLastX;
      const dy = e.clientY - dragLastY;
      dragLastX = e.clientX;
      dragLastY = e.clientY;
      camYaw -= dx * 0.0065;
      camPitch = Math.max(0.14, Math.min(1.08, camPitch + dy * 0.005));
    };
    const onPointerUp = () => {
      dragging = false;
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      camDist = Math.max(6.5, Math.min(26, camDist + e.deltaY * 0.012));
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('wheel', onWheel, { passive: false });

    let elapsedSec = 0;
    let shardsEarned = 0;
    let hudTick = 0;
    let partySyncTick = 0;

    const stepSimulation = (dt: number) => {
      elapsedSec += dt;
      const inp = inputRef.current;

      // Sync Sky Preset if toggled
      if (appliedSkyPreset !== skyPresetRef.current) {
        appliedSkyPreset = skyPresetRef.current;
        applySkyPreset(appliedSkyPreset);
      }

      // Handle Fast-Travel Request from Continent Map
      if (fastTravelTargetRef.current) {
        const ws = fastTravelTargetRef.current;
        fastTravelTargetRef.current = null;
        const targetY = terrain.heightAt(ws.x + 2.4, ws.z + 2.4) + 0.35;
        player.x = ws.x + 2.4;
        player.z = ws.z + 2.4;
        player.y = targetY;
        player.vx = 0;
        player.vy = 0;
        player.vz = 0;
        player.gliding = false;
        player.grounded = true;
        player.stamina = 100;
        antiCheat.grantGraceWindow(1600, player.x, player.y, player.z);
        for (const sn of scarfNodes) {
          sn.x = player.x;
          sn.y = player.y + 1.2;
          sn.z = player.z;
          sn.px = sn.x;
          sn.py = sn.y;
          sn.pz = sn.z;
        }
        sound.rareCollectible();
        spawnBurst(player.x, player.y + 1.0, player.z, 18, 'sky', 7, 0.6);
        return;
      }

      // Camera yaw controls
      if (inp.yawLeft) camYaw += 2.1 * dt;
      if (inp.yawRight) camYaw -= 2.1 * dt;

      // Pause player movement slightly if Map or NPC dialogue is open
      if (mapOpenRef.current) return;

      // Context Interaction [E] (Dialogue -> Portal)
      if (inp.interactJustPressed) {
        inp.interactJustPressed = false;
        if (activeDialogueRef.current) {
          const cur = activeDialogueRef.current;
          if (cur.lineIndex + 1 < cur.npc.lines.length) {
            setActiveDialogue({ npc: cur.npc, lineIndex: cur.lineIndex + 1 });
          } else {
            setActiveDialogue(null);
          }
        } else if (hudRef.current.nearPortal) {
          const np = hudRef.current.nearPortal;
          const req = np.requiredKeys || 0;
          if (req > 0 && collectedKeysRef.current.length < req) {
            sound.hurt();
          } else {
            sound.rareCollectible();
            callbacksRef.current.onEnterBiomeStage(np.stageId);
            return;
          }
        } else if (hudRef.current.nearNpc) {
          const npc = hudRef.current.nearNpc;
          sound.uiClick();
          setActiveDialogue({ npc, lineIndex: 0 });
          if (!talkedNpcsRef.current.has(npc.id)) {
            talkedNpcsRef.current.add(npc.id);
            shardsEarned += npc.bountyShards;
            callbacksRef.current.onCollectReward(npc.bountyShards, undefined, 25);
            spawnBurst(npc.x, terrain.heightAt(npc.x, npc.z) + 1.6, npc.z, 12, 'amber', 5, 0.5);
          }
        }
      }

      if (inp.jumpJustPressed) {
        player.jumpBuffer = 0.14;
        inp.jumpJustPressed = false;
      } else {
        player.jumpBuffer = Math.max(0, player.jumpBuffer - dt);
      }

      player.dashCooldown = Math.max(0, player.dashCooldown - dt);
      player.spinCooldown = Math.max(0, player.spinCooldown - dt);
      player.invulnTimer = Math.max(0, player.invulnTimer - dt);
      player.bounceGraceTimer = Math.max(0, player.bounceGraceTimer - dt);
      if (player.surgeTimer > 0) player.surgeTimer = Math.max(0, player.surgeTimer - dt);

      // Aether Surge Activation
      if (inp.surgeJustPressed) {
        inp.surgeJustPressed = false;
        if (player.surge >= 100 && player.surgeTimer <= 0) {
          player.surge = 0;
          player.surgeTimer = 5.5;
          player.doubleJumpAvailable = true;
          player.dashCooldown = 0;
          player.stamina = 100;
          sound.surge();
          spawnBurst(player.x, player.y + 0.8, player.z, 22, 'amber', 9, 0.65);
          for (const pr of props) {
            const dx = pr.x - player.x;
            const dz = pr.z - player.z;
            const d = Math.hypot(dx, dz);
            if (d < 8 && d > 0.05) {
              pr.vx += (dx / d) * 14;
              pr.vz += (dz / d) * 14;
              pr.vy += 6;
            }
          }
        }
      }

      // Velocity Dash
      if (inp.dashJustPressed) {
        inp.dashJustPressed = false;
        if (player.dashCooldown <= 0 && player.dashTimer <= 0) {
          player.dashTimer = 0.22;
          player.dashCooldown = player.surgeTimer > 0 ? dashCooldownMax * 0.45 : dashCooldownMax;
          const dashSpd = player.surgeTimer > 0 ? 23 : 19.5;
          player.vx = Math.sin(player.yaw) * dashSpd;
          player.vz = Math.cos(player.yaw) * dashSpd;
          player.vy = Math.max(0, player.vy * 0.25);
          sound.dash();
          spawnBurst(player.x, player.y + 0.7, player.z, 10, 'amber', 5, 0.35);
        }
      }

      // Energy Spin
      if (inp.spinJustPressed) {
        inp.spinJustPressed = false;
        if (player.spinCooldown <= 0) {
          player.spinTimer = 0.28;
          player.spinCooldown = 0.38;
          sound.spin();
          spawnBurst(player.x, player.y + 0.7, player.z, 8, 'sky', 4.5, 0.3);
          for (const pr of props) {
            const dx = pr.x - player.x;
            const dz = pr.z - player.z;
            const d = Math.hypot(dx, dz);
            if (d < 2.8 && d > 0.05) {
              pr.vx += (dx / d) * (11 / pr.mass);
              pr.vz += (dz / d) * (11 / pr.mass);
              pr.vy += 4.2 / pr.mass;
            }
          }
        }
      }
      if (player.spinTimer > 0) player.spinTimer = Math.max(0, player.spinTimer - dt);

      // Camera-relative horizontal input
      let moveRight = (inp.right ? 1 : 0) - (inp.left ? 1 : 0) + inp.joyX;
      let moveForward = (inp.forward ? 1 : 0) - (inp.backward ? 1 : 0) - inp.joyY;
      const mag = Math.hypot(moveRight, moveForward);
      if (mag > 1) {
        moveRight /= mag;
        moveForward /= mag;
      }

      const forwardX = -Math.sin(camYaw);
      const forwardZ = -Math.cos(camYaw);
      const rightX = Math.cos(camYaw);
      const rightZ = -Math.sin(camYaw);

      const wishX = forwardX * moveForward + rightX * moveRight;
      const wishZ = forwardZ * moveForward + rightZ * moveRight;
      const wishLen = Math.hypot(wishX, wishZ);

      if (wishLen > 0.2 && (player.grounded || player.gliding)) {
        player.runDuration = Math.min(2.0, player.runDuration + dt);
      } else {
        player.runDuration = Math.max(0, player.runDuration - dt * 2.5);
      }
      const sprintBlend = Math.max(0, Math.min(1, (player.runDuration - 0.55) / 0.45));
      const baseSpeed = THREE.MathUtils.lerp(runSpeedMax, sprintSpeedMax, sprintBlend);

      terrain.normalAt(player.x, player.z, _groundNormal);
      const slopeTraction = player.grounded
        ? Math.max(0.32, Math.min(1, (_groundNormal.y - 0.5) / 0.35))
        : player.gliding
        ? 0.92
        : 0.78;
      const targetSpeed =
        (player.swimming ? 7.6 : player.gliding ? 14.8 : baseSpeed) *
        (player.surgeTimer > 0 ? 1.3 : 1.0);

      if (player.dashTimer > 0) {
        player.dashTimer -= dt;
      } else {
        const accel = (player.grounded ? 52 : player.gliding ? 26 : 30) * slopeTraction;
        const friction = player.grounded ? 36 : player.swimming ? 18 : 7;
        if (wishLen > 0.05) {
          const desiredVx = wishX * targetSpeed;
          const desiredVz = wishZ * targetSpeed;
          player.vx += (desiredVx - player.vx) * Math.min(1, accel * dt * 0.25);
          player.vz += (desiredVz - player.vz) * Math.min(1, accel * dt * 0.25);

          const targetYaw = Math.atan2(wishX, wishZ);
          const yawDiff = shortestAngleDiff(player.yaw, targetYaw);
          player.yaw += yawDiff * Math.min(1, (player.gliding ? 7 : 14) * dt);
          player.bankRoll = THREE.MathUtils.damp(
            player.bankRoll,
            Math.max(-0.42, Math.min(0.42, -yawDiff * (player.gliding ? 0.55 : 0.35))),
            10,
            dt
          );
        } else {
          if (player.gliding) {
            // Glider carries steady forward glide momentum gently
            player.vx = THREE.MathUtils.lerp(player.vx, Math.sin(player.yaw) * 10.5, dt * 1.5);
            player.vz = THREE.MathUtils.lerp(player.vz, Math.cos(player.yaw) * 10.5, dt * 1.5);
          } else {
            player.vx -= player.vx * Math.min(1, friction * dt * 0.25);
            player.vz -= player.vz * Math.min(1, friction * dt * 0.25);
          }
          player.bankRoll = THREE.MathUtils.damp(player.bankRoll, 0, 10, dt);
        }

        // Steep cliff slope sliding
        const onSkyIsland = blueprint.skyIslands.some(
          (isl) => Math.hypot(player.x - isl.x, player.z - isl.z) < isl.radius && Math.abs(player.y - isl.y) < 0.6
        );
        const onPlaza = Math.hypot(player.x, player.z) < 8.6;
        if (player.grounded && !onSkyIsland && !onPlaza && !player.swimming && _groundNormal.y < 0.72) {
          const slideStrength = (0.72 - _groundNormal.y) * 28;
          player.vx += _groundNormal.x * slideStrength * dt;
          player.vz += _groundNormal.z * slideStrength * dt;
        }
      }

      // Check Wind Wells & Sky Glider Thermals
      let inUpdraft = false;
      for (const u of blueprint.updrafts) {
        if (Math.hypot(player.x - u.x, player.z - u.z) < u.radius) {
          const uGround = terrain.heightAt(u.x, u.z);
          if (player.y < uGround + u.maxLiftHeight) {
            inUpdraft = true;
            const liftMax = player.gliding ? 14.5 : 12.2;
            player.vy = Math.min(liftMax, player.vy + 40 * dt);
            player.doubleJumpAvailable = true;
            player.stamina = Math.min(100, player.stamina + 35 * dt);
          }
        }
      }

      if (player.grounded || player.swimming) {
        player.coyoteTimer = 0.14;
        player.doubleJumpAvailable = true;
        player.gliding = false;
        player.stamina = Math.min(100, player.stamina + 32 * dt);
      } else {
        player.coyoteTimer = Math.max(0, player.coyoteTimer - dt);
      }

      // Toggle Aether Glider via [G] or Automatic Hold [Space] while falling
      if (inp.glideJustToggled) {
        inp.glideJustToggled = false;
        if (!player.grounded && !player.swimming) {
          if (player.gliding) {
            player.gliding = false;
          } else if (player.stamina > 6) {
            player.gliding = true;
            sound.dash();
          }
        }
      }

      // Jump & Double Jump
      if (player.jumpBuffer > 0) {
        if (player.coyoteTimer > 0) {
          player.vy = 11.8;
          player.grounded = false;
          player.swimming = false;
          player.coyoteTimer = 0;
          player.jumpBuffer = 0;
          player.dashTimer = 0;
          player.landSquash = -0.22;
          sound.jump(false);
          spawnBurst(player.x, player.y + 0.1, player.z, 6, 'sky', 3.5, 0.3);
        } else if (player.doubleJumpAvailable && !player.gliding) {
          player.vy = 11.2;
          player.doubleJumpAvailable = false;
          player.jumpBuffer = 0;
          player.dashTimer = 0;
          player.landSquash = -0.18;
          sound.jump(true);
          spawnBurst(player.x, player.y + 0.2, player.z, 10, 'amber', 4.5, 0.35);
        }
      }

      // Hold Space midair to deploy Aether Glider wings automatically after jump apex!
      if (!player.grounded && !player.swimming) {
        if (inp.jumpHeld && player.vy < -0.6 && player.stamina > 4) {
          if (!player.gliding) {
            player.gliding = true;
            spawnBurst(player.x, player.y + 0.5, player.z, 6, 'sky', 3.5, 0.28);
          }
        }
        if (player.gliding) {
          if (!inUpdraft) {
            player.stamina = Math.max(0, player.stamina - (8.5 - skillVal('vel_airboost') * 1.4) * dt);
          }
          if (player.stamina <= 0.1) {
            player.gliding = false;
          }
        }
      }

      // Variable jump + Glider Lift/Gravity
      if (!inp.jumpHeld && player.vy > 4.5 && player.bounceGraceTimer <= 0 && !player.gliding) {
        player.vy *= 0.88;
      }
      if (player.dashTimer <= 0) {
        if (player.gliding) {
          player.vy -= 14 * dt;
          if (!inUpdraft) {
            player.vy = Math.max(player.vy, -1.85);
          }
        } else {
          player.vy -= 26.5 * dt;
          player.vy = Math.max(-28, player.vy);
        }
      }

      // Physics Sub-stepping
      const prevVy = player.vy;
      const moveDisp = Math.max(Math.hypot(player.vx * dt, player.vz * dt), Math.abs(player.vy * dt));
      const subSteps = Math.max(1, Math.min(6, Math.ceil(moveDisp / 0.25)));
      const subDt = dt / subSteps;
      let landedAnyStep = false;
      const playerRad = 0.44;

      for (let s = 0; s < subSteps; s++) {
        const preY = player.y;
        player.x += player.vx * subDt;
        player.z += player.vz * subDt;
        player.y += player.vy * subDt;

        // Expansive coastal boundary out at r = 228m
        const radialDist = Math.hypot(player.x, player.z);
        if (radialDist > OPEN_WORLD_RADIUS) {
          const nx = player.x / radialDist;
          const nz = player.z / radialDist;
          player.x = nx * OPEN_WORLD_RADIUS;
          player.z = nz * OPEN_WORLD_RADIUS;
          const outward = player.vx * nx + player.vz * nz;
          if (outward > 0) {
            player.vx -= nx * outward;
            player.vz -= nz * outward;
          }
        }

        // Physical Colliders (trees, boulders, crystals, waystones, portals, landmarks)
        for (const col of blueprint.colliders) {
          if (player.y + 1.65 <= col.bottomY || player.y >= col.topY - 0.12) continue;
          const cdx = player.x - col.x;
          const cdz = player.z - col.z;
          const minR = col.radius + playerRad;
          const distSq = cdx * cdx + cdz * cdz;
          if (distSq < minR * minR && distSq > 0.00001) {
            const d = Math.sqrt(distSq);
            const nx = cdx / d;
            const nz = cdz / d;
            player.x = col.x + nx * minR;
            player.z = col.z + nz * minR;
            const intoWall = player.vx * nx + player.vz * nz;
            if (intoWall < 0) {
              player.vx -= nx * intoWall;
              player.vz -= nz * intoWall;
            }
          }
        }

        // Sky Island rock keel collisions
        for (const isl of blueprint.skyIslands) {
          const idx = player.x - isl.x;
          const idz = player.z - isl.z;
          const idist = Math.hypot(idx, idz);
          if (
            idist < isl.radius + playerRad &&
            player.y < isl.y - 0.48 &&
            player.y + 1.65 > isl.y - isl.thickness * 0.9
          ) {
            if (preY + 1.65 <= isl.y - isl.thickness * 0.85 && player.vy > 0) {
              player.y = isl.y - isl.thickness * 0.9 - 1.65;
              player.vy = 0;
            } else if (idist > 0.01) {
              const nx = idx / idist;
              const nz = idz / idist;
              player.x = isl.x + nx * (isl.radius + playerRad);
              player.z = isl.z + nz * (isl.radius + playerRad);
              const inward = player.vx * nx + player.vz * nz;
              if (inward < 0) {
                player.vx -= nx * inward;
                player.vz -= nz * inward;
              }
            }
          }
        }

        const nextFloorY = getSupportSurfaceY(player.x, preY, player.z);
        if (player.y <= nextFloorY + 0.03) {
          if (!player.grounded && prevVy < -5.5) {
            const impact = Math.min(1.0, Math.abs(prevVy) / 18);
            player.landSquash = Math.max(player.landSquash, impact * 0.42);
            if (impact > 0.35) {
              spawnBurst(player.x, nextFloorY + 0.1, player.z, 8, 'sky', 4.2, 0.32);
            }
          }
          player.y = nextFloorY;
          player.vy = 0;
          landedAnyStep = true;
          player.gliding = false;

          for (const bp of blueprint.bouncePads) {
            if (Math.hypot(player.x - bp.x, player.z - bp.z) < bp.radius) {
              player.vy = 18.5;
              landedAnyStep = false;
              player.doubleJumpAvailable = true;
              player.bounceGraceTimer = 1.25;
              player.landSquash = -0.25;
              sound.bounce();
              spawnBurst(bp.x, nextFloorY + 0.3, bp.z, 12, 'emerald', 6, 0.45);
              break;
            }
          }
        }
      }
      player.grounded = landedAnyStep;

      // Natural Water Swimming Buoyancy (for Aether River & Coastal Bays)
      const terrainDepthUnder = terrain.heightAt(player.x, player.z);
      if (terrainDepthUnder < OPEN_WORLD_WATER_LEVEL - 0.38 && player.y <= OPEN_WORLD_WATER_LEVEL - 0.15) {
        player.swimming = true;
        player.gliding = false;
        player.grounded = false;
        const swimY = OPEN_WORLD_WATER_LEVEL - 0.32;
        if (player.y < swimY) {
          player.y = THREE.MathUtils.lerp(player.y, swimY, Math.min(1, dt * 10));
          player.vy = Math.max(0, player.vy);
        }
        if (Math.hypot(player.vx, player.vz) > 1.5 && Math.random() < dt * 7) {
          spawnBurst(player.x, OPEN_WORLD_WATER_LEVEL + 0.06, player.z, 1, 'sky', 2.2, 0.28);
        }
      } else {
        player.swimming = false;
      }

      // Waystone Discovery Check
      for (const ws of blueprint.waystones) {
        if (discoveredWaystonesRef.current.includes(ws.id)) continue;
        if (Math.hypot(player.x - ws.x, player.z - ws.z) < 6.2) {
          const nextList = [...discoveredWaystonesRef.current, ws.id];
          discoveredWaystonesRef.current = nextList;
          setDiscoveredWaystones(nextList);
          const vis = waystoneVisuals.get(ws.id);
          if (vis) {
            vis.mat.color.set(ws.color);
            vis.mat.emissive.set(ws.color);
            vis.mat.emissiveIntensity = 0.95;
          }
          shardsEarned += 5;
          sound.rareCollectible();
          spawnBurst(ws.x, terrain.heightAt(ws.x, ws.z) + 2.2, ws.z, 18, 'sky', 6.5, 0.55);
          callbacksRef.current.onCollectReward(5, undefined, 20);
          showDiscovery(ws.name, `Fast Travel Waystone unlocked in ${ws.region} (+5 Shards)`);
        }
      }

      // Anti-Cheat physics envelope validation
      const nearSkyIsland = blueprint.skyIslands.some(
        (isl) => Math.hypot(player.x - isl.x, player.z - isl.z) < isl.radius + 4
      );
      const acCheck = antiCheat.sampleMovement({
        x: player.x,
        y: player.y,
        z: player.z,
        dt,
        grounded: player.grounded || player.swimming,
        maxHorizontalSpeed: sprintSpeedMax * 1.35,
        inUpdraftOrLowGrav: inUpdraft || nearSkyIsland || player.gliding,
        allowVerticalBurst:
          player.dashTimer > 0 || player.surgeTimer > 0 || player.bounceGraceTimer > 0,
      });
      if (acCheck.clampedPosition) {
        player.x = acCheck.clampedPosition.x;
        player.y = acCheck.clampedPosition.y;
        player.z = acCheck.clampedPosition.z;
        player.vx = 0;
        player.vy = 0;
        player.vz = 0;
      }

      // Landing squash recovery
      const springForce = -110 * player.landSquash - 16 * player.landSquashVel;
      player.landSquashVel += springForce * dt;
      player.landSquash += player.landSquashVel * dt;

      // Rigid-Body Physics Props
      for (let i = 0; i < props.length; i++) {
        const pr = props[i];
        pr.vy -= 24 * dt;
        pr.x += pr.vx * dt;
        pr.y += pr.vy * dt;
        pr.z += pr.vz * dt;

        const prDist = Math.hypot(pr.x, pr.z);
        if (prDist > OPEN_WORLD_RADIUS - 4) {
          const nx = pr.x / prDist;
          const nz = pr.z / prDist;
          pr.x = nx * (OPEN_WORLD_RADIUS - 4);
          pr.z = nz * (OPEN_WORLD_RADIUS - 4);
          pr.vx *= -0.5;
          pr.vz *= -0.5;
        }

        const gy = terrain.heightAt(pr.x, pr.z) + pr.radius;
        terrain.normalAt(pr.x, pr.z, _groundNormal);
        if (pr.y <= gy) {
          pr.y = gy;
          if (pr.vy < -2) {
            pr.vy = -pr.vy * (pr.kind === 'orb' ? 0.52 : 0.25);
          } else {
            pr.vy = 0;
          }
          const slopeRoll = pr.kind === 'orb' ? 19 : 8;
          pr.vx += _groundNormal.x * slopeRoll * dt;
          pr.vz += _groundNormal.z * slopeRoll * dt;
          const drag = pr.kind === 'orb' ? 1.4 : 4.8;
          pr.vx *= Math.max(0, 1 - drag * dt);
          pr.vz *= Math.max(0, 1 - drag * dt);
        }

        const dx = pr.x - player.x;
        const dy = pr.y - (player.y + 0.75);
        const dz = pr.z - player.z;
        const minD = pr.radius + 0.55;
        const distSq = dx * dx + dy * dy + dz * dz;
        if (distSq < minD * minD && distSq > 0.0001) {
          const dist = Math.sqrt(distSq);
          const nx = dx / dist;
          const ny = dy / dist;
          const nz = dz / dist;
          const overlap = minD - dist;
          pr.x += nx * overlap;
          pr.z += nz * overlap;
          const pushPower = player.dashTimer > 0 ? 11.5 : 4.8;
          pr.vx += (nx * pushPower + player.vx * 0.55) / pr.mass;
          pr.vz += (nz * pushPower + player.vz * 0.55) / pr.mass;
          pr.vy += Math.max(1.2, ny * 2.5);
        }

        for (let j = i + 1; j < props.length; j++) {
          const other = props[j];
          const px = other.x - pr.x;
          const py = other.y - pr.y;
          const pz = other.z - pr.z;
          const sumR = pr.radius + other.radius;
          const dSq = px * px + py * py + pz * pz;
          if (dSq < sumR * sumR && dSq > 0.0001) {
            const d = Math.sqrt(dSq);
            const nx = px / d;
            const ny = py / d;
            const nz = pz / d;
            const pen = (sumR - d) * 0.5;
            pr.x -= nx * pen;
            pr.y -= ny * pen;
            pr.z -= nz * pen;
            other.x += nx * pen;
            other.y += ny * pen;
            other.z += nz * pen;
            const rvx = other.vx - pr.vx;
            const rvy = other.vy - pr.vy;
            const rvz = other.vz - pr.vz;
            const velAlong = rvx * nx + rvy * ny + rvz * nz;
            if (velAlong < 0) {
              const jImp = -(1.4 * velAlong) / (1 / pr.mass + 1 / other.mass);
              pr.vx -= (jImp / pr.mass) * nx;
              pr.vy -= (jImp / pr.mass) * ny;
              pr.vz -= (jImp / pr.mass) * nz;
              other.vx += (jImp / other.mass) * nx;
              other.vy += (jImp / other.mass) * ny;
              other.vz += (jImp / other.mass) * nz;
            }
          }
        }

        pr.mesh.position.set(pr.x, pr.y, pr.z);
        const horizSpd = Math.hypot(pr.vx, pr.vz);
        if (horizSpd > 0.05) {
          _axisVec.set(pr.vz, 0, -pr.vx).normalize();
          const angle = (horizSpd * dt) / Math.max(0.2, pr.radius);
          _quatTmp.setFromAxisAngle(_axisVec, angle);
          pr.mesh.quaternion.premultiply(_quatTmp);
        }
      }

      // Collectibles
      for (const c of collectibles) {
        if (c.collected) {
          if (c.kind === 'shard') {
            c.respawnTimer -= dt;
            if (c.respawnTimer <= 0) c.collected = false;
          }
          continue;
        }
        const dx = player.x - c.x;
        const dy = player.y + 0.8 - c.y;
        const dz = player.z - c.z;
        const dist = Math.hypot(dx, dy, dz);
        if (c.kind === 'shard' && dist < magnetRadius && dist > 0.1) {
          const pull = 12 * dt;
          c.x += (dx / dist) * pull;
          c.y += (dy / dist) * pull;
          c.z += (dz / dist) * pull;
        }
        if (dist < 1.45) {
          c.collected = true;
          c.respawnTimer = 35;
          if (c.kind === 'shard') {
            shardsEarned += 1;
            player.surge = Math.min(100, player.surge + 10);
            sound.shard();
            spawnBurst(c.x, c.y, c.z, 7, 'sky', 4, 0.38);
            callbacksRef.current.onCollectReward(1, undefined, 6);
          } else {
            shardsEarned += 10;
            player.surge = Math.min(100, player.surge + 28);
            if (!collectedKeysRef.current.includes(c.id)) {
              collectedKeysRef.current = [...collectedKeysRef.current, c.id];
            }
            sound.rareCollectible();
            spawnBurst(c.x, c.y, c.z, 18, 'amber', 6.5, 0.55);
            callbacksRef.current.onCollectReward(10, c.id, 40);
            showDiscovery('Sky Key Acquired!', `Collected ${collectedKeysRef.current.length}/5 Keys for Secret Vaults`);
          }
        }
      }

      // Enemies
      for (const e of enemies) {
        if (!e.alive) {
          e.respawnTimer -= dt;
          if (e.respawnTimer <= 0) {
            e.alive = true;
            e.hp = e.kind === 'drone' ? 2 : 1;
          }
          continue;
        }
        e.hitFlash = Math.max(0, e.hitFlash - dt);
        const angle = elapsedSec * (e.kind === 'drone' ? 1.1 : 0.8) + e.phase;
        e.x = e.baseX + Math.cos(angle) * e.patrolRadius;
        e.z = e.baseZ + Math.sin(angle) * e.patrolRadius;
        e.y = terrain.heightAt(e.x, e.z) + (e.kind === 'drone' ? Math.sin(elapsedSec * 3.5) * 0.35 : 0);
        e.mesh.rotation.y = Math.atan2(-Math.sin(angle), Math.cos(angle));

        const distH = Math.hypot(player.x - e.x, player.z - e.z);
        const distV = player.y - e.y;
        const spinHit = player.spinTimer > 0 && distH < 2.3 && Math.abs(distV) < 2.2;
        const dashHit = (player.dashTimer > 0 || player.surgeTimer > 0) && distH < 1.35 && Math.abs(distV) < 1.8;
        const stompHit = distH < 1.15 && player.vy < -1.5 && distV > 0.35 && distV < 2.1;

        if ((spinHit || dashHit || stompHit) && e.hitFlash <= 0) {
          e.hp -= spinHit ? spinPower : dashHit ? 2 : 1;
          e.hitFlash = 0.25;
          sound.hitEnemy();
          if (stompHit) {
            player.vy = 10.5;
            player.doubleJumpAvailable = true;
          }
          if (e.hp <= 0) {
            e.alive = false;
            e.respawnTimer = 24;
            shardsEarned += 3;
            player.surge = Math.min(100, player.surge + 18);
            spawnBurst(e.x, e.y + 0.8, e.z, 14, 'amber', 6, 0.5);
            callbacksRef.current.onCollectReward(3, undefined, 16);
          }
        } else if (
          distH < 1.05 &&
          Math.abs(distV) < 1.4 &&
          player.invulnTimer <= 0 &&
          player.dashTimer <= 0 &&
          player.surgeTimer <= 0
        ) {
          player.hp = Math.max(1, player.hp - 1);
          player.invulnTimer = 1.25;
          const kDist = Math.max(0.1, distH);
          player.vx = ((player.x - e.x) / kDist) * 8;
          player.vz = ((player.z - e.z) / kDist) * 8;
          player.vy = 6.5;
          sound.hurt();
          spawnBurst(player.x, player.y + 0.8, player.z, 10, 'crimson', 5, 0.45);
        }
      }

      if (player.hp < maxHp && Math.random() < dt * 0.08) {
        player.hp = Math.min(maxHp, player.hp + 1);
      }

      for (let i = particles.length - 1; i >= 0; i--) {
        const pt = particles[i];
        pt.vy -= 12 * dt;
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        pt.z += pt.vz * dt;
        pt.life -= dt;
        if (pt.life <= 0) particles.splice(i, 1);
      }

      partySyncTick += dt;
      if (partySyncTick >= 0.16 && callbacksRef.current.onPublishPartyState) {
        partySyncTick = 0;
        callbacksRef.current.onPublishPartyState({
          x: Number(player.x.toFixed(2)),
          y: Number(player.y.toFixed(2)),
          z: Number(player.z.toFixed(2)),
          facing: Math.sin(player.yaw) >= 0 ? 1 : -1,
          dashing: player.dashTimer > 0,
          surgeActive: player.surgeTimer > 0,
          hp: player.hp,
          shards: shardsEarned,
          finished: false,
          finishTimeMs: 0,
        });
      }
    };

    const syncVisuals = (dt: number) => {
      const horizSpeed = Math.hypot(player.vx, player.vz);
      const speedNorm = Math.min(1.3, horizSpeed / runSpeedMax);

      kaiRoot.position.set(player.x, player.y, player.z);
      kaiRoot.rotation.y = player.yaw;
      kaiRoot.visible = player.invulnTimer <= 0 || Math.floor(player.invulnTimer * 18) % 2 === 0;

      // Toggle Glider Wings
      gliderPack.visible = player.gliding;
      if (player.gliding) {
        const flutter = Math.sin(elapsedSec * 9) * 0.05;
        gliderLeftPivot.rotation.z = -0.14 + flutter;
        gliderRightPivot.rotation.z = 0.14 - flutter;
      }

      const sy = Math.max(0.72, Math.min(1.28, 1 - player.landSquash * 0.55));
      const sxz = 1 / Math.sqrt(sy);
      pelvisGroup.scale.set(sxz, sy, sxz);

      if (player.gliding) {
        pelvisGroup.position.y = 0.72;
        torsoGroup.rotation.x = 0.42;
        torsoGroup.rotation.z = player.bankRoll;
        hipL.rotation.x = 0.25;
        hipR.rotation.x = 0.35;
        kneeL.rotation.x = 0.25;
        kneeR.rotation.x = 0.25;
        armLShoulder.rotation.x = -0.35;
        armRShoulder.rotation.x = -0.35;
        armLShoulder.rotation.z = 1.05;
        armRShoulder.rotation.z = -1.05;
      } else if (player.grounded && horizSpeed > 0.6) {
        player.stridePhase += (5.8 + horizSpeed * 1.15) * dt;
        const bob = Math.abs(Math.sin(player.stridePhase)) * 0.095 * speedNorm;
        pelvisGroup.position.y = 0.7 + bob;

        const legSwing = Math.sin(player.stridePhase) * 0.72 * speedNorm;
        const legSwingOpp = -legSwing;
        hipL.rotation.x = legSwing;
        hipR.rotation.x = legSwingOpp;
        kneeL.rotation.x = Math.max(0, -Math.cos(player.stridePhase) * 0.75 * speedNorm);
        kneeR.rotation.x = Math.max(0, Math.cos(player.stridePhase) * 0.75 * speedNorm);

        armLShoulder.rotation.x = legSwingOpp * 0.85;
        armRShoulder.rotation.x = legSwing * 0.85;
        armLShoulder.rotation.z = 0.08;
        armRShoulder.rotation.z = -0.08;
        armLElbow.rotation.x = -0.35 - Math.max(0, legSwingOpp) * 0.45;
        armRElbow.rotation.x = -0.35 - Math.max(0, legSwing) * 0.45;

        torsoGroup.rotation.x = 0.14 * speedNorm;
        torsoGroup.rotation.z = player.bankRoll;
        headGroup.rotation.x = -0.09 * speedNorm;
      } else if (!player.grounded) {
        pelvisGroup.position.y = 0.72;
        const airPose = Math.max(-0.5, Math.min(0.6, -player.vy * 0.04));
        hipL.rotation.x = -0.45 + airPose;
        hipR.rotation.x = 0.35 + airPose * 0.5;
        kneeL.rotation.x = 0.65;
        kneeR.rotation.x = 0.35;
        armLShoulder.rotation.x = -0.75;
        armRShoulder.rotation.x = -0.55;
        armLShoulder.rotation.z = 0.35;
        armRShoulder.rotation.z = -0.35;
        torsoGroup.rotation.x = 0.08 + airPose * 0.25;
        torsoGroup.rotation.z = player.bankRoll;
      } else {
        const breath = Math.sin(elapsedSec * 2.6) * 0.025;
        pelvisGroup.position.y = 0.72 + breath;
        hipL.rotation.x = THREE.MathUtils.damp(hipL.rotation.x, 0, 10, dt);
        hipR.rotation.x = THREE.MathUtils.damp(hipR.rotation.x, 0, 10, dt);
        kneeL.rotation.x = THREE.MathUtils.damp(kneeL.rotation.x, 0, 10, dt);
        kneeR.rotation.x = THREE.MathUtils.damp(kneeR.rotation.x, 0, 10, dt);
        armLShoulder.rotation.x = THREE.MathUtils.damp(armLShoulder.rotation.x, breath, 10, dt);
        armRShoulder.rotation.x = THREE.MathUtils.damp(armRShoulder.rotation.x, -breath, 10, dt);
        armLShoulder.rotation.z = THREE.MathUtils.damp(armLShoulder.rotation.z, 0.08, 10, dt);
        armRShoulder.rotation.z = THREE.MathUtils.damp(armRShoulder.rotation.z, -0.08, 10, dt);
        armLElbow.rotation.x = -0.18;
        armRElbow.rotation.x = -0.18;
        torsoGroup.rotation.x = THREE.MathUtils.damp(torsoGroup.rotation.x, 0, 10, dt);
        torsoGroup.rotation.z = THREE.MathUtils.damp(torsoGroup.rotation.z, 0, 10, dt);
        headGroup.rotation.x = 0;
      }

      if (player.spinTimer > 0) {
        torsoGroup.rotation.y += 28 * dt;
      } else {
        torsoGroup.rotation.y = THREE.MathUtils.damp(torsoGroup.rotation.y, 0, 14, dt);
      }

      spinRing.visible = player.spinTimer > 0 || player.surgeTimer > 0;
      if (spinRing.visible) spinRing.rotation.z = elapsedSec * 14;

      // Verlet Scarf Physics
      kaiRoot.updateMatrixWorld(true);
      collarAnchor.getWorldPosition(_vecA);
      const windX = Math.sin(elapsedSec * 2.2) * 0.45;
      const windZ = Math.cos(elapsedSec * 1.9) * 0.45;

      for (let i = 0; i < scarfNodes.length; i++) {
        const node = scarfNodes[i];
        const vx = (node.x - node.px) * 0.86;
        const vy = (node.y - node.py) * 0.86;
        const vz = (node.z - node.pz) * 0.86;
        node.px = node.x;
        node.py = node.y;
        node.pz = node.z;
        node.x += vx + windX * dt;
        node.y += vy - 4.2 * dt;
        node.z += vz + windZ * dt;

        const targetX = i === 0 ? _vecA.x : scarfNodes[i - 1].x;
        const targetY = i === 0 ? _vecA.y : scarfNodes[i - 1].y;
        const targetZ = i === 0 ? _vecA.z : scarfNodes[i - 1].z;

        const dx = node.x - targetX;
        const dy = node.y - targetY;
        const dz = node.z - targetZ;
        const dist = Math.max(0.001, Math.hypot(dx, dy, dz));
        const segLen = i === 0 ? 0.16 : 0.25;
        node.x = targetX + (dx / dist) * segLen;
        node.y = targetY + (dy / dist) * segLen;
        node.z = targetZ + (dz / dist) * segLen;

        const minY = terrain.heightAt(node.x, node.z) + 0.12;
        if (node.y < minY) node.y = minY;

        node.mesh.position.set(node.x, node.y, node.z);
        node.mesh.lookAt(targetX, targetY, targetZ);
      }

      // Sync Grass Wind Shader, Clouds, Landmark Halos, Birds & Biome Horizon Fog
      windTimeUniform.value = elapsedSec;
      nexusRing.rotation.z = elapsedSec * 0.35;
      cloudGroup.rotation.y = elapsedSec * 0.008;
      waterMesh.position.y = OPEN_WORLD_WATER_LEVEL + Math.sin(elapsedSec * 1.1) * 0.06;

      for (const r of animatedRings) {
        r.rotation.y = elapsedSec * 0.5;
        r.rotation.x = Math.sin(elapsedSec * 0.4) * 0.25;
      }

      waystoneVisuals.forEach((vis) => {
        vis.crystal.rotation.y = elapsedSec * 1.4;
        vis.ring.rotation.z = elapsedSec * 1.1;
      });

      for (const nm of npcMarkers) {
        nm.rotation.y = elapsedSec * 2.0;
        nm.position.y = 2.35 + Math.sin(elapsedSec * 3.0) * 0.08;
      }

      for (const b of birds) {
        const ang = elapsedSec * b.speed + b.phase;
        const bx = b.centerX + Math.cos(ang) * b.radius;
        const bz = b.centerZ + Math.sin(ang) * b.radius;
        const by = b.altitude + Math.sin(elapsedSec * 1.5 + b.phase) * 1.4;
        b.grp.position.set(bx, by, bz);
        b.grp.rotation.y = Math.atan2(-Math.sin(ang), Math.cos(ang));
        const flap = Math.sin(elapsedSec * 7.5 + b.phase) * 0.45;
        b.lWing.rotation.z = flap;
        b.rWing.rotation.z = -flap;
      }

      // Dynamic Horizon Fog Blending per Biome
      if (scene.fog instanceof THREE.FogExp2) {
        const skyCfg = SKY_PRESETS[skyPresetRef.current];
        _fogTargetColor.set(skyCfg.horizonHex);
        if (skyPresetRef.current === 'day') {
          _biomeFogColor.set(getBiomeAt(player.x, player.z).fogColor);
          _fogTargetColor.lerp(_biomeFogColor, 0.28);
        }
        scene.fog.color.lerp(_fogTargetColor, Math.min(1, dt * 1.8));
      }

      for (const pb of portalBeacons) {
        pb.core.rotation.y = elapsedSec * 1.9;
        pb.core.position.y = 2.0 + Math.sin(elapsedSec * 2.5) * 0.18;
        pb.ring.rotation.z = elapsedSec * 1.2;
      }

      for (let i = 0; i < windWellMedallions.length; i++) {
        windWellMedallions[i].rotation.y = elapsedSec * 1.6 + i;
      }

      for (let i = 0; i < windMotes.motes.length; i++) {
        const m = windMotes.motes[i];
        const u = blueprint.updrafts[m.updIndex];
        const uGround = terrain.heightAt(u.x, u.z);
        const isl = u.targetIslandId ? islandLookup.get(u.targetIslandId) : undefined;
        const t = (elapsedSec * 0.42 + m.basePhase) % 1;
        const pull = t * t * 0.55;
        const spiralAng = t * Math.PI * 5 + m.basePhase * 6.28;
        const rad = u.radius * m.radialFrac * (1 - t * 0.3);
        const mx = THREE.MathUtils.lerp(u.x, isl ? isl.x : u.x, pull) + Math.cos(spiralAng) * rad;
        const mz = THREE.MathUtils.lerp(u.z, isl ? isl.z : u.z, pull) + Math.sin(spiralAng) * rad;
        const my = uGround + 0.35 + t * (u.maxLiftHeight - 0.6);
        const sScale = Math.sin(t * Math.PI) * 1.15;
        _dummyObj.position.set(mx, my, mz);
        _dummyObj.rotation.set(elapsedSec * 2.5, spiralAng, 0);
        _dummyObj.scale.setScalar(Math.max(0.01, sScale));
        _dummyObj.updateMatrix();
        windMotes.mesh.setMatrixAt(i, _dummyObj.matrix);
      }
      windMotes.mesh.instanceMatrix.needsUpdate = true;

      for (const c of collectibles) {
        c.mesh.visible = !c.collected;
        if (!c.collected) {
          c.mesh.position.set(c.x, c.y + Math.sin(elapsedSec * 3.2 + c.bobOffset) * 0.2, c.z);
          c.mesh.rotation.y = elapsedSec * 2.2 + c.bobOffset;
        }
      }
      for (const e of enemies) {
        e.mesh.visible = e.alive;
        if (e.alive) e.mesh.position.set(e.x, e.y, e.z);
      }

      const remoteMates = partyMembersRef.current.filter((m) => !myUid || m.uid !== myUid);
      for (let i = 0; i < partyMateMeshes.length; i++) {
        const entry = partyMateMeshes[i];
        const mate = remoteMates[i];
        if (mate) {
          entry.grp.visible = true;
          const mateOutfit = OUTFITS.find((o) => o.id === mate.outfitId) || OUTFITS[0];
          entry.bodyMat.color.set(mate.surgeActive ? '#f59e0b' : mateOutfit.primaryColor);
          entry.scarfMat.color.set(mateOutfit.scarfColor);
          const mz = typeof mate.z === 'number' ? mate.z : (i + 1) * 2.2;
          const my = typeof mate.z === 'number' ? mate.y : terrain.heightAt(mate.x * 0.04, mz);
          entry.grp.position.set(mate.x, my, mz);
          entry.grp.rotation.y = mate.facing >= 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
        } else {
          entry.grp.visible = false;
        }
      }

      for (let i = 0; i < partPool.length; i++) {
        const mesh = partPool[i];
        if (i < particles.length) {
          const pt = particles[i];
          mesh.visible = true;
          mesh.position.set(pt.x, pt.y, pt.z);
          mesh.scale.setScalar(pt.size * Math.max(0.15, pt.life / pt.maxLife));
          mesh.material = partMats[pt.kind];
        } else {
          mesh.visible = false;
        }
      }

      // Smoothly Damped Third-Person Orbit Camera + Panorama FOV when Gliding
      camTargetX = THREE.MathUtils.damp(camTargetX, player.x, 9, dt);
      camTargetY = THREE.MathUtils.damp(camTargetY, player.y + 1.55, 7, dt);
      camTargetZ = THREE.MathUtils.damp(camTargetZ, player.z, 9, dt);

      const effectiveDist = player.gliding ? camDist + 3.0 : camDist;
      const horizRadius = Math.cos(camPitch) * effectiveDist;
      const desiredCamX = camTargetX + Math.sin(camYaw) * horizRadius;
      const desiredCamZ = camTargetZ + Math.cos(camYaw) * horizRadius;
      const rawCamY = camTargetY + Math.sin(camPitch) * effectiveDist;

      let safeCamY = rawCamY;
      for (let s = 1; s <= 5; s++) {
        const t = s / 5;
        const sx = THREE.MathUtils.lerp(camTargetX, desiredCamX, t);
        const sz = THREE.MathUtils.lerp(camTargetZ, desiredCamZ, t);
        const floorCheck = terrain.heightAt(sx, sz) + (s === 5 ? 1.45 : 0.85);
        if (safeCamY < floorCheck) safeCamY = floorCheck;
      }

      camera.position.set(desiredCamX, safeCamY, desiredCamZ);
      _vecB.set(camTargetX, camTargetY, camTargetZ);
      camera.lookAt(_vecB);

      const desiredFov = player.dashTimer > 0 || player.surgeTimer > 0 ? 64 : player.gliding ? 62 : 56;
      if (Math.abs(camera.fov - desiredFov) > 0.05) {
        camera.fov = THREE.MathUtils.damp(camera.fov, desiredFov, 7, dt);
        camera.updateProjectionMatrix();
      }

      keyLight.position.set(player.x + 28, player.y + 44, player.z + 24);
      keyLight.target.position.set(player.x, player.y, player.z);
      keyLight.target.updateMatrixWorld();
    };

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(320, Math.floor(entry.contentRect.width));
        const h = Math.max(240, Math.floor(entry.contentRect.height));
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

      stepSimulation(dt);
      syncVisuals(dt);

      hudTick += dt;
      if (hudTick >= 0.085) {
        hudTick = 0;
        const biome = getBiomeAt(player.x, player.z);
        let closestPortal: OpenWorldPortalDef | null = null;
        let closestDist = 4.8;
        for (const pt of blueprint.portals) {
          const ptY = pt.islandId
            ? islandLookup.get(pt.islandId)?.y || terrain.heightAt(pt.x, pt.z)
            : terrain.heightAt(pt.x, pt.z);
          if (Math.abs(player.y - ptY) > 3.8) continue;
          const d = Math.hypot(player.x - pt.x, player.z - pt.z);
          if (d < closestDist) {
            closestDist = d;
            closestPortal = pt;
          }
        }

        let closestNpc: OpenWorldNpcDef | null = null;
        let closestNpcD = 4.2;
        for (const npc of blueprint.npcs) {
          const d = Math.hypot(player.x - npc.x, player.z - npc.z);
          if (d < closestNpcD) {
            closestNpcD = d;
            closestNpc = npc;
          }
        }

        let closestWs: OpenWorldWaystoneDef | null = null;
        let closestWsD = 5.5;
        for (const ws of blueprint.waystones) {
          const d = Math.hypot(player.x - ws.x, player.z - ws.z);
          if (d < closestWsD) {
            closestWsD = d;
            closestWs = ws;
          }
        }

        setHud({
          hp: player.hp,
          maxHp,
          stamina: player.stamina,
          gliding: player.gliding,
          swimming: player.swimming,
          surge: Math.floor(player.surge),
          surgeActive: player.surgeTimer > 0,
          shardsEarned,
          keyCount: collectedKeysRef.current.length,
          speedMs: Math.round(Math.hypot(player.vx, player.vz) * 10) / 10,
          altitudeM: Math.round(player.y * 10) / 10,
          playerX: player.x,
          playerZ: player.z,
          camYaw,
          biomeName: biome.name,
          biomeSubtitle: biome.subtitle,
          biomeAccent: biome.accentColor,
          dashReady: player.dashCooldown <= 0,
          nearPortal: closestPortal,
          nearWaystone: closestWs,
          nearNpc: closestNpc,
        });
      }

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    syncVisuals(0.016);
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
      window.clearTimeout(bannerTimerRef.current);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('wheel', onWheel);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);
      for (const item of disposables) {
        item.dispose();
      }
      renderer.dispose();
      container.innerHTML = '';
    };
  }, [save.selectedOutfit, save.skills, myUid, maxHp, resetCounter, showDiscovery]);

  const showMobilePad = isTouchViewport || save.settings.showTouchControls;

  return (
    <div className="fixed inset-0 z-40 bg-sky-950 overflow-hidden select-none">
      {/* Edge-to-Edge Full-Viewport 3D Open World Canvas (NO backdrop-blur over WebGL) */}
      <div ref={mountRef} className="absolute inset-0 w-full h-full cursor-grab active:cursor-grabbing" />

      {webglError && (
        <div className="absolute inset-0 z-50 bg-slate-950 flex flex-col items-center justify-center p-6 text-center space-y-4">
          <p className="text-sm text-slate-300 max-w-md">{webglError}</p>
          <button
            type="button"
            onClick={onExitOpenWorld}
            className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-sm font-semibold"
          >
            Return to World Map
          </button>
        </div>
      )}

      {/* Horizon Compass, Radar Minimap, Waystone Fast Travel Map & Dialogue */}
      <OpenWorldHUD
        hud={hud}
        blueprint={hudBlueprint}
        discoveredWaystones={discoveredWaystones}
        collectedKeys={save.collectedKeys}
        partyMembers={partyMembers || []}
        myUid={myUid}
        displayName={displayName}
        accountRole={accountRole}
        skyPreset={skyPreset}
        mapOpen={mapOpen}
        showControlsStrip={showControlsStrip}
        zenMode={zenMode}
        muted={save.settings.muted}
        discoveryBanner={discoveryBanner}
        activeDialogue={activeDialogue}
        onToggleMap={() => {
          sound.uiClick();
          setMapOpen((prev) => !prev);
        }}
        onCycleSky={cycleSkyPreset}
        onToggleControls={() => {
          sound.uiClick();
          setShowControlsStrip((prev) => !prev);
        }}
        onToggleZen={() => {
          sound.uiClick();
          setZenMode((prev) => !prev);
        }}
        onResetPosition={() => setResetCounter((c) => c + 1)}
        onToggleMute={onToggleMute}
        onExitOpenWorld={onExitOpenWorld}
        onFastTravel={(ws) => {
          fastTravelTargetRef.current = ws;
          setMapOpen(false);
          showDiscovery(ws.name, `Fast traveled to ${ws.region}`);
        }}
        onEnterPortal={(portal) => {
          sound.rareCollectible();
          callbacksRef.current.onEnterBiomeStage(portal.stageId);
        }}
        onAdvanceDialogue={() => {
          if (!activeDialogue) return;
          sound.uiClick();
          if (activeDialogue.lineIndex + 1 < activeDialogue.npc.lines.length) {
            setActiveDialogue({ npc: activeDialogue.npc, lineIndex: activeDialogue.lineIndex + 1 });
          } else {
            setActiveDialogue(null);
          }
        }}
        onCloseDialogue={() => setActiveDialogue(null)}
      />

      {/* Mobile Touch Controls */}
      {showMobilePad && !mapOpen && !zenMode && (
        <div
          className="absolute bottom-14 left-3 right-3 z-30 flex items-end justify-between gap-2 pointer-events-none touch-none select-none"
          onContextMenu={(e) => e.preventDefault()}
        >
          <div className="pointer-events-auto grid grid-cols-3 gap-1.5 shrink-0">
            <div />
            <button
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                inputRef.current.forward = true;
              }}
              onPointerUp={() => (inputRef.current.forward = false)}
              onPointerLeave={() => (inputRef.current.forward = false)}
              className="w-12 h-11 rounded-lg bg-slate-900/90 active:bg-slate-700 border border-slate-700 text-white text-xs font-semibold"
            >
              Fwd
            </button>
            <div />
            <button
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                inputRef.current.left = true;
              }}
              onPointerUp={() => (inputRef.current.left = false)}
              onPointerLeave={() => (inputRef.current.left = false)}
              className="w-12 h-11 rounded-lg bg-slate-900/90 active:bg-slate-700 border border-slate-700 text-white text-xs font-semibold"
            >
              Left
            </button>
            <button
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                inputRef.current.backward = true;
              }}
              onPointerUp={() => (inputRef.current.backward = false)}
              onPointerLeave={() => (inputRef.current.backward = false)}
              className="w-12 h-11 rounded-lg bg-slate-900/90 active:bg-slate-700 border border-slate-700 text-white text-xs font-semibold"
            >
              Back
            </button>
            <button
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                inputRef.current.right = true;
              }}
              onPointerUp={() => (inputRef.current.right = false)}
              onPointerLeave={() => (inputRef.current.right = false)}
              className="w-12 h-11 rounded-lg bg-slate-900/90 active:bg-slate-700 border border-slate-700 text-white text-xs font-semibold"
            >
              Right
            </button>
          </div>

          <div className="pointer-events-auto flex flex-wrap justify-end gap-1.5">
            <button
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                inputRef.current.glideJustToggled = true;
              }}
              className="px-3 h-11 rounded-lg bg-emerald-500 active:bg-emerald-400 text-slate-950 text-xs font-bold"
            >
              Glide
            </button>
            <button
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                inputRef.current.spinJustPressed = true;
              }}
              className="px-3 h-11 rounded-lg bg-slate-900/90 active:bg-slate-700 border border-slate-700 text-sky-300 text-xs font-semibold"
            >
              Spin
            </button>
            <button
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                inputRef.current.dashJustPressed = true;
              }}
              className="px-3 h-11 rounded-lg bg-slate-900/90 active:bg-slate-700 border border-slate-700 text-amber-300 text-xs font-semibold"
            >
              Dash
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
              className="px-4 h-11 rounded-lg bg-amber-500 active:bg-amber-400 text-slate-950 text-xs font-bold"
            >
              Jump
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
