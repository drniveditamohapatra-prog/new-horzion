export type GameScreen =
  | 'TITLE_MENU'
  | 'WORLD_MAP'
  | 'OPEN_WORLD_3D'
  | 'PLAYING'
  | 'PAUSED'
  | 'STORY_CUTSCENE'
  | 'STAGE_CLEAR'
  | 'GAME_OVER'
  | 'UPGRADES'
  | 'CODEX'
  | 'SPEED_RACE'
  | 'SOCIAL_PARTY'
  | 'OWNER_CONSOLE'
  | 'HELP_FEEDBACK';

export type AccountRole = 'owner' | 'player';

export type WorldId = 1 | 2 | 3 | 4 | 5;

export type StageType = 'MAIN' | 'SECRET' | 'BOSS';

export type SpeakerId = 'kai' | 'mira' | 'rook' | 'nyx' | 'vorax';

export type CutsceneVisual =
  | 'age_of_cores'
  | 'vorax_schism'
  | 'world_fractures'
  | 'kai_awakening'
  | 'valley_run'
  | 'core_restored'
  | 'crystal_echo'
  | 'neon_skyline'
  | 'ember_caldera'
  | 'vorax_confrontation';

export interface DialogueLine {
  speaker: SpeakerId;
  name: string;
  role: string;
  text: string;
  visual?: CutsceneVisual;
  captionTitle?: string;
}

export interface PlatformDef {
  x: number;
  y: number;
  w: number;
  h: number;
  kind?: 'solid' | 'oneway' | 'boost' | 'crumble' | 'bounce' | 'updraft' | 'barrier' | 'lowgrav';
  moveX?: number;
  moveY?: number;
  speed?: number;
}

export interface HazardDef {
  x: number;
  y: number;
  w: number;
  h: number;
  kind: 'spikes' | 'lava' | 'laser' | 'void';
  cycleMs?: number;
}

export interface CollectibleDef {
  id: string;
  x: number;
  y: number;
  kind: 'shard' | 'key' | 'memory';
  memoryId?: string;
}

export interface EnemyDef {
  id: string;
  x: number;
  y: number;
  kind: 'stalker' | 'drone' | 'sentinel';
  patrolWidth?: number;
}

export interface BossDef {
  id: string;
  name: string;
  title: string;
  x: number;
  y: number;
  maxHp: number;
  archetype: 'forest_guardian' | 'crystal_golem' | 'mecha_titan' | 'ember_beast' | 'vorax';
}

export interface CheckpointDef {
  id: string;
  x: number;
  y: number;
}

export interface StageDef {
  id: string;
  worldId: WorldId;
  order: number;
  type: StageType;
  name: string;
  subtitle: string;
  parTimeSec: number;
  width: number;
  height: number;
  spawn: { x: number; y: number };
  goal: { x: number; y: number };
  platforms: PlatformDef[];
  hazards: HazardDef[];
  collectibles: CollectibleDef[];
  enemies: EnemyDef[];
  checkpoints: CheckpointDef[];
  boss?: BossDef;
  introDialogue?: DialogueLine[];
  outroDialogue?: DialogueLine[];
  unlockKeysRequired?: number;
}

export interface WorldTheme {
  id: WorldId;
  name: string;
  subtitle: string;
  mechanicLabel: string;
  challengeFocus: string;
  skyTop: string;
  skyBottom: string;
  restoredSkyTop: string;
  restoredSkyBottom: string;
  groundFill: string;
  groundTop: string;
  accentColor: string;
  parallaxFar: string;
  parallaxNear: string;
  actTitle: string;
}

export interface SkillNode {
  id: string;
  branch: 'velocity' | 'aether' | 'survival';
  name: string;
  description: string;
  maxLevel: number;
  costs: number[];
  statSummary: (level: number) => string;
}

export interface OutfitDef {
  id: string;
  name: string;
  description: string;
  costStarTokens: number;
  unlockHint: string;
  primaryColor: string;
  scarfColor: string;
  glowColor: string;
}

export interface MemoryFragmentDef {
  id: string;
  worldId: WorldId;
  title: string;
  speaker: string;
  excerpt: string;
}

export interface MissionDef {
  id: string;
  period: 'daily' | 'weekly';
  title: string;
  target: number;
  rewardShards: number;
  rewardTokens: number;
  metric: 'shards_collected' | 'enemies_defeated' | 'stages_cleared' | 'keys_found' | 'bosses_defeated' | 'no_damage_clears';
}

export interface AchievementDef {
  id: string;
  title: string;
  description: string;
  points: number;
  rewardTokens: number;
}

export interface GhostFrame {
  t: number; // ms elapsed
  x: number;
  y: number;
  facing: 1 | -1;
  dashing: boolean;
}

