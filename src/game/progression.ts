import { inspectSaveIntegrity, signSaveWithIntegrity } from './antiCheat';
import {
  AchievementDef,
  MemoryFragmentDef,
  MissionDef,
  OutfitDef,
  PlayerSave,
  SkillNode,
  WorldId,
} from './types';

export const SKILL_TREE: SkillNode[] = [
  {
    id: 'vel_cooldown',
    branch: 'velocity',
    name: 'Velocity Dash Calibration',
    description: 'Reduces Velocity Dash recharge cooldown for tighter traversal chains.',
    maxLevel: 3,
    costs: [15, 30, 50],
    statSummary: (lvl) => `${Math.round((0.85 - lvl * 0.14) * 100) / 100}s cooldown`,
  },
  {
    id: 'vel_speed',
    branch: 'velocity',
    name: 'Horizon Stride',
    description: 'Increases Kai’s peak horizontal acceleration and sprint speed.',
    maxLevel: 3,
    costs: [15, 35, 55],
    statSummary: (lvl) => `+${lvl * 10}% top speed`,
  },
  {
    id: 'vel_airboost',
    branch: 'velocity',
    name: 'Air Boost Thrusters',
    description: 'Extends Air Boost glide duration and aerial lift efficiency.',
    maxLevel: 3,
    costs: [20, 40, 60],
    statSummary: (lvl) => `${(0.45 + lvl * 0.18).toFixed(2)}s boost`,
  },
  {
    id: 'aeth_spin',
    branch: 'aether',
    name: 'Energy Spin Resonance',
    description: 'Expands Energy Spin strike radius and doubles boss strike impact.',
    maxLevel: 3,
    costs: [18, 36, 55],
    statSummary: (lvl) => `${1 + lvl} strike power`,
  },
  {
    id: 'aeth_surge',
    branch: 'aether',
    name: 'Aether Surge Capacitor',
    description: 'Builds Aether Surge charge faster from shards and defeated foes.',
    maxLevel: 3,
    costs: [20, 40, 65],
    statSummary: (lvl) => `+${lvl * 25}% charge rate`,
  },
  {
    id: 'aeth_magnet',
    branch: 'aether',
    name: 'Shard Pull Field',
    description: 'Pulls nearby Aether Shards toward Kai during high-speed runs.',
    maxLevel: 3,
    costs: [12, 25, 45],
    statSummary: (lvl) => `${48 + lvl * 36}px pull radius`,
  },
  {
    id: 'surv_hearts',
    branch: 'survival',
    name: 'Aether Vitality',
    description: 'Reinforces Kai’s endurance with additional starting health hearts.',
    maxLevel: 3,
    costs: [20, 45, 70],
    statSummary: (lvl) => `${4 + lvl} max hearts`,
  },
  {
    id: 'surv_shield',
    branch: 'survival',
    name: 'Post-Hit Barrier',
    description: 'Extends invulnerability protection window after taking hazard damage.',
    maxLevel: 3,
    costs: [15, 30, 50],
    statSummary: (lvl) => `${(1.1 + lvl * 0.35).toFixed(2)}s grace`,
  },
  {
    id: 'surv_checkpoint',
    branch: 'survival',
    name: 'Sanctuary Restore',
    description: 'Activating checkpoints restores missing health hearts automatically.',
    maxLevel: 2,
    costs: [22, 48],
    statSummary: (lvl) => (lvl === 0 ? 'Inactive' : `+${lvl} heart on checkpoint`),
  },
];

export const OUTFITS: OutfitDef[] = [
  {
    id: 'emerald_nomad',
    name: 'Emerald Nomad',
    description: 'Kai’s signature Verdant Valley travel cloak and woven emerald scarf.',
    costStarTokens: 0,
    unlockHint: 'Default outfit',
    primaryColor: '#334155',
    scarfColor: '#10b981',
    glowColor: '#f59e0b',
  },
  {
    id: 'sunforge_striker',
    name: 'Sunforge Striker',
    description: 'Mira’s brass-trimmed courier jacket built for high-velocity runs.',
    costStarTokens: 2,
    unlockHint: '2 Star Tokens',
    primaryColor: '#451a03',
    scarfColor: '#f59e0b',
    glowColor: '#fde047',
  },
  {
    id: 'starlight_sentinel',
    name: 'Starlight Sentinel',
    description: 'Ceremonial silver-indigo mantle gifted by ancient Crystal Ruins keepers.',
    costStarTokens: 4,
    unlockHint: '4 Star Tokens',
    primaryColor: '#1e1b4b',
    scarfColor: '#38bdf8',
    glowColor: '#e0f2fe',
  },
  {
    id: 'voidwalker_cloak',
    name: 'Voidwalker Mantle',
    description: 'Woven from stabilized Void Citadel filaments after confronting Vorax.',
    costStarTokens: 6,
    unlockHint: '6 Star Tokens',
    primaryColor: '#18181b',
    scarfColor: '#c084fc',
    glowColor: '#f472b6',
  },
];

