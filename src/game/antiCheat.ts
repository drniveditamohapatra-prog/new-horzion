import {
  AccountRole,
  AntiCheatCategory,
  AntiCheatSeverity,
  PlayerSave,
  StageDef,
  StageRunSummary,
} from './types';

export const OWNER_EMAIL = 'dr.nivedita.mohapatra@gmail.com';

const SKILL_MAX_RANKS: Record<string, number> = {
  vel_cooldown: 3,
  vel_speed: 3,
  vel_airboost: 3,
  aeth_spin: 3,
  aeth_surge: 3,
  aeth_magnet: 3,
  surv_hearts: 3,
  surv_shield: 3,
  surv_checkpoint: 2,
};

export function isVerifiedOwnerEmail(email?: string | null, emailVerified?: boolean): boolean {
  if (!email || !emailVerified) return false;
  return email.trim().toLowerCase() === OWNER_EMAIL;
}

export function resolveAccountRole(
  email?: string | null,
  emailVerified?: boolean,
  hasAdminDoc = false
): AccountRole {
  if (isVerifiedOwnerEmail(email, emailVerified) || (emailVerified && hasAdminDoc)) {
    return 'owner';
  }
  return 'player';
}

export function computeSaveIntegrityHash(save: PlayerSave): string {
  const skillSig = Object.keys(SKILL_MAX_RANKS)
    .map((id) => `${id}:${save.skills?.[id] || 0}`)
    .join('|');
  const stageSig = Object.keys(save.completedStages || {})
    .sort()
    .join(',');
  const outfitSig = [...(save.unlockedOutfits || [])].sort().join(',');
  const payload = [
    'PNH_AETHERIA_SHIELD_V2',
    Math.round(save.aetherShards || 0),
    Math.round(save.starTokens || 0),
    Math.round(save.achievementPoints || 0),
    Math.round(save.xp || 0),
    Math.round(save.level || 1),
    stageSig,
    skillSig,
    outfitSig,
    [...(save.collectedKeys || [])].sort().join(','),
  ].join('#');

  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < payload.length; i++) {
    const ch = payload.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= (ch + i * 17) & 0xff;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

export function signSaveWithIntegrity(save: PlayerSave): PlayerSave {
  const clean = clampSaveBounds(save);
  return {
    ...clean,
    integrityHash: computeSaveIntegrityHash(clean),
  };
}

export function clampSaveBounds(save: PlayerSave): PlayerSave {
  const clampedSkills: Record<string, number> = {};
  for (const [skillId, maxRank] of Object.entries(SKILL_MAX_RANKS)) {
    const rawVal = Number(save.skills?.[skillId] || 0);
    clampedSkills[skillId] = Number.isFinite(rawVal)
      ? Math.max(0, Math.min(maxRank, Math.round(rawVal)))
      : 0;
  }

  const safeXp = Number.isFinite(save.xp) ? Math.max(0, Math.min(5_000_000, Math.round(save.xp))) : 0;
  const safeLevel = Math.max(1, Math.min(200, 1 + Math.floor(safeXp / 250)));

  return {
    ...save,
    aetherShards: Number.isFinite(save.aetherShards)
      ? Math.max(0, Math.min(500_000, Math.round(save.aetherShards)))
      : 0,
    starTokens: Number.isFinite(save.starTokens)
      ? Math.max(0, Math.min(500, Math.round(save.starTokens)))
      : 0,
    achievementPoints: Number.isFinite(save.achievementPoints)
      ? Math.max(0, Math.min(5_000, Math.round(save.achievementPoints)))
      : 0,
    xp: safeXp,
    level: safeLevel,
    skills: clampedSkills,
  };
}

export function inspectSaveIntegrity(
  save: PlayerSave,
  requireSignature = false
): { valid: boolean; reason: string | null; sanitized: PlayerSave } {
  const sanitized = clampSaveBounds(save);
  const reasons: string[] = [];

  if (
    !Number.isFinite(save.aetherShards) ||
    save.aetherShards < 0 ||
    save.aetherShards > 500_000 ||
    !Number.isFinite(save.starTokens) ||
    save.starTokens < 0 ||
    save.starTokens > 500
  ) {
    reasons.push('Currency bounds exceeded valid game limits');
  }

  for (const [skillId, maxRank] of Object.entries(SKILL_MAX_RANKS)) {
    const val = Number(save.skills?.[skillId] || 0);
    if (!Number.isFinite(val) || val < 0 || val > maxRank) {
      reasons.push(`Skill ${skillId} rank (${val}) out of allowed bounds`);
      break;
    }
  }

  const expectedLevel = Math.max(1, Math.min(200, 1 + Math.floor(sanitized.xp / 250)));
  if (Math.abs((save.level || 1) - expectedLevel) > 2) {
    reasons.push(`Level mismatch detected (${save.level} vs XP-derived ${expectedLevel})`);
  }

  if (save.integrityHash) {
    const expectedHash = computeSaveIntegrityHash(save);
    if (save.integrityHash !== expectedHash) {
      reasons.push('Save signature mismatch (external JSON or storage edit detected)');
    }
  } else if (requireSignature) {
    reasons.push('Missing save integrity signature');
  }

  const finalSigned = signSaveWithIntegrity(sanitized);
  return {
    valid: reasons.length === 0,
    reason: reasons.length > 0 ? reasons.join('; ') : null,
    sanitized: finalSigned,
  };
}

export interface AntiCheatTrigger {
  category: AntiCheatCategory;
  severity: AntiCheatSeverity;
  detail: string;
  actionTaken: string;
  rollbackPosition?: { x: number; y: number; z: number };
}

export class AntiCheatMonitor {
  private lastX = 0;
  private lastY = 0;
  private lastZ = 0;
  private safeX = 0;
  private safeY = 0;
  private safeZ = 0;
  private initialized = false;
  private exemptUntilMs = 0;
  private airTimeSec = 0;
  private speedStrikes = 0;
  private airStrikes = 0;
  private clockDriftStrikes = 0;
  private lastPerfMs = 0;
  private lastWallMs = 0;
  private lastReportByCat = new Map<AntiCheatCategory, number>();
  private readonly onTrigger: (trigger: AntiCheatTrigger) => void;

  constructor(onTrigger: (trigger: AntiCheatTrigger) => void) {
    this.onTrigger = onTrigger;
  }

  public grantGraceWindow(durationMs = 900, x?: number, y?: number, z = 0) {
    this.exemptUntilMs = performance.now() + durationMs;
    if (typeof x === 'number' && typeof y === 'number') {
      this.lastX = x;
      this.lastY = y;
      this.lastZ = z;
      this.safeX = x;
      this.safeY = y;
      this.safeZ = z;
      this.initialized = true;
    }
    this.airTimeSec = 0;
  }

  public recordSafeGrounded(x: number, y: number, z = 0) {
    this.safeX = x;
    this.safeY = y;
    this.safeZ = z;
  }

  private emitThrottled(trigger: AntiCheatTrigger) {
    const now = Date.now();
    const last = this.lastReportByCat.get(trigger.category) || 0;
    if (now - last < 8000) return;
    this.lastReportByCat.set(trigger.category, now);
    this.onTrigger(trigger);
  }

  public sampleMovement(params: {
    x: number;
    y: number;
    z?: number;
    dt: number;
    grounded: boolean;
    maxHorizontalSpeed: number;
    inUpdraftOrLowGrav: boolean;
    allowVerticalBurst: boolean;
  }): { clampedPosition?: { x: number; y: number; z: number } } {
    const z = params.z ?? 0;
    const nowPerf = performance.now();
    const nowWall = Date.now();

    if (!this.initialized) {
      this.initialized = true;
      this.lastX = params.x;
      this.lastY = params.y;
      this.lastZ = z;
      this.safeX = params.x;
      this.safeY = params.y;
      this.safeZ = z;
      this.lastPerfMs = nowPerf;
      this.lastWallMs = nowWall;
      return {};
    }

    // 1. Check clock / speed-hack drift
    const perfDelta = nowPerf - this.lastPerfMs;
    const wallDelta = nowWall - this.lastWallMs;
    if (perfDelta > 400 && wallDelta > 400) {
      const ratio = perfDelta / wallDelta;
      if (ratio > 1.75 || ratio < 0.35) {
        this.clockDriftStrikes += 1;
        if (this.clockDriftStrikes >= 4) {
          this.clockDriftStrikes = 0;
          this.emitThrottled({
            category: 'clock_tamper',
            severity: 'high',
            detail: `Game clock skew detected (${ratio.toFixed(2)}x timer drift)`,
            actionTaken: 'Normalized simulation step & logged clock incident',
          });
        }
      } else {
        this.clockDriftStrikes = Math.max(0, this.clockDriftStrikes - 1);
      }
      this.lastPerfMs = nowPerf;
      this.lastWallMs = nowWall;
    }

    if (params.grounded) {
      this.recordSafeGrounded(params.x, params.y, z);
      this.airTimeSec = 0;
    } else if (!params.inUpdraftOrLowGrav) {
      this.airTimeSec += params.dt;
      if (this.airTimeSec > 7.5 && !params.allowVerticalBurst) {
        this.airStrikes += 1;
        if (this.airStrikes >= 2) {
          this.airStrikes = 0;
          this.airTimeSec = 0;
          const rollback = { x: this.safeX, y: this.safeY, z: this.safeZ };
          this.emitThrottled({
            category: 'air_time_anomaly',
            severity: 'medium',
            detail: 'Sustained mid-air hover beyond physics flight budget',
            actionTaken: 'Returned runner to last verified ground anchor',
            rollbackPosition: rollback,
          });
          this.lastX = rollback.x;
          this.lastY = rollback.y;
          this.lastZ = rollback.z;
          return { clampedPosition: rollback };
        }
      }
    } else {
      this.airTimeSec = 0;
    }

    const dtSafe = Math.max(0.008, params.dt);
    const dx = params.x - this.lastX;
    const dz = z - this.lastZ;
    const horizSpeed = Math.hypot(dx, dz) / dtSafe;

    if (nowPerf > this.exemptUntilMs && !params.allowVerticalBurst) {
      if (horizSpeed > params.maxHorizontalSpeed * 2.2 + 45) {
        this.speedStrikes += 1;
        if (this.speedStrikes >= 3) {
          this.speedStrikes = 0;
          const rollback = { x: this.safeX, y: this.safeY, z: this.safeZ };
          this.emitThrottled({
            category: horizSpeed > params.maxHorizontalSpeed * 5 ? 'teleport_anomaly' : 'speed_anomaly',
            severity: 'high',
            detail: `Horizontal velocity ${Math.round(horizSpeed)} exceeded physics limit`,
            actionTaken: 'Position rolled back to safe terrain coordinates',
            rollbackPosition: rollback,
          });
          this.lastX = rollback.x;
          this.lastY = rollback.y;
          this.lastZ = rollback.z;
          return { clampedPosition: rollback };
        }
      } else {
        this.speedStrikes = Math.max(0, this.speedStrikes - 1);
      }
    }

    this.lastX = params.x;
    this.lastY = params.y;
    this.lastZ = z;
    return {};
  }

  public validateStageSummary(stage: StageDef, summary: StageRunSummary): {
    valid: boolean;
    sanitized: StageRunSummary;
    reason?: string;
  } {
    const totalShards = stage.collectibles.filter((c) => c.kind === 'shard').length;
    const minPhysicalTimeMs = Math.max(1800, Math.round((Math.abs(stage.goal.x - stage.spawn.x) / 1400) * 1000));
    const issues: string[] = [];

    if (summary.shardsCollected < 0 || summary.shardsCollected > totalShards) {
      issues.push(`Shard count ${summary.shardsCollected} exceeded stage total (${totalShards})`);
    }
    if (summary.timeMs < minPhysicalTimeMs) {
      issues.push(`Stage finish time (${summary.timeMs}ms) faster than physical traversal bound`);
    }
    if (!Number.isFinite(summary.xpEarned) || summary.xpEarned < 0 || summary.xpEarned > 5000) {
      issues.push(`XP reward out of bounds (${summary.xpEarned})`);
    }

    const sanitized: StageRunSummary = {
      ...summary,
      shardsCollected: Math.max(0, Math.min(totalShards, Math.round(summary.shardsCollected))),
      timeMs: Math.max(minPhysicalTimeMs, Math.round(summary.timeMs)),
      xpEarned: Math.max(0, Math.min(2500, Math.round(summary.xpEarned))),
      damageTaken: Math.max(0, Math.round(summary.damageTaken)),
    };

    return {
      valid: issues.length === 0,
      sanitized,
      reason: issues.length ? issues.join('; ') : undefined,
    };
  }
}