export interface GhostRecord {
  stageId: string;
  runnerName: string;
  timeMs: number;
  frames: GhostFrame[];
  recordedAt: string;
}

export type ControlPreset = 'standard' | 'wasd_jkl';

export type RenderMode = '2d' | '3d';

export interface GameSettings {
  muted: boolean;
  musicMuted: boolean;
  reducedShake: boolean;
  showTouchControls: boolean;
  controlPreset: ControlPreset;
  renderMode: RenderMode;
}

export interface FeedbackEntry {
  id: string;
  kind: 'bug' | 'idea';
  title: string;
  area: string;
  tag: string;
  description: string;
  author: string;
  createdAt: string;
  votes: number;
  status: 'Open' | 'Planned' | 'Resolved';
}

export interface PlayerSave {
  aetherShards: number;
  starTokens: number;
  achievementPoints: number;
  xp: number;
  level: number;
  selectedOutfit: string;
  unlockedOutfits: string[];
  skills: Record<string, number>;
  completedStages: Record<
    string,
    {
      bestTimeMs: number;
      shardsCollected: number;
      noDamage: boolean;
      clearedAt: string;
    }
  >;
  restoredWorlds: WorldId[];
  collectedKeys: string[];
  collectedMemories: string[];
  unlockedAchievements: string[];
  missionProgress: Record<string, number>;
  claimedMissions: string[];
  finalChoice: 'restore_balance' | 'seal_cores' | null;
  prologueSeen: boolean;
  unlockedCutscenes: string[];
  lastSavedAt?: string;
  integrityHash?: string;
  ghosts: Record<string, GhostRecord>;
  settings: GameSettings;
}

export interface StageRunSummary {
  stageId: string;
  stageName: string;
  worldId: WorldId;
  timeMs: number;
  parTimeMs: number;
  shardsCollected: number;
  totalShards: number;
  enemiesDefeated: number;
  keysFound: string[];
  memoriesFound: string[];
  damageTaken: number;
  xpEarned: number;
  isNewRecord: boolean;
  worldJustRestored: boolean;
  isFinalBoss: boolean;
}

export type PartyMutator =
  | 'none'
  | 'turbo_stride'
  | 'shard_frenzy'
  | 'titan_clash'
  | 'low_gravity_dash';

export interface PublicRunner {
  uid: string;
  displayName: string;
  friendCode: string;
  role?: AccountRole;
  selectedOutfit: string;
  level: number;
  restoredWorldsCount: number;
  achievementPoints: number;
  aetherShards: number;
  activePartyId: string;
  statusText: string;
}

export interface FriendRequestRecord {
  id: string;
  fromUid: string;
  fromName: string;
  fromOutfit: string;
  fromLevel: number;
  toUid: string;
  toName: string;
  status: 'pending' | 'accepted' | 'declined';
  createdAtMs: number;
}

export interface PartyRoomRecord {
  partyCode: string;
  leaderUid: string;
  leaderName: string;
  name: string;
  stageId: string;
  renderMode: RenderMode;
  mutator: PartyMutator;
  status: 'lobby' | 'playing' | 'disbanded';
  runId: number;
  memberUids: string[];
}

export interface PartyMemberTelemetry {
  uid: string;
  partyId: string;
  displayName: string;
  outfitId: string;
  level: number;
  ready: boolean;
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
  emote: string;
  emoteAt: number;
}

export interface PartyMessageRecord {
  id: string;
  partyId: string;
  senderUid: string;
  senderName: string;
  text: string;
  kind: 'chat' | 'callout';
  visibleUids: string[];
  createdAtMs: number;
}

export interface PartyInviteRecord {
  id: string;
  partyId: string;
  partyName: string;
  fromUid: string;
  fromName: string;
  toUid: string;
  stageName: string;
  status: 'pending' | 'accepted' | 'declined';
}

export type AntiCheatCategory =
  | 'speed_anomaly'
  | 'teleport_anomaly'
  | 'air_time_anomaly'
  | 'save_tamper'
  | 'clock_tamper'
  | 'stat_overflow';

export type AntiCheatSeverity = 'low' | 'medium' | 'high' | 'critical';

export interface AntiCheatIncident {
  id: string;
  uid: string;
  displayName: string;
  category: AntiCheatCategory;
  severity: AntiCheatSeverity;
  detail: string;
  stageOrZone: string;
  actionTaken: string;
  status: 'open' | 'reviewed' | 'dismissed';
  createdAtMs: number;
}

export interface AccountFlagRecord {
  uid: string;
  flagged: boolean;
  reason: string;
  updatedByUid: string;
  updatedAtMs: number;
}

export interface AccountScanSummary {
  role: AccountRole;
  verifiedEmail: boolean;
  adminDocVerified: boolean;
  saveIntegrityValid: boolean;
  flagged: boolean;
  flagReason: string;
  scannedAtIso: string;
}