export const MEMORY_FRAGMENTS: MemoryFragmentDef[] = [
  {
    id: 'mem_valley_1',
    worldId: 1,
    title: 'Before the Sky Fractured',
    speaker: 'Rook',
    excerpt:
      'For three centuries, the Verdant Core kept the valley rivers suspended in warm mist. When it vanished, the roots darkened overnight.',
  },
  {
    id: 'mem_valley_2',
    worldId: 1,
    title: 'A Gauntlet Without an Owner',
    speaker: 'Mira',
    excerpt:
      'The gauntlet Kai found near the old viaduct isn’t valley craft—its conduit lattice matches pre-schism Guardian armor.',
  },
  {
    id: 'mem_crystal_1',
    worldId: 2,
    title: 'The Resonance Accord',
    speaker: 'Rook',
    excerpt:
      'Architects of the Crystal Ruins built resonant bridges that respond only to balanced Aether signatures.',
  },
  {
    id: 'mem_neon_1',
    worldId: 3,
    title: 'Project Stabilization',
    speaker: 'Mira',
    excerpt:
      'Old records from the Neon District reveal Vorax’s first experiment: trying to lock all five Cores into a single rigid loop.',
  },
  {
    id: 'mem_ember_1',
    worldId: 4,
    title: 'Nyx’s Oath',
    speaker: 'Nyx',
    excerpt:
      'I hid the fourth spark inside Kai when the caldera fell. A Core cannot belong to a machine—it must answer to a living heart.',
  },
  {
    id: 'mem_void_1',
    worldId: 5,
    title: 'The Guardian’s Fear',
    speaker: 'Vorax',
    excerpt:
      'I watched freedom tear our first cities apart. Better stillness under one will than watching everything you love burn again.',
  },
];

export const MISSIONS: MissionDef[] = [
  {
    id: 'daily_shards_40',
    period: 'daily',
    title: 'Gather 40 Aether Shards',
    target: 40,
    rewardShards: 25,
    rewardTokens: 1,
    metric: 'shards_collected',
  },
  {
    id: 'daily_enemies_6',
    period: 'daily',
    title: 'Defeat 6 Corrupted Machines',
    target: 6,
    rewardShards: 20,
    rewardTokens: 1,
    metric: 'enemies_defeated',
  },
  {
    id: 'daily_clears_2',
    period: 'daily',
    title: 'Complete 2 Stages',
    target: 2,
    rewardShards: 30,
    rewardTokens: 1,
    metric: 'stages_cleared',
  },
  {
    id: 'weekly_keys_3',
    period: 'weekly',
    title: 'Recover 3 Ancient Keys',
    target: 3,
    rewardShards: 60,
    rewardTokens: 2,
    metric: 'keys_found',
  },
  {
    id: 'weekly_nodamage_1',
    period: 'weekly',
    title: 'Finish a Stage Without Taking Damage',
    target: 1,
    rewardShards: 75,
    rewardTokens: 2,
    metric: 'no_damage_clears',
  },
  {
    id: 'weekly_bosses_2',
    period: 'weekly',
    title: 'Defeat 2 World Bosses',
    target: 2,
    rewardShards: 80,
    rewardTokens: 2,
    metric: 'bosses_defeated',
  },
];

export const ACHIEVEMENTS: AchievementDef[] = [
  {
    id: 'ach_first_step',
    title: 'First Spark',
    description: 'Complete your first stage in Verdant Valley.',
    points: 10,
    rewardTokens: 1,
  },
  {
    id: 'ach_valley_restored',
    title: 'Valley Restored',
    description: 'Defeat the Forest Guardian and restore Verdant Valley.',
    points: 25,
    rewardTokens: 2,
  },
  {
    id: 'ach_key_hunter',
    title: 'Secret Seeker',
    description: 'Discover at least 3 Ancient Keys hidden across Aetheria.',
    points: 20,
    rewardTokens: 2,
  },
  {
    id: 'ach_speed_demon',
    title: 'Beat the Clock',
    description: 'Finish any stage faster than its Par Time.',
    points: 20,
    rewardTokens: 2,
  },
  {
    id: 'ach_lore_keeper',
    title: 'Chronicler of Aetheria',
    description: 'Recover 3 Memory Fragments.',
    points: 20,
    rewardTokens: 2,
  },
  {
    id: 'ach_new_horizon',
    title: 'Hero of Aetheria',
    description: 'Confront Vorax at Void Citadel and decide the fate of the Cores.',
    points: 50,
    rewardTokens: 3,
  },
];

