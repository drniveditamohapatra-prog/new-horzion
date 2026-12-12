import * as THREE from 'three';
import { WorldId } from './types';

export const OPEN_WORLD_RADIUS = 228;
export const OPEN_WORLD_WATER_LEVEL = -1.6;
export const TERRAIN_SIZE = 540;

export interface OpenWorldBiomeInfo {
  worldId: WorldId;
  name: string;
  subtitle: string;
  accentColor: string;
  fogColor: string;
}

export interface OpenWorldPortalDef {
  id: string;
  worldId: WorldId;
  stageId: string;
  label: string;
  subtitle: string;
  x: number;
  z: number;
  islandId?: string;
  requiredKeys?: number;
  color: string;
}

export interface OpenWorldSkyIslandDef {
  id: string;
  name: string;
  x: number;
  y: number;
  z: number;
  radius: number;
  thickness: number;
  topColor: string;
  rockColor: string;
  accentColor: string;
}

export interface OpenWorldUpdraftDef {
  id: string;
  x: number;
  z: number;
  radius: number;
  maxLiftHeight: number;
  targetIslandId?: string;
  color: string;
}

export interface OpenWorldBounceDef {
  id: string;
  x: number;
  z: number;
  radius: number;
}

export interface OpenWorldWaystoneDef {
  id: string;
  name: string;
  region: string;
  x: number;
  z: number;
  color: string;
  autoDiscovered?: boolean;
}

export interface OpenWorldNpcDef {
  id: string;
  name: string;
  title: string;
  x: number;
  z: number;
  rotY: number;
  coatColor: string;
  scarfColor: string;
  lines: string[];
  bountyShards: number;
}

export interface OpenWorldLandmarkDef {
  id: string;
  kind: 'sunspire' | 'watchtower' | 'cathedral' | 'relay_spire' | 'citadel_crown' | 'lighthouse';
  x: number;
  z: number;
  scale: number;
  rotY: number;
  color: string;
}

export interface OpenWorldBridgeDef {
  id: string;
  x: number;
  z: number;
  rotY: number;
  length: number;
  width: number;
  deckY: number;
}

export interface OpenWorldCollectibleDef {
  id: string;
  kind: 'shard' | 'key';
  x: number;
  yOffset: number;
  z: number;
  islandId?: string;
}

export interface OpenWorldEnemyDef {
  id: string;
  kind: 'stalker' | 'drone';
  x: number;
  z: number;
  patrolRadius: number;
  biome: WorldId;
}

export interface OpenWorldPropDef {
  id: string;
  kind: 'orb' | 'crate';
  x: number;
  z: number;
  radius: number;
  mass: number;
  color: string;
}

export interface OpenWorldSceneryItem {
  kind: 'tree' | 'crystal' | 'boulder' | 'basalt' | 'pillar';
  x: number;
  y: number;
  z: number;
  scale: number;
  rotY: number;
  color: string;
}

export interface OpenWorldGrassPatch {
  x: number;
  y: number;
  z: number;
  scale: number;
  rotY: number;
  color: string;
}

export interface OpenWorldColliderDef {
  id: string;
  x: number;
  z: number;
  bottomY: number;
  topY: number;
  radius: number;
}

export interface OpenWorldBlueprint {
  portals: OpenWorldPortalDef[];
  skyIslands: OpenWorldSkyIslandDef[];
  updrafts: OpenWorldUpdraftDef[];
  bouncePads: OpenWorldBounceDef[];
  waystones: OpenWorldWaystoneDef[];
  npcs: OpenWorldNpcDef[];
  landmarks: OpenWorldLandmarkDef[];
  bridges: OpenWorldBridgeDef[];
  collectibles: OpenWorldCollectibleDef[];
  enemies: OpenWorldEnemyDef[];
  physicsProps: OpenWorldPropDef[];
  scenery: OpenWorldSceneryItem[];
  grassPatches: OpenWorldGrassPatch[];
  colliders: OpenWorldColliderDef[];
}