const SAVE_KEY = 'pnh_aetheria_save_v1';

export function createDefaultSave(): PlayerSave {
  return {
    aetherShards: 20,
    starTokens: 1,
    achievementPoints: 0,
    xp: 0,
    level: 1,
    selectedOutfit: 'emerald_nomad',
    unlockedOutfits: ['emerald_nomad'],
    skills: {
      vel_cooldown: 0,
      vel_speed: 0,
      vel_airboost: 0,
      aeth_spin: 0,
      aeth_surge: 0,
      aeth_magnet: 0,
      surv_hearts: 0,
      surv_shield: 0,
      surv_checkpoint: 0,
    },
    completedStages: {},
    restoredWorlds: [],
    collectedKeys: [],
    collectedMemories: [],
    unlockedAchievements: [],
    missionProgress: {
      shards_collected: 0,
      enemies_defeated: 0,
      stages_cleared: 0,
      keys_found: 0,
      bosses_defeated: 0,
      no_damage_clears: 0,
    },
    claimedMissions: [],
    finalChoice: null,
    prologueSeen: false,
    unlockedCutscenes: [],
    lastSavedAt: new Date().toISOString(),
    ghosts: {},
    settings: {
      muted: false,
      musicMuted: false,
      reducedShake: false,
      showTouchControls: false,
      controlPreset: 'standard',
      renderMode: '2d',
    },
  };
}

export function normalizeSave(parsed: Partial<PlayerSave>): PlayerSave {
  const def = createDefaultSave();
  const completedStages = parsed.completedStages || {};
  const unlockedCutscenes = new Set<string>(parsed.unlockedCutscenes || []);

  if (parsed.prologueSeen) {
    unlockedCutscenes.add('prologue');
  }
  for (const stageId of Object.keys(completedStages)) {
    unlockedCutscenes.add(`${stageId}:intro`);
    unlockedCutscenes.add(`${stageId}:outro`);
  }

  return {
    ...def,
    ...parsed,
    skills: { ...def.skills, ...(parsed.skills || {}) },
    missionProgress: { ...def.missionProgress, ...(parsed.missionProgress || {}) },
    settings: { ...def.settings, ...(parsed.settings || {}) },
    unlockedOutfits: parsed.unlockedOutfits?.length ? parsed.unlockedOutfits : def.unlockedOutfits,
    completedStages,
    restoredWorlds: (parsed.restoredWorlds || []) as WorldId[],
    collectedKeys: parsed.collectedKeys || [],
    collectedMemories: parsed.collectedMemories || [],
    unlockedAchievements: parsed.unlockedAchievements || [],
    claimedMissions: parsed.claimedMissions || [],
    unlockedCutscenes: Array.from(unlockedCutscenes),
    lastSavedAt: parsed.lastSavedAt || def.lastSavedAt,
    ghosts: parsed.ghosts || {},
  };
}

export function loadSave(): PlayerSave {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return signSaveWithIntegrity(createDefaultSave());
    const parsed = JSON.parse(raw) as Partial<PlayerSave>;
    const normalized = normalizeSave(parsed);
    const check = inspectSaveIntegrity(normalized, false);
    if (!check.valid) {
      // Tampered local storage save falls back safely to defaults until cloud save restores
      return signSaveWithIntegrity(createDefaultSave());
    }
    return check.sanitized;
  } catch {
    return signSaveWithIntegrity(createDefaultSave());
  }
}

export function persistSave(save: PlayerSave): void {
  try {
    const signed = signSaveWithIntegrity(save);
    localStorage.setItem(SAVE_KEY, JSON.stringify(signed));
  } catch {
    // Storage quota full or disabled; ignore gracefully
  }
}

export function parseImportedSave(jsonText: string): PlayerSave | null {
  try {
    const parsed = JSON.parse(jsonText) as Partial<PlayerSave>;
    if (!parsed || typeof parsed !== 'object' || typeof parsed.aetherShards !== 'number') {
      return null;
    }
    const normalized = normalizeSave(parsed);
    const check = inspectSaveIntegrity(normalized, true);
    if (!check.valid) {
      return null;
    }
    const stamped = signSaveWithIntegrity({
      ...check.sanitized,
      lastSavedAt: new Date().toISOString(),
    });
    return stamped;
  } catch {
    return null;
  }
}

export function resetSave(): PlayerSave {
  const fresh = signSaveWithIntegrity(createDefaultSave());
  persistSave(fresh);
  return fresh;
}