export interface TerrainGrid {
  size: number;
  segs: number;
  heights: Float32Array;
  heightAt: (x: number, z: number) => number;
  normalAt: (x: number, z: number, out: THREE.Vector3) => THREE.Vector3;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(0.0001, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Winding Aether River meandering from the northern Verdant canyon down past the central bridge into the East Bay.
 */
export function riverCenterAndDepth(x: number, z: number): { dist: number; depth: number } {
  if (z < -175 || z > 65) return { dist: 999, depth: 0 };
  const curveX =
    z < -15
      ? -28 + Math.sin(z * 0.032) * 18 + Math.cos(z * 0.015) * 6
      : -28 + Math.sin(-15 * 0.032) * 18 + (z + 15) * 1.45 + Math.sin(z * 0.05) * 10;
  const halfWidth = 6.2 + Math.sin(z * 0.04) * 1.1;
  const dist = Math.abs(x - curveX);
  if (dist > halfWidth + 6) return { dist, depth: 0 };
  const cut = 1 - smoothstep(halfWidth * 0.45, halfWidth + 5.5, dist);
  return { dist, depth: cut * 3.8 };
}

/**
 * Signed minimum distance from point (x, z) to scenic continent trails linking Plaza -> Waystones -> Biome Gates.
 */
function distanceToTrail(x: number, z: number): number {
  const routes: Array<[number, number, number]> = [
    [0, -105, 0.07],
    [118, -8, 0.06],
    [-116, -6, -0.06],
    [44, 102, 0.07],
    [-18, 166, -0.05],
    [-28, -82, -0.04],
    [84, -36, 0.05],
    [-84, 34, -0.05],
  ];
  let best = 999;
  for (const [gx, gz, curveAmp] of routes) {
    const len = Math.hypot(gx, gz);
    const dirX = gx / len;
    const dirZ = gz / len;
    const perpX = -dirZ;
    const perpZ = dirX;
    const proj = x * dirX + z * dirZ;
    if (proj < 10 || proj > len + 4) continue;
    const t = proj / len;
    const sway = Math.sin(t * Math.PI * 2) * curveAmp * len;
    const cx = dirX * proj + perpX * sway;
    const cz = dirZ * proj + perpZ * sway;
    const d = Math.hypot(x - cx, z - cz);
    if (d < best) best = d;
  }
  return best;
}

/**
 * Analytical continent heightfield for the expansive 5-biome 3D Open World.
 * Populates TerrainGrid so every rendered triangle matches collision physics 1:1.
 */
export function groundHeightAt(x: number, z: number): number {
  const r = Math.hypot(x, z);

  // Broad rolling macro-continent topography + secondary ridges
  let h =
    Math.sin(x * 0.026) * Math.cos(z * 0.026) * 4.8 +
    Math.sin(x * 0.062 + 1.1) * Math.sin(z * 0.058 - 0.6) * 1.9 +
    Math.cos((x - z) * 0.019) * 3.1 +
    Math.sin(x * 0.13 + z * 0.11) * 0.45;

  // Central Sanctuary Summit Plateau (elevated panoramic hub)
  const plazaBlend = 1 - smoothstep(14, 32, r);
  const plazaHeight = 2.6;
  h = h * (1 - plazaBlend) + plazaHeight * plazaBlend;

  // Verdant Valley & North Suncrest Highlands (North: z < -30)
  if (z < -30) {
    const valleyLift = smoothstep(-35, -110, z) * (1 - smoothstep(70, 145, Math.abs(x)));
    const alpineRim =
      smoothstep(-135, -185, z) *
      Math.max(0, Math.sin(x * 0.045 + 0.8) * 0.5 + 0.65) *
      14.5;
    h += valleyLift * 3.6 + alpineRim;
  }

  // Crystal Sanctum & Azure Terraces (East: x > 32)
  if (x > 32) {
    const eastFactor = smoothstep(35, 115, x) * (1 - smoothstep(55, 130, Math.abs(z)));
    const terrace = 4.8 + Math.sin(z * 0.042) * 1.8 + Math.cos(x * 0.05) * 1.1;
    h = h * (1 - eastFactor * 0.55) + terrace * (eastFactor * 0.55);
    const eastCliff = smoothstep(130, 185, x) * (1 - smoothstep(45, 105, Math.abs(z))) * 9.5;
    h += eastCliff;
  }

  // Neon Skyward Docks & Windward Headlands (West: x < -32)
  if (x < -32) {
    const westFactor = smoothstep(-35, -115, x) * (1 - smoothstep(50, 120, Math.abs(z)));
    const dockTarget = 5.4 + Math.sin(z * 0.04) * 1.4;
    h = h * (1 - westFactor * 0.62) + dockTarget * (westFactor * 0.62);
    const westPeak = smoothstep(-135, -185, x) * (1 - smoothstep(40, 100, Math.abs(z))) * 8.2;
    h += westPeak;
  }

  // Ember Caldera Ring & Volcanic Overlook (South-East / South)
  if (z > 32) {
    const calderaDist = Math.hypot(x - 24, z - 102);
    const craterRim = Math.exp(-Math.pow((calderaDist - 32) / 14, 2)) * 9.2;
    const craterBasin = Math.exp(-Math.pow(calderaDist / 17, 2)) * -3.4;
    h += craterRim + craterBasin;

    // Void Citadel Raised Causeway & Crown Overlook (Far South: z > 125)
    const voidRidge =
      smoothstep(120, 168, z) * (1 - smoothstep(26, 72, Math.abs(x + 18))) * 8.4;
    h += voidRidge;
  }

  // Grade scenic continent roads slightly smoother so sprinting feels effortless
  const trailDist = distanceToTrail(x, z);
  if (trailDist < 7.5 && r > 18) {
    const trailEase = 1 - smoothstep(2.2, 7.5, trailDist);
    const avgHeight = 2.8 + smoothstep(35, 175, r) * 3.2;
    h = h * (1 - trailEase * 0.35) + avgHeight * (trailEase * 0.35);
  }

  // Carve Aether River Canyon cleanly (keep river bed smoothly underwater)
  const river = riverCenterAndDepth(x, z);
  if (river.depth > 0) {
    const riverBed = OPEN_WORLD_WATER_LEVEL - 1.35;
    const blend = Math.min(1, river.depth / 3.2);
    h = h * (1 - blend) + riverBed * blend;
  }

  // Natural sandy beaches, coastal coves & outer sea floor past r = 195
  if (r > 192) {
    const peninsulaNoise = Math.sin(Math.atan2(z, x) * 5) * 14 + Math.cos(Math.atan2(z, x) * 3) * 10;
    const coastStart = 194 + peninsulaNoise;
    if (r > coastStart) {
      const coastDrop = smoothstep(coastStart, coastStart + 44, r) * 11.5;
      h -= coastDrop;
    }
  }

  return Number.isFinite(h) ? h : 0;
}

/**
 * Builds an indexed terrain BufferGeometry + matching exact barycentric TerrainGrid.
 */
export function buildTerrainGridAndGeometry(segs: number): {
  grid: TerrainGrid;
  geometry: THREE.BufferGeometry;
} {
  const size = TERRAIN_SIZE;
  const half = size * 0.5;
  const step = size / segs;
  const stride = segs + 1;
  const vertCount = stride * stride;

  const heights = new Float32Array(vertCount);
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const colors = new Float32Array(vertCount * 3);

  for (let iz = 0; iz <= segs; iz++) {
    const z = -half + iz * step;
    for (let ix = 0; ix <= segs; ix++) {
      const x = -half + ix * step;
      const idx = iz * stride + ix;
      const y = groundHeightAt(x, z);
      heights[idx] = y;
      positions[idx * 3] = x;
      positions[idx * 3 + 1] = y;
      positions[idx * 3 + 2] = z;
      uvs[idx * 2] = ix / segs;
      uvs[idx * 2 + 1] = iz / segs;
    }
  }

  const indices = new Uint32Array(segs * segs * 6);
  let ptr = 0;
  for (let iz = 0; iz < segs; iz++) {
    for (let ix = 0; ix < segs; ix++) {
      const v00 = iz * stride + ix;
      const v10 = v00 + 1;
      const v01 = (iz + 1) * stride + ix;
      const v11 = v01 + 1;
      indices[ptr++] = v00;
      indices[ptr++] = v01;
      indices[ptr++] = v10;
      indices[ptr++] = v10;
      indices[ptr++] = v01;
      indices[ptr++] = v11;
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeVertexNormals();

  const normAttr = geometry.attributes.normal;
  const cTmp = new THREE.Color();
  for (let i = 0; i < vertCount; i++) {
    const vx = positions[i * 3];
    const vy = positions[i * 3 + 1];
    const vz = positions[i * 3 + 2];
    const ny = normAttr.getY(i);
    writeTerrainColorAt(vx, vy, vz, ny, cTmp);
    colors[i * 3] = cTmp.r;
    colors[i * 3 + 1] = cTmp.g;
    colors[i * 3 + 2] = cTmp.b;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();

  const heightAt = (x: number, z: number): number => {
    const gx = Math.max(0, Math.min(segs - 0.0001, (x + half) / step));
    const gz = Math.max(0, Math.min(segs - 0.0001, (z + half) / step));
    const ix = Math.floor(gx);
    const iz = Math.floor(gz);
    const fx = gx - ix;
    const fz = gz - iz;

    const v00 = iz * stride + ix;
    const h00 = heights[v00];
    const h10 = heights[v00 + 1];
    const h01 = heights[v00 + stride];
    const h11 = heights[v00 + stride + 1];

    if (fx + fz <= 1) {
      return h00 + fx * (h10 - h00) + fz * (h01 - h00);
    }
    const u = 1 - fx;
    const v = 1 - fz;
    return h11 + u * (h01 - h11) + v * (h10 - h11);
  };

  const normalAt = (x: number, z: number, out: THREE.Vector3): THREE.Vector3 => {
    const gx = Math.max(0, Math.min(segs - 0.0001, (x + half) / step));
    const gz = Math.max(0, Math.min(segs - 0.0001, (z + half) / step));
    const ix = Math.floor(gx);
    const iz = Math.floor(gz);
    const fx = gx - ix;
    const fz = gz - iz;

    const v00 = iz * stride + ix;
    const h00 = heights[v00];
    const h10 = heights[v00 + 1];
    const h01 = heights[v00 + stride];
    const h11 = heights[v00 + stride + 1];

    if (fx + fz <= 1) {
      out.set(-(h10 - h00), step, -(h01 - h00)).normalize();
    } else {
      out.set(-(h11 - h01), step, -(h11 - h10)).normalize();
    }
    return out;
  };

  return {
    grid: { size, segs, heights, heightAt, normalAt },
    geometry,
  };
}

export function getBiomeAt(x: number, z: number): OpenWorldBiomeInfo {
  const r = Math.hypot(x, z);
  if (r < 32) {
    return {
      worldId: 1,
      name: 'Sanctuary Nexus Summit',
      subtitle: 'Grand Sunspire & Continent Crossroads',
      accentColor: '#fbbf24',
      fogColor: '#bae6fd',
    };
  }
  if (z < -28 && Math.abs(x) <= Math.abs(z) * 1.25) {
    return {
      worldId: 1,
      name: 'Verdant Valley',
      subtitle: 'Emerald Meadows, Aether River & Suncrest Peaks',
      accentColor: '#34d399',
      fogColor: '#bbf7d0',
    };
  }
  if (x > 30 && Math.abs(x) >= Math.abs(z) * 0.8) {
    return {
      worldId: 2,
      name: 'Crystal Sanctum',
      subtitle: 'Azure Terraces & Prism Spires',
      accentColor: '#38bdf8',
      fogColor: '#bae6fd',
    };
  }
  if (x < -30 && Math.abs(x) >= Math.abs(z) * 0.8) {
    return {
      worldId: 3,
      name: 'Skyward Headlands',
      subtitle: 'Windward Cliffs & Relay Docks',
      accentColor: '#a855f7',
      fogColor: '#ddd6fe',
    };
  }
  if (z > 128) {
    return {
      worldId: 5,
      name: 'Void Citadel Overlook',
      subtitle: 'Shattered Causeway & Crown Monolith',
      accentColor: '#c084fc',
      fogColor: '#c4b5fd',
    };
  }
  return {
    worldId: 4,
    name: 'Ember Caldera Ridge',
    subtitle: 'Volcanic Highlands & Thermal Updrafts',
    accentColor: '#fb923c',
    fogColor: '#fed7aa',
  };
}

const _cA = new THREE.Color();
const _cB = new THREE.Color();

export function writeTerrainColorAt(
  x: number,
  y: number,
  z: number,
  normalY: number,
  outColor: THREE.Color
): void {
  const biome = getBiomeAt(x, z);
  const r = Math.hypot(x, z);

  // Sunlit vibrant open-world biome turf
  if (r < 28) {
    const ringTile = (Math.sin(r * 0.9) * 0.5 + 0.5) * 0.08;
    outColor.set('#475569').offsetHSL(0.03, -0.02, ringTile);
  } else if (biome.worldId === 1) {
    _cA.set('#2d7a3e');
    _cB.set('#4ea352');
    const mix = 0.5 + 0.5 * Math.sin(x * 0.075 + z * 0.068);
    outColor.copy(_cA).lerp(_cB, mix);
  } else if (biome.worldId === 2) {
    _cA.set('#1f6b78');
    _cB.set('#389cb5');
    const mix = 0.5 + 0.5 * Math.cos(x * 0.08 - z * 0.06);
    outColor.copy(_cA).lerp(_cB, mix);
  } else if (biome.worldId === 3) {
    _cA.set('#374151');
    _cB.set('#4f46e5');
    const pathMod = 0.5 + 0.5 * Math.sin(x * 0.06) * Math.cos(z * 0.06);
    outColor.copy(_cA).lerp(_cB, pathMod * 0.55);
  } else if (biome.worldId === 4) {
    _cA.set('#44403c');
    _cB.set('#9a3412');
    const heat = smoothstep(3.5, 11.0, y);
    outColor.copy(_cA).lerp(_cB, heat * 0.6);
  } else {
    _cA.set('#27272a');
    _cB.set('#581c87');
    outColor.copy(_cA).lerp(_cB, 0.48);
  }

  // Sunlit sandy sandstone trails guiding sightlines toward gates & waystones
  if (r >= 22) {
    const trailDist = distanceToTrail(x, z);
    if (trailDist < 4.5) {
      const trailBlend = 1 - smoothstep(1.6, 4.5, trailDist);
      _cA.set('#c2b294');
      outColor.lerp(_cA, trailBlend * 0.68);
    }
  }

  // Snow / alpine stone crowns on high peaks (above +12m)
  if (y > 12.2 && normalY > 0.78) {
    const snowBlend = smoothstep(12.2, 17.5, y);
    _cA.set(biome.worldId === 4 ? '#a8a29e' : '#e2e8f0');
    outColor.lerp(_cA, snowBlend * 0.72);
  }

  // Warm sand banks along rivers & coastal beaches
  if (y < OPEN_WORLD_WATER_LEVEL + 1.25) {
    const sandBlend = smoothstep(OPEN_WORLD_WATER_LEVEL + 1.25, OPEN_WORLD_WATER_LEVEL - 0.55, y);
    _cA.set('#d6c6a5');
    outColor.lerp(_cA, sandBlend * 0.88);
  }

  // Granite/slate cliff faces on steep slopes
  if (normalY < 0.84) {
    const rockBlend = smoothstep(0.84, 0.52, normalY);
    _cA.set('#64748b');
    outColor.lerp(_cA, rockBlend * 0.85);
  }
}

export function createOpenWorldBlueprint(heightFn: (x: number, z: number) => number = groundHeightAt): OpenWorldBlueprint {
  // 1. Stone Arch Bridges spanning the Aether River cleanly
  const bridges: OpenWorldBridgeDef[] = [
    {
      id: 'bridge_north',
      x: -24,
      z: -68,
      rotY: 0.25,
      length: 22,
      width: 5.2,
      deckY: Math.max(heightFn(-35, -68), heightFn(-13, -68), OPEN_WORLD_WATER_LEVEL + 2.4) + 0.55,
    },
    {
      id: 'bridge_central',
      x: 24,
      z: 18,
      rotY: -0.42,
      length: 22,
      width: 5.2,
      deckY: Math.max(heightFn(13, 18), heightFn(35, 18), OPEN_WORLD_WATER_LEVEL + 2.4) + 0.55,
    },
  ];

  // 2. Towering Cross-Continent Landmarks ("Visual Weenies" visible from afar)
  const landmarks: OpenWorldLandmarkDef[] = [
    { id: 'lm_sunspire', kind: 'sunspire', x: 0, z: -18, scale: 1.0, rotY: 0, color: '#fbbf24' },
    { id: 'lm_verdant_tower', kind: 'watchtower', x: 34, z: -124, scale: 1.1, rotY: 0.4, color: '#34d399' },
    { id: 'lm_crystal_cathedral', kind: 'cathedral', x: 146, z: 18, scale: 1.15, rotY: -0.3, color: '#38bdf8' },
    { id: 'lm_neon_relay', kind: 'relay_spire', x: -142, z: 12, scale: 1.1, rotY: 0.5, color: '#a855f7' },
    { id: 'lm_citadel_crown', kind: 'citadel_crown', x: -18, z: 186, scale: 1.2, rotY: 0, color: '#c084fc' },
    // Outer Coastal Sea Lighthouses beyond the beaches to stretch horizon depth
    { id: 'lm_lh_nw', kind: 'lighthouse', x: -190, z: -165, scale: 1.0, rotY: 0.8, color: '#fbbf24' },
    { id: 'lm_lh_ne', kind: 'lighthouse', x: 195, z: -158, scale: 1.0, rotY: -0.6, color: '#38bdf8' },
    { id: 'lm_lh_se', kind: 'lighthouse', x: 204, z: 148, scale: 1.0, rotY: 2.1, color: '#fb923c' },
  ];

  // 3. Fast-Travel Waystone Shrines across every biome
  const waystones: OpenWorldWaystoneDef[] = [
    { id: 'ws_nexus', name: 'Sanctuary Summit', region: 'Central Crossroads', x: 0, z: -11, color: '#fbbf24', autoDiscovered: true },
    { id: 'ws_verdant', name: 'Aether River Overlook', region: 'Verdant Valley', x: -28, z: -82, color: '#34d399' },
    { id: 'ws_crystal', name: 'Prism Terrace Shrine', region: 'Crystal Sanctum', x: 84, z: -36, color: '#38bdf8' },
    { id: 'ws_neon', name: 'Windward Docks Shrine', region: 'Skyward Headlands', x: -84, z: 34, color: '#a855f7' },
    { id: 'ws_ember', name: 'Caldera Ridge Shrine', region: 'Ember Caldera', x: 68, z: 72, color: '#fb923c' },
    { id: 'ws_void', name: 'Citadel Causeway', region: 'Void Overlook', x: -42, z: 134, color: '#c084fc' },
  ];

  // 4. Explorer Scout NPCs stationed along bridges, vistas & ruins
  const npcs: OpenWorldNpcDef[] = [
    {
      id: 'npc_lyra',
      name: 'Scout Lyra',
      title: 'Aether Cartographer',
      x: 13,
      z: -12,
      rotY: -0.7,
      coatColor: '#15803d',
      scarfColor: '#fbbf24',
      bountyShards: 12,
      lines: [
        'Welcome to open Aetheria! Climb high, hold Space or press G in midair to deploy your Aether Glider wings.',
        'Look to the horizon for towering spires, discover Waystones to fast-travel on the [M] World Map, and ride Wind Wells onto Sky Islands!',
      ],
    },
    {
      id: 'npc_orin',
      name: 'Chronicler Orin',
      title: 'Bridge Keeper',
      x: -11,
      z: -66,
      rotY: 0.9,
      coatColor: '#0e7490',
      scarfColor: '#38bdf8',
      bountyShards: 15,
      lines: [
        'The Aether River carves clean through Verdant Valley—glide over the canyon or follow the stone bridges north toward Suncrest Peaks.',
        'One of the hidden Sky Keys rests high on the Northern Ridge overlooking this valley!',
      ],
    },
    {
      id: 'npc_vex',
      name: 'Tinkerer Vex',
      title: 'Skyway Engineer',
      x: -74,
      z: -18,
      rotY: 1.4,
      coatColor: '#4338ca',
      scarfColor: '#a855f7',
      bountyShards: 15,
      lines: [
        'We tuned the Wind Wells along the Western Headlands so your Glider catches massive lift straight onto Relay Sky Pier!',
        'Watch your compass bar up top—any Secret Vault Portal opens once you gather enough Sky Keys.',
      ],
    },
    {
      id: 'npc_kael',
      name: 'Warden Kael',
      title: 'Caldera Ranger',
      x: 22,
      z: 66,
      rotY: -2.4,
      coatColor: '#9a3412',
      scarfColor: '#fb923c',
      bountyShards: 20,
      lines: [
        'Thermal updrafts swirl right above the Ember Caldera basin—dive in and open your wings to soar past the basalt cliffs.',
        'Beyond this ridge rises the Void Citadel Crown to the far south. Good luck, Runner!',
      ],
    },
  ];

  // 5. Floating Sky Sanctuaries positioned high above panoramic scenic zones
  const skyIslands: OpenWorldSkyIslandDef[] = [
    {
      id: 'island_verdant',
      name: 'Canopy Sky Terrace',
      x: -36,
      y: heightFn(-36, -42) + 15.5,
      z: -42,
      radius: 7.4,
      thickness: 4.2,
      topColor: '#16a34a',
      rockColor: '#475569',
      accentColor: '#34d399',
    },
    {
      id: 'island_crystal',
      name: 'Prism Sky Vault',
      x: 82,
      y: heightFn(82, 26) + 16.5,
      z: 26,
      radius: 7.2,
      thickness: 4.4,
      topColor: '#0284c7',
      rockColor: '#334155',
      accentColor: '#38bdf8',
    },
    {
      id: 'island_neon',
      name: 'Relay Sky Pier',
      x: -88,
      y: heightFn(-88, 22) + 17.0,
      z: 22,
      radius: 7.2,
      thickness: 4.2,
      topColor: '#3730a3',
      rockColor: '#334155',
      accentColor: '#a855f7',
    },
    {
      id: 'island_caldera',
      name: 'Obsidian Sky Altar',
      x: 24,
      y: heightFn(24, 102) + 19.0,
      z: 102,
      radius: 7.6,
      thickness: 4.6,
      topColor: '#9a3412',
      rockColor: '#292524',
      accentColor: '#fb923c',
    },
  ];

  // 6. Ground Biome Stage Gates + Sky Sanctuary Secret Vault Portals
  const portals: OpenWorldPortalDef[] = [
    {
      id: 'portal_w1',
      worldId: 1,
      stageId: 'w1_main',
      label: 'Verdant Valley Gate',
      subtitle: 'Play World 1 Main Stage',
      x: 0,
      z: -105,
      color: '#34d399',
    },
    {
      id: 'portal_w2',
      worldId: 2,
      stageId: 'w2_main',
      label: 'Crystal Sanctum Gate',
      subtitle: 'Play World 2 Main Stage',
      x: 118,
      z: -8,
      color: '#38bdf8',
    },
    {
      id: 'portal_w3',
      worldId: 3,
      stageId: 'w3_main',
      label: 'Neon Skyway Gate',
      subtitle: 'Play World 3 Main Stage',
      x: -116,
      z: -6,
      color: '#a855f7',
    },
    {
      id: 'portal_w4',
      worldId: 4,
      stageId: 'w4_main',
      label: 'Ember Caldera Gate',
      subtitle: 'Play World 4 Main Stage',
      x: 44,
      z: 102,
      color: '#fb923c',
    },
    {
      id: 'portal_w5',
      worldId: 5,
      stageId: 'w5_main',
      label: 'Void Citadel Gate',
      subtitle: 'Play World 5 Main Stage',
      x: -18,
      z: 166,
      color: '#c084fc',
    },
    {
      id: 'portal_secret_1',
      worldId: 1,
      stageId: 'w1_secret',
      label: 'Canopy Sanctuary Vault',
      subtitle: 'Secret Vault Stage · Requires 1 Key',
      x: -36,
      z: -42,
      islandId: 'island_verdant',
      requiredKeys: 1,
      color: '#10b981',
    },
    {
      id: 'portal_secret_2',
      worldId: 2,
      stageId: 'w2_secret',
      label: 'Prism Reliquary Vault',
      subtitle: 'Secret Vault Stage · Requires 2 Keys',
      x: 82,
      z: 26,
      islandId: 'island_crystal',
      requiredKeys: 2,
      color: '#38bdf8',
    },
    {
      id: 'portal_secret_3',
      worldId: 3,
      stageId: 'w3_secret',
      label: 'Relay Spire Vault',
      subtitle: 'Secret Vault Stage · Requires 3 Keys',
      x: -88,
      z: 22,
      islandId: 'island_neon',
      requiredKeys: 3,
      color: '#a855f7',
    },
    {
      id: 'portal_secret_4',
      worldId: 4,
      stageId: 'w4_secret',
      label: 'Obsidian Thermal Vault',
      subtitle: 'Secret Vault Stage · Requires 4 Keys',
      x: 24,
      z: 102,
      islandId: 'island_caldera',
      requiredKeys: 4,
      color: '#fb923c',
    },
  ];

  // 7. Natural Wind Wells + Open-World Glider Thermal Columns
  const updrafts: OpenWorldUpdraftDef[] = [
    { id: 'upd_verdant', x: -34, z: -31, radius: 3.6, maxLiftHeight: 19.5, targetIslandId: 'island_verdant', color: '#34d399' },
    { id: 'upd_crystal', x: 75, z: 36, radius: 3.6, maxLiftHeight: 20.5, targetIslandId: 'island_crystal', color: '#38bdf8' },
    { id: 'upd_neon', x: -80, z: 32, radius: 3.8, maxLiftHeight: 21.0, targetIslandId: 'island_neon', color: '#a855f7' },
    { id: 'upd_caldera', x: 24, z: 113, radius: 4.0, maxLiftHeight: 23.0, targetIslandId: 'island_caldera', color: '#fb923c' },
    // Extra high-sky glider thermals for scenic cross-continent soaring!
    { id: 'upd_thermal_n', x: 16, z: -135, radius: 4.6, maxLiftHeight: 26.0, color: '#6ee7b7' },
    { id: 'upd_thermal_s', x: -10, z: 132, radius: 4.6, maxLiftHeight: 26.0, color: '#d8b4fe' },
  ];

  const bouncePads: OpenWorldBounceDef[] = [
    { id: 'bp_1', x: 15, z: -16, radius: 1.9 },
    { id: 'bp_2', x: 46, z: -56, radius: 1.9 },
    { id: 'bp_3', x: -48, z: -52, radius: 1.9 },
    { id: 'bp_4', x: 64, z: -48, radius: 1.9 },
    { id: 'bp_5', x: -58, z: 54, radius: 1.9 },
    { id: 'bp_6', x: 6, z: 82, radius: 1.9 },
  ];

  const collectibles: OpenWorldCollectibleDef[] = [];
  // Starter shards ringing Sanctuary Plaza
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    collectibles.push({
      id: `ow_plaza_${i}`,
      kind: 'shard',
      x: Math.cos(a) * 19,
      yOffset: 1.15,
      z: Math.sin(a) * 19,
    });
  }
  // Continental landmark & road trail shards (spread wide across all 228m radius)
  for (let i = 0; i < 42; i++) {
    const a = i * 0.618 * Math.PI * 2;
    const dist = 34 + ((i * 23) % 162);
    const sx = Math.cos(a) * dist;
    const sz = Math.sin(a) * dist;
    if (riverCenterAndDepth(sx, sz).depth > 0.6) continue;
    collectibles.push({
      id: `ow_trail_${i}`,
      kind: 'shard',
      x: sx,
      yOffset: 1.2,
      z: sz,
    });
  }
  // Sky Sanctuary Treasures
  collectibles.push(
    { id: 'ow_sky_s1', kind: 'shard', x: -33, yOffset: 1.2, z: -44, islandId: 'island_verdant' },
    { id: 'ow_sky_s2', kind: 'shard', x: 85, yOffset: 1.2, z: 24, islandId: 'island_crystal' },
    { id: 'ow_sky_s3', kind: 'shard', x: -91, yOffset: 1.2, z: 20, islandId: 'island_neon' },
    { id: 'ow_sky_s4', kind: 'shard', x: 27, yOffset: 1.2, z: 99, islandId: 'island_caldera' },
    { id: 'ow_key_sky_1', kind: 'key', x: -39, yOffset: 1.4, z: -39, islandId: 'island_verdant' },
    { id: 'ow_key_sky_2', kind: 'key', x: 21, yOffset: 1.4, z: 105, islandId: 'island_caldera' }
  );

  // 3 Continent Vista Sky Keys (reachable by climbing/gliding) + 2 Sky Keys = 5 Keys
  collectibles.push(
    { id: 'ow_key_north', kind: 'key', x: 28, yOffset: 1.5, z: -148 },
    { id: 'ow_key_east', kind: 'key', x: 148, yOffset: 1.5, z: -28 },
    { id: 'ow_key_south', kind: 'key', x: -24, yOffset: 1.6, z: 182 }
  );

  const enemies: OpenWorldEnemyDef[] = [
    { id: 'ow_e1', kind: 'stalker', x: 14, z: -62, patrolRadius: 9, biome: 1 },
    { id: 'ow_e2', kind: 'drone', x: -16, z: -120, patrolRadius: 11, biome: 1 },
    { id: 'ow_e3', kind: 'stalker', x: 38, z: -136, patrolRadius: 9, biome: 1 },
    { id: 'ow_e4', kind: 'stalker', x: 76, z: -14, patrolRadius: 9, biome: 2 },
    { id: 'ow_e5', kind: 'drone', x: 106, z: 24, patrolRadius: 10, biome: 2 },
    { id: 'ow_e6', kind: 'drone', x: 132, z: -32, patrolRadius: 10, biome: 2 },
    { id: 'ow_e7', kind: 'drone', x: -78, z: -18, patrolRadius: 10, biome: 3 },
    { id: 'ow_e8', kind: 'stalker', x: -102, z: 26, patrolRadius: 8, biome: 3 },
    { id: 'ow_e9', kind: 'stalker', x: -128, z: -22, patrolRadius: 9, biome: 3 },
    { id: 'ow_e10', kind: 'stalker', x: 28, z: 74, patrolRadius: 9, biome: 4 },
    { id: 'ow_e11', kind: 'drone', x: 58, z: 116, patrolRadius: 10, biome: 4 },
    { id: 'ow_e12', kind: 'drone', x: -12, z: 148, patrolRadius: 11, biome: 5 },
    { id: 'ow_e13', kind: 'stalker', x: -34, z: 162, patrolRadius: 8, biome: 5 },
  ];

  // Dynamic rigid-body physics spheres & crates scattered across hills & plazas
  const physicsProps: OpenWorldPropDef[] = [
    { id: 'orb_1', kind: 'orb', x: 6.5, z: 7.5, radius: 0.78, mass: 1.0, color: '#38bdf8' },
    { id: 'orb_2', kind: 'orb', x: -7.5, z: 6.5, radius: 0.95, mass: 1.5, color: '#fbbf24' },
    { id: 'orb_3', kind: 'orb', x: 3.5, z: -15.5, radius: 0.7, mass: 0.9, color: '#34d399' },
    { id: 'crate_1', kind: 'crate', x: 11, z: 3, radius: 0.78, mass: 1.6, color: '#a855f7' },
    { id: 'crate_2', kind: 'crate', x: -11, z: -4, radius: 0.78, mass: 1.6, color: '#fb923c' },
    { id: 'orb_4', kind: 'orb', x: 26, z: -56, radius: 0.9, mass: 1.2, color: '#38bdf8' },
    { id: 'orb_5', kind: 'orb', x: -64, z: -10, radius: 0.9, mass: 1.2, color: '#c084fc' },
    { id: 'orb_6', kind: 'orb', x: 18, z: 62, radius: 0.95, mass: 1.4, color: '#fb923c' },
    { id: 'orb_7', kind: 'orb', x: 96, z: -18, radius: 0.85, mass: 1.2, color: '#38bdf8' },
  ];

  const scenery: OpenWorldSceneryItem[] = [];
  const grassPatches: OpenWorldGrassPatch[] = [];
  const colliders: OpenWorldColliderDef[] = [];

  // Portal archway pillar colliders
  for (const p of portals) {
    const baseY = p.islandId
      ? skyIslands.find((isl) => isl.id === p.islandId)?.y || heightFn(p.x, p.z)
      : heightFn(p.x, p.z);
    const dirLen = Math.max(0.001, Math.hypot(p.x, p.z));
    const rightX = -p.z / dirLen;
    const rightZ = p.x / dirLen;
    const offset = 1.65;
    colliders.push(
      {
        id: `${p.id}_pilL`,
        x: p.x - rightX * offset,
        z: p.z - rightZ * offset,
        bottomY: baseY - 0.3,
        topY: baseY + 4.0,
        radius: 0.58,
      },
      {
        id: `${p.id}_pilR`,
        x: p.x + rightX * offset,
        z: p.z + rightZ * offset,
        bottomY: baseY - 0.3,
        topY: baseY + 4.0,
        radius: 0.58,
      }
    );
  }

  // Waystone Obelisk Colliders
  for (const ws of waystones) {
    const wy = heightFn(ws.x, ws.z);
    colliders.push({
      id: `col_${ws.id}`,
      x: ws.x,
      z: ws.z,
      bottomY: wy - 0.5,
      topY: wy + 4.8,
      radius: 0.88,
    });
  }

  // Major Landmark Base Colliders
  for (const lm of landmarks) {
    const ly = heightFn(lm.x, lm.z);
    if (lm.kind === 'lighthouse') continue;
    colliders.push({
      id: `col_${lm.id}`,
      x: lm.x,
      z: lm.z,
      bottomY: ly - 1,
      topY: ly + 18 * lm.scale,
      radius: lm.kind === 'sunspire' ? 2.8 : 2.6 * lm.scale,
    });
  }

  let seed = 4242;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  // Scatter rich forest groves, crystal outcrops, ancient ruins & boulders across the 228m continent
  for (let i = 0; i < 420; i++) {
    const angle = rand() * Math.PI * 2;
    const dist = 24 + Math.sqrt(rand()) * 172;
    const x = Math.cos(angle) * dist;
    const z = Math.sin(angle) * dist;
    const y = heightFn(x, z);
    if (y < OPEN_WORLD_WATER_LEVEL + 0.65) continue;
    if (riverCenterAndDepth(x, z).depth > 0.3) continue;

    if (Math.hypot(x, z) < 23) continue;
    if (distanceToTrail(x, z) < 5.2) continue;

    let tooClose = false;
    for (const p of portals) {
      if (!p.islandId && Math.hypot(x - p.x, z - p.z) < 7.5) {
        tooClose = true;
        break;
      }
    }
    if (!tooClose) {
      for (const u of updrafts) {
        if (Math.hypot(x - u.x, z - u.z) < u.radius + 3.2) {
          tooClose = true;
          break;
        }
      }
    }
    if (!tooClose) {
      for (const ws of waystones) {
        if (Math.hypot(x - ws.x, z - ws.z) < 6.0) {
          tooClose = true;
          break;
        }
      }
    }
    if (!tooClose) {
      for (const lm of landmarks) {
        if (Math.hypot(x - lm.x, z - lm.z) < 9.5) {
          tooClose = true;
          break;
        }
      }
    }
    if (tooClose) continue;

    const biome = getBiomeAt(x, z);
    let kind: OpenWorldSceneryItem['kind'] = 'tree';
    let color = '#16a34a';
    const scale = 0.82 + rand() * 1.15;

    if (biome.worldId === 1) {
      kind = rand() < 0.8 ? 'tree' : 'boulder';
      color = kind === 'tree' ? (rand() < 0.5 ? '#15803d' : '#16a34a') : '#64748b';
    } else if (biome.worldId === 2) {
      kind = rand() < 0.65 ? 'crystal' : rand() < 0.85 ? 'boulder' : 'tree';
      color = kind === 'crystal' ? '#38bdf8' : kind === 'tree' ? '#0d9488' : '#475569';
    } else if (biome.worldId === 3) {
      kind = rand() < 0.55 ? 'pillar' : rand() < 0.82 ? 'boulder' : 'tree';
      color = kind === 'pillar' ? '#6366f1' : kind === 'tree' ? '#0f766e' : '#334155';
    } else if (biome.worldId === 4) {
      kind = rand() < 0.68 ? 'basalt' : 'boulder';
      color = kind === 'basalt' ? '#44403c' : '#7c2d12';
    } else {
      kind = rand() < 0.58 ? 'basalt' : 'crystal';
      color = kind === 'basalt' ? '#27272a' : '#c084fc';
    }

    scenery.push({
      kind,
      x,
      y,
      z,
      scale,
      rotY: rand() * Math.PI * 2,
      color,
    });

    colliders.push({
      id: `scenery_${i}`,
      x,
      z,
      bottomY: y - 0.5,
      topY: y + (kind === 'tree' ? 4.8 : 2.5) * scale,
      radius: (kind === 'tree' ? 0.38 : 0.78) * scale,
    });
  }

  // Scatter 1,500+ wind-swaying grass & wildflower tufts across sunny valleys & hills
  for (let i = 0; i < 1550; i++) {
    const angle = rand() * Math.PI * 2;
    const dist = 22 + Math.sqrt(rand()) * 170;
    const x = Math.cos(angle) * dist;
    const z = Math.sin(angle) * dist;
    const y = heightFn(x, z);
    if (y < OPEN_WORLD_WATER_LEVEL + 1.1 || y > 12.0) continue;
    if (riverCenterAndDepth(x, z).depth > 0.2) continue;
    if (distanceToTrail(x, z) < 3.4) continue;

    const biome = getBiomeAt(x, z);
    if (biome.worldId === 4 || biome.worldId === 5) {
      if (rand() < 0.7) continue; // sparse volcanic scrub grass
    }
    const grassColor =
      biome.worldId === 1
        ? rand() < 0.14
          ? '#fde047'
          : '#4ade80'
        : biome.worldId === 2
        ? '#2dd4bf'
        : biome.worldId === 3
        ? '#818cf8'
        : '#fb923c';

    grassPatches.push({
      x,
      y,
      z,
      scale: 0.75 + rand() * 0.8,
      rotY: rand() * Math.PI * 2,
      color: grassColor,
    });
  }

  return {
    portals,
    skyIslands,
    updrafts,
    bouncePads,
    waystones,
    npcs,
    landmarks,
    bridges,
    collectibles,
    enemies,
    physicsProps,
    scenery,
    grassPatches,
    colliders,
  };
}
