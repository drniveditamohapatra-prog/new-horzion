import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import {
  ArrowRight,
  Box,
  Compass,
  Crown,
  Film,
  LogOut,
  Play,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { AuthGate } from './components/AuthGate';
import { CinematicCutscene } from './components/CinematicCutscene';
import { CodexView } from './components/CodexView';
import { Game3DCanvas } from './components/Game3DCanvas';
import { GameCanvas } from './components/GameCanvas';
import { HelpFeedbackView } from './components/HelpFeedbackView';
import { OpenWorld3DView } from './components/OpenWorld3DView';
import { OwnerSecurityView } from './components/OwnerSecurityView';
import { TITLE_HERO_IMAGE } from './components/Portraits';
import { SocialPartyView } from './components/SocialPartyView';
import { SpeedRaceView } from './components/SpeedRaceView';
import { UpgradesView } from './components/UpgradesView';
import { WorldMapView } from './components/WorldMapView';
import { auth } from './firebase';
import { AntiCheatMonitor } from './game/antiCheat';
import {
  ACHIEVEMENTS,
  loadSave,
  MISSIONS,
  OUTFITS,
  persistSave,
  resetSave,
  SKILL_TREE,
} from './game/progression';
import { MusicTrack, sound } from './game/sound';
import {
  AntiCheatCategory,
  AntiCheatSeverity,
  DialogueLine,
  FriendRequestRecord,
  GameScreen,
  GhostRecord,
  PartyInviteRecord,
  PartyMemberTelemetry,
  PartyMessageRecord,
  PartyRoomRecord,
  PlayerSave,
  PublicRunner,
  StageDef,
  StageRunSummary,
} from './game/types';
import { getChampionGhost, PROLOGUE_SCENES, STAGES } from './game/worldData';
import {
  createAntiCheatLog,
  detectAuthProvider,
  EnsuredAccount,
  ensureUserAccount,
  normalizeCodeInput,
  subscribeFriendships,
  subscribeIncomingPartyInvites,
  subscribeMyActiveParties,
  subscribePartyDetails,
  syncCloudSave,
  updateMyPartyMemberState,
  updatePartyConfig,
  upsertSavedRunnerProfile,
} from './services/firebaseSocial';

export default function App() {
  const [authUser, setAuthUser] = useState<User | null | undefined>(undefined);
  const [account, setAccount] = useState<EnsuredAccount | null>(null);
  const [accountLoading, setAccountLoading] = useState(false);
  const [accountError, setAccountError] = useState<string | null>(null);

  const [save, setSave] = useState<PlayerSave>(() => loadSave());
  const [cloudReady, setCloudReady] = useState(false);

  const [screen, setScreen] = useState<GameScreen>('TITLE_MENU');
  const [activeStage, setActiveStage] = useState<StageDef>(STAGES[0]);
  const [isSpeedRace, setIsSpeedRace] = useState(false);
  const [raceGhost, setRaceGhost] = useState<GhostRecord | null>(null);
  const [paused, setPaused] = useState(false);
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  // Social & Party real-time state
  const [incomingRequests, setIncomingRequests] = useState<FriendRequestRecord[]>([]);
  const [outgoingRequests, setOutgoingRequests] = useState<FriendRequestRecord[]>([]);
  const [friends, setFriends] = useState<Array<{ requestId: string; runner: PublicRunner }>>([]);
  const [activeParty, setActiveParty] = useState<PartyRoomRecord | null>(null);
  const [partyMembers, setPartyMembers] = useState<PartyMemberTelemetry[]>([]);
  const [partyMessages, setPartyMessages] = useState<PartyMessageRecord[]>([]);
  const [partyInvites, setPartyInvites] = useState<PartyInviteRecord[]>([]);
  const [activePartyRunId, setActivePartyRunId] = useState<number>(0);

  const [pendingFriendCode, setPendingFriendCode] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const raw = new URLSearchParams(window.location.search).get('friend');
    const norm = raw ? normalizeCodeInput(raw) : '';
    return norm.length >= 6 ? norm : null;
  });
  const [pendingPartyCode, setPendingPartyCode] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const raw = new URLSearchParams(window.location.search).get('party');
    const norm = raw ? normalizeCodeInput(raw).slice(0, 6) : '';
    return norm.length === 6 ? norm : null;
  });

  const lastLaunchedRunRef = useRef<number>(0);

  // Story cutscene state
  const [cutsceneTitle, setCutsceneTitle] = useState('Aetheria');
  const [dialogueQueue, setDialogueQueue] = useState<DialogueLine[]>([]);
  const [afterDialogueScreen, setAfterDialogueScreen] = useState<GameScreen>('PLAYING');
  const [lastSummary, setLastSummary] = useState<StageRunSummary | null>(null);
  const [newlyUnlockedAchs, setNewlyUnlockedAchs] = useState<string[]>([]);
  const [securityNotice, setSecurityNotice] = useState<string | null>(null);
  const stageClearValidator = useMemo(() => new AntiCheatMonitor(() => undefined), []);

  // Firebase Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setAuthUser(user);
      setAccountError(null);
      if (!user) {
        setAccount(null);
        setCloudReady(false);
        setActiveParty(null);
        setPartyMembers([]);
        setPartyMessages([]);
        setFriends([]);
        return;
      }

      setAccountLoading(true);
      try {
        const local = loadSave();
        const ensured = await ensureUserAccount(user, local);
        setAccount(ensured);
        setSave(ensured.save);
        persistSave(ensured.save);
        upsertSavedRunnerProfile(ensured, detectAuthProvider(user));
        setCloudReady(true);

        const params = new URLSearchParams(window.location.search);
        if (params.get('friend') || params.get('party')) {
          setScreen('SOCIAL_PARTY');
        }
      } catch (err) {
        setAccountError(
          err instanceof Error ? err.message : 'Failed to load player account.'
        );
      } finally {
        setAccountLoading(false);
      }
    });
    return () => unsub();
  }, []);

  // Attach real-time Firestore listeners once authenticated & account ready
  useEffect(() => {
    if (!account) return;
    const unsubFriends = subscribeFriendships(account.uid, ({ incoming, outgoing, friends: fl }) => {
      setIncomingRequests(incoming);
      setOutgoingRequests(outgoing);
      setFriends(fl);
    });
    const unsubParty = subscribeMyActiveParties(account.uid, (party) => {
      setActiveParty(party);
      if (!party) {
        setPartyMembers([]);
        setPartyMessages([]);
        setActivePartyRunId(0);
      }
    });
    const unsubInvites = subscribeIncomingPartyInvites(account.uid, setPartyInvites);
    return () => {
      unsubFriends();
      unsubParty();
      unsubInvites();
    };
  }, [account]);

  // Subscribe to party members & messages when in an active party
  const memberKey = activeParty?.memberUids.join(',') || '';
  useEffect(() => {
    if (!account || !activeParty) return;
    const unsub = subscribePartyDetails(
      activeParty.partyCode,
      account.uid,
      activeParty.memberUids,
      setPartyMembers,
      setPartyMessages
    );
    return () => unsub();
  }, [account, activeParty?.partyCode, memberKey]);

  // Auto-launch synced Party Runs when leader triggers runId
  useEffect(() => {
    if (!activeParty || !account) return;
    if (activeParty.status === 'playing' && activeParty.runId > lastLaunchedRunRef.current) {
      lastLaunchedRunRef.current = activeParty.runId;
      sound.uiClick();
      setActivePartyRunId(activeParty.runId);
      setIsSpeedRace(false);
      setRaceGhost(null);
      setPaused(false);
      setLastSummary(null);
      setNewlyUnlockedAchs([]);

      if (activeParty.stageId === 'open_world') {
        setScreen('OPEN_WORLD_3D');
        void updateMyPartyMemberState(activeParty.partyCode, account.uid, {
          x: 0,
          y: 1.6,
          z: 4,
          hp: 4 + (save.skills.surv_hearts || 0),
          shards: 0,
          finished: false,
          finishTimeMs: 0,
        });
        return;
      }

      const partyStage = STAGES.find((s) => s.id === activeParty.stageId) || STAGES[0];
      setActiveStage(partyStage);
      setScreen('PLAYING');
      void updateMyPartyMemberState(activeParty.partyCode, account.uid, {
        x: partyStage.spawn.x,
        y: partyStage.spawn.y,
        z: 0,
        hp: 4 + (save.skills.surv_hearts || 0),
        shards: 0,
        finished: false,
        finishTimeMs: 0,
      });
    }
  }, [activeParty, account, save.skills.surv_hearts]);

  // Unlock Web Audio on first user interaction
  useEffect(() => {
    const unlockAudio = () => sound.unlock();
    window.addEventListener('pointerdown', unlockAudio, { once: true });
    window.addEventListener('keydown', unlockAudio, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlockAudio);
      window.removeEventListener('keydown', unlockAudio);
    };
  }, []);

  useEffect(() => {
    sound.setMuted(save.settings.muted);
    sound.setMusicMuted(Boolean(save.settings.musicMuted));
    persistSave(save);
  }, [save]);

  // Debounced cloud sync whenever save, activeParty, or account updates
  useEffect(() => {
    if (!cloudReady || !account) return;
    const partyCode = activeParty?.partyCode || '';
    const statusText = partyCode
      ? screen === 'OPEN_WORLD_3D'
        ? `Party Co-op · 3D Open World`
        : screen === 'PLAYING'
          ? `Party Run · ${activeStage.name}`
          : `In Party ${partyCode}`
      : screen === 'OPEN_WORLD_3D'
        ? 'Roam 3D Open World'
        : screen === 'PLAYING'
          ? `Exploring ${activeStage.name}`
          : 'Online in Aetheria';

    const timer = window.setTimeout(() => {
      void syncCloudSave(
        account.uid,
        account.displayName,
        account.friendCode,
        account.role,
        save,
        partyCode,
        statusText
      );
    }, 650);

    return () => window.clearTimeout(timer);
  }, [save, cloudReady, account, activeParty?.partyCode, screen, activeStage.name]);

  useEffect(() => {
    const flushSave = () => persistSave(save);
    window.addEventListener('beforeunload', flushSave);
    return () => window.removeEventListener('beforeunload', flushSave);
  }, [save]);

  // Adaptive music routing based on active screen & world/boss
  useEffect(() => {
    let track: MusicTrack = 'title';
    if (screen === 'STORY_CUTSCENE') {
      track = 'cutscene';
    } else if (screen === 'OPEN_WORLD_3D') {
      track = 'world_1';
    } else if (screen === 'PLAYING') {
      if (activeStage.type === 'BOSS') {
        track = 'boss';
      } else {
        track = `world_${activeStage.worldId}` as MusicTrack;
      }
    } else if (screen === 'STAGE_CLEAR') {
      track = 'victory';
    } else if (screen === 'GAME_OVER') {
      track = 'none';
    } else if (screen === 'PAUSED') {
      track = 'cutscene';
    }
    sound.playMusic(track);
  }, [screen, activeStage]);

  const getNextCampaignStage = useCallback((): StageDef => {
    const next = STAGES.find(
      (s) => s.type !== 'SECRET' && !save.completedStages[s.id]
    );
    return next || STAGES[0];
  }, [save.completedStages]);

  const getNextPlayableStage = useCallback(
    (current: StageDef): StageDef | null => {
      if (isSpeedRace) {
        const raceStages = STAGES.filter((s) => s.type === 'MAIN');
        const idx = raceStages.findIndex((s) => s.id === current.id);
        return idx >= 0 && idx + 1 < raceStages.length ? raceStages[idx + 1] : null;
      }

      const idx = STAGES.findIndex((s) => s.id === current.id);
      if (idx < 0) return null;

      for (let i = idx + 1; i < STAGES.length; i++) {
        const candidate = STAGES[i];
        if (candidate.type === 'SECRET') {
          if (save.collectedKeys.length >= (candidate.unlockKeysRequired || 1)) {
            return candidate;
          }
          continue;
        }

        const worldUnlocked =
          candidate.worldId === 1 ||
          Boolean(save.completedStages[`w${candidate.worldId - 1}_boss`]);
        if (!worldUnlocked) continue;

        if (candidate.type === 'MAIN') return candidate;
        if (
          candidate.type === 'BOSS' &&
          Boolean(save.completedStages[`w${candidate.worldId}_main`])
        ) {
          return candidate;
        }
      }
      return null;
    },
    [isSpeedRace, save.collectedKeys.length, save.completedStages]
  );

  const launchStage = useCallback(
    (stage: StageDef, speedRace = false, ghost: GhostRecord | null = null) => {
      sound.uiClick();
      setActiveStage(stage);
      setIsSpeedRace(speedRace);
      setRaceGhost(ghost);
      setPaused(false);
      setLastSummary(null);
      setNewlyUnlockedAchs([]);

      // First-time players get the animated "What Happened to Aetheria" prologue before Stage 1
      if (!speedRace && stage.id === 'w1_main' && !save.prologueSeen) {
        setSave((prev) => ({
          ...prev,
          prologueSeen: true,
          unlockedCutscenes: prev.unlockedCutscenes.includes('prologue')
            ? prev.unlockedCutscenes
            : [...prev.unlockedCutscenes, 'prologue'],
          lastSavedAt: new Date().toISOString(),
        }));
        setCutsceneTitle('What Happened to Aetheria');
        setDialogueQueue(PROLOGUE_SCENES);
        setAfterDialogueScreen('PLAYING');
        setScreen('STORY_CUTSCENE');
        return;
      }

      const hasCleared = Boolean(save.completedStages[stage.id]);
      if (!speedRace && !hasCleared && stage.introDialogue && stage.introDialogue.length > 0) {
        const introId = `${stage.id}:intro`;
        setSave((prev) => ({
          ...prev,
          unlockedCutscenes: prev.unlockedCutscenes.includes(introId)
            ? prev.unlockedCutscenes
            : [...prev.unlockedCutscenes, introId],
          lastSavedAt: new Date().toISOString(),
        }));
        setCutsceneTitle(stage.name);
        setDialogueQueue(stage.introDialogue);
        setAfterDialogueScreen('PLAYING');
        setScreen('STORY_CUTSCENE');
      } else {
        setScreen('PLAYING');
      }
    },
    [save.completedStages, save.prologueSeen]
  );

  const watchPrologue = useCallback(() => {
    sound.uiClick();
    setSave((prev) => ({
      ...prev,
      prologueSeen: true,
      unlockedCutscenes: prev.unlockedCutscenes.includes('prologue')
        ? prev.unlockedCutscenes
        : [...prev.unlockedCutscenes, 'prologue'],
      lastSavedAt: new Date().toISOString(),
    }));
    setCutsceneTitle('What Happened to Aetheria');
    setDialogueQueue(PROLOGUE_SCENES);
    setAfterDialogueScreen('TITLE_MENU');
    setScreen('STORY_CUTSCENE');
  }, []);

  const handleReplayCutscene = useCallback(
    (title: string, lines: DialogueLine[]) => {
      setCutsceneTitle(title);
      setDialogueQueue(lines);
      setAfterDialogueScreen('CODEX');
      setScreen('STORY_CUTSCENE');
    },
    []
  );

  const handleAntiCheatIncident = useCallback(
    (incident: {
      category: AntiCheatCategory;
      severity: AntiCheatSeverity;
      detail: string;
      stageOrZone: string;
      actionTaken: string;
    }) => {
      setSecurityNotice(`Anti-Cheat Shield: ${incident.actionTaken} (${incident.detail})`);
      window.setTimeout(() => {
        setSecurityNotice((cur) => (cur?.includes(incident.detail) ? null : cur));
      }, 5000);
      if (account) {
        void createAntiCheatLog(account.uid, account.displayName, incident);
      }
    },
    [account]
  );

  const handleStageClear = useCallback(
    (rawSummary: StageRunSummary, recordedGhost: GhostRecord) => {
      const checked = stageClearValidator.validateStageSummary(activeStage, rawSummary);
      const summary = checked.sanitized;
      if (!checked.valid && checked.reason) {
        handleAntiCheatIncident({
          category: 'stat_overflow',
          severity: 'high',
          detail: checked.reason,
          stageOrZone: activeStage.name,
          actionTaken: 'Clamped stage rewards to verified physical bounds',
        });
      }

      setLastSummary(summary);

      setSave((prev) => {
        const next: PlayerSave = {
          ...prev,
          completedStages: { ...prev.completedStages },
          restoredWorlds: [...prev.restoredWorlds],
          collectedKeys: [...prev.collectedKeys],
          collectedMemories: [...prev.collectedMemories],
          unlockedAchievements: [...prev.unlockedAchievements],
          missionProgress: { ...prev.missionProgress },
          ghosts: { ...prev.ghosts },
        };

        // Award shards & XP (including Co-op Party Synergy bonus when playing with teammates!)
        const partyBonusShards =
          activeParty && partyMembers.length > 1 && activePartyRunId > 0 ? 20 : 0;
        next.aetherShards += summary.shardsCollected + partyBonusShards;
        next.xp += summary.xpEarned + (partyBonusShards > 0 ? 45 : 0);
        next.level = 1 + Math.floor(next.xp / 250);

        // Save stage best record
        const existing = next.completedStages[summary.stageId];
        next.completedStages[summary.stageId] = {
          bestTimeMs: existing ? Math.min(existing.bestTimeMs, summary.timeMs) : summary.timeMs,
          shardsCollected: existing
            ? Math.max(existing.shardsCollected, summary.shardsCollected)
            : summary.shardsCollected,
          noDamage: Boolean(existing?.noDamage || summary.damageTaken === 0),
          clearedAt: new Date().toISOString(),
        };

        // Save personal best ghost
        if (!next.ghosts[summary.stageId] || summary.timeMs < next.ghosts[summary.stageId].timeMs) {
          next.ghosts[summary.stageId] = recordedGhost;
        }

        // World restored check
        if (summary.worldJustRestored && !next.restoredWorlds.includes(summary.worldId)) {
          next.restoredWorlds.push(summary.worldId);
        }

        // Collect keys & memories uniquely
        for (const k of summary.keysFound) {
          if (!next.collectedKeys.includes(k)) next.collectedKeys.push(k);
        }
        for (const m of summary.memoriesFound) {
          if (!next.collectedMemories.includes(m)) next.collectedMemories.push(m);
        }

        // Mission progress updates
        next.missionProgress.shards_collected =
          (next.missionProgress.shards_collected || 0) + summary.shardsCollected;
        next.missionProgress.enemies_defeated =
          (next.missionProgress.enemies_defeated || 0) + summary.enemiesDefeated;
        next.missionProgress.stages_cleared =
          (next.missionProgress.stages_cleared || 0) + 1;
        next.missionProgress.keys_found =
          (next.missionProgress.keys_found || 0) + summary.keysFound.length;
        if (activeStage.type === 'BOSS') {
          next.missionProgress.bosses_defeated =
            (next.missionProgress.bosses_defeated || 0) + 1;
        }
        if (summary.damageTaken === 0) {
          next.missionProgress.no_damage_clears =
            (next.missionProgress.no_damage_clears || 0) + 1;
        }

        // Achievement checks
        const unlockedNow: string[] = [];
        const tryUnlock = (achId: string, cond: boolean) => {
          if (cond && !next.unlockedAchievements.includes(achId)) {
            const def = ACHIEVEMENTS.find((a) => a.id === achId);
            if (def) {
              next.unlockedAchievements.push(achId);
              next.achievementPoints += def.points;
              next.starTokens += def.rewardTokens;
              unlockedNow.push(def.title);
            }
          }
        };

        tryUnlock('ach_first_step', Object.keys(next.completedStages).length >= 1);
        tryUnlock('ach_valley_restored', next.restoredWorlds.includes(1));
        tryUnlock('ach_key_hunter', next.collectedKeys.length >= 3);
        tryUnlock('ach_speed_demon', summary.timeMs <= summary.parTimeMs);
        tryUnlock('ach_lore_keeper', next.collectedMemories.length >= 3);
        tryUnlock('ach_new_horizon', summary.stageId === 'w5_boss');

        // Persist unlocked cutscenes for this stage
        const cutsceneSet = new Set(prev.unlockedCutscenes);
        if (activeStage.introDialogue?.length) cutsceneSet.add(`${summary.stageId}:intro`);
        if (activeStage.outroDialogue?.length) cutsceneSet.add(`${summary.stageId}:outro`);
        next.unlockedCutscenes = Array.from(cutsceneSet);
        next.lastSavedAt = new Date().toISOString();

        setNewlyUnlockedAchs(unlockedNow);
        return next;
      });

      if (!isSpeedRace && activeStage.outroDialogue && activeStage.outroDialogue.length > 0) {
        setCutsceneTitle(activeStage.name);
        setDialogueQueue(activeStage.outroDialogue);
        setAfterDialogueScreen('STAGE_CLEAR');
        setScreen('STORY_CUTSCENE');
      } else {
        setScreen('STAGE_CLEAR');
      }
    },
    [activeStage, isSpeedRace, stageClearValidator, handleAntiCheatIncident, activeParty, partyMembers.length, activePartyRunId]
  );

  const handleUpgradeSkill = (skillId: string) => {
    const node = SKILL_TREE.find((s) => s.id === skillId);
    if (!node) return;
    setSave((prev) => {
      const cur = prev.skills[skillId] || 0;
      if (cur >= node.maxLevel) return prev;
      const cost = node.costs[cur];
      if (prev.aetherShards < cost) return prev;
      sound.rareCollectible();
      return {
        ...prev,
        aetherShards: prev.aetherShards - cost,
        skills: { ...prev.skills, [skillId]: cur + 1 },
      };
    });
  };

  const handleOutfitAction = (outfitId: string) => {
    const outfit = OUTFITS.find((o) => o.id === outfitId);
    if (!outfit) return;
    setSave((prev) => {
      if (prev.unlockedOutfits.includes(outfitId)) {
        sound.uiClick();
        return { ...prev, selectedOutfit: outfitId };
      }
      if (prev.starTokens < outfit.costStarTokens) return prev;
      sound.rareCollectible();
      return {
        ...prev,
        starTokens: prev.starTokens - outfit.costStarTokens,
        unlockedOutfits: [...prev.unlockedOutfits, outfitId],
        selectedOutfit: outfitId,
      };
    });
  };

  const handleClaimMission = (missionId: string) => {
    const m = MISSIONS.find((x) => x.id === missionId);
    if (!m) return;
    setSave((prev) => {
      if (prev.claimedMissions.includes(missionId)) return prev;
      if ((prev.missionProgress[m.metric] || 0) < m.target) return prev;
      sound.rareCollectible();
      return {
        ...prev,
        aetherShards: prev.aetherShards + m.rewardShards,
        starTokens: prev.starTokens + m.rewardTokens,
        claimedMissions: [...prev.claimedMissions, missionId],
      };
    });
  };

  const inPartyPlay = Boolean(activeParty && activePartyRunId > 0);
  const effectiveRenderMode =
    inPartyPlay && activeParty ? activeParty.renderMode : save.settings.renderMode;
  const socialAlerts = incomingRequests.length + partyInvites.length;

  const handlePublishPartyTelemetry = useCallback(
    (telemetry: {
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
    }) => {
      if (!account || !activeParty) return;
      void updateMyPartyMemberState(activeParty.partyCode, account.uid, telemetry);
    },
    [account, activeParty]
  );

  const handleSendQuickEmote = useCallback(
    (emote: string) => {
      if (!account || !activeParty) return;
      sound.uiClick();
      void updateMyPartyMemberState(activeParty.partyCode, account.uid, {
        emote,
        emoteAt: Date.now(),
      });
    },
    [account, activeParty]
  );

  // Mandatory Auth Gate before playing or accessing the game
  if (authUser === undefined || accountLoading) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-6">
        <div className="text-center space-y-2">
          <p className="text-xs font-medium text-amber-400">Project New Horizon: Aetheria</p>
          <p className="text-sm text-slate-300">Connecting your Runner Account...</p>
        </div>
      </div>
    );
  }

  if (!authUser || !account) {
    return (
      <div className="min-h-screen bg-slate-950">
        {accountError && (
          <div className="bg-rose-950 border-b border-rose-800 px-4 py-2.5 text-center text-xs text-rose-200">
            {accountError}
          </div>
        )}
        <AuthGate
          pendingFriendCode={pendingFriendCode}
          pendingPartyCode={pendingPartyCode}
        />
      </div>
    );
  }

  const inGameplay =
    screen === 'OPEN_WORLD_3D' ||
    screen === 'PLAYING' ||
    screen === 'PAUSED' ||
    screen === 'GAME_OVER' ||
    screen === 'STAGE_CLEAR' ||
    screen === 'STORY_CUTSCENE';

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col overflow-x-clip">
      {/* Clean 3-Zone Top Bar Contract (shown in menu/hub views) */}
      {!inGameplay && (
        <header className="sticky top-0 z-30 bg-slate-950/90 backdrop-blur border-b border-slate-800/80">
          <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-3 sm:py-4 flex items-center justify-between gap-3 sm:gap-5">
            <button
              type="button"
              onClick={() => setScreen('TITLE_MENU')}
              className="text-base sm:text-lg font-display font-bold tracking-tight text-white whitespace-nowrap shrink-0 hover:text-amber-300 transition-colors"
            >
              Project New Horizon
            </button>

            <nav className="hidden md:flex items-center gap-4 lg:gap-5 text-sm font-medium text-slate-300">
              <button
                type="button"
                onClick={() => setScreen('OPEN_WORLD_3D')}
                className="inline-flex items-center gap-1.5 text-sky-300 hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                <Compass className="w-3.5 h-3.5" />
                Open World
              </button>
              <button
                type="button"
                onClick={() => setScreen('WORLD_MAP')}
                className={`hover:text-white transition-colors whitespace-nowrap shrink-0 ${
                  screen === 'WORLD_MAP' ? 'text-amber-400 underline underline-offset-8' : ''
                }`}
              >
                World Map
              </button>
              <button
                type="button"
                onClick={() => setScreen('SOCIAL_PARTY')}
                className={`inline-flex items-center gap-1.5 hover:text-white transition-colors whitespace-nowrap shrink-0 ${
                  screen === 'SOCIAL_PARTY' ? 'text-amber-400 underline underline-offset-8' : ''
                }`}
              >
                <span>Party & Friends</span>
                {(socialAlerts > 0 || activeParty) && (
                  <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-amber-500 text-slate-950 font-bold">
                    {socialAlerts > 0 ? socialAlerts : activeParty?.memberUids.length}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setScreen('UPGRADES')}
                className={`hover:text-white transition-colors whitespace-nowrap shrink-0 ${
                  screen === 'UPGRADES' ? 'text-amber-400 underline underline-offset-8' : ''
                }`}
              >
                Upgrades
              </button>
              <button
                type="button"
                onClick={() => setScreen('SPEED_RACE')}
                className={`hover:text-white transition-colors whitespace-nowrap shrink-0 ${
                  screen === 'SPEED_RACE' ? 'text-amber-400 underline underline-offset-8' : ''
                }`}
              >
                Speed Race
              </button>
              <button
                type="button"
                onClick={() => setScreen('CODEX')}
                className={`hover:text-white transition-colors whitespace-nowrap shrink-0 ${
                  screen === 'CODEX' ? 'text-amber-400 underline underline-offset-8' : ''
                }`}
              >
                Codex
              </button>
              <button
                type="button"
                onClick={() => setScreen('HELP_FEEDBACK')}
                className={`hover:text-white transition-colors whitespace-nowrap shrink-0 ${
                  screen === 'HELP_FEEDBACK' ? 'text-amber-400 underline underline-offset-8' : ''
                }`}
              >
                Help
              </button>
              {account.role === 'owner' && (
                <button
                  type="button"
                  onClick={() => setScreen('OWNER_CONSOLE')}
                  className={`inline-flex items-center gap-1.5 hover:text-amber-200 transition-colors whitespace-nowrap shrink-0 ${
                    screen === 'OWNER_CONSOLE'
                      ? 'text-amber-400 underline underline-offset-8'
                      : 'text-amber-300'
                  }`}
                >
                  <Crown className="w-3.5 h-3.5" />
                  Owner
                </button>
              )}
            </nav>

            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() =>
                  setScreen(account.role === 'owner' ? 'OWNER_CONSOLE' : 'UPGRADES')
                }
                className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs font-medium text-slate-200 whitespace-nowrap shrink-0"
                title={`Scanned as ${account.role.toUpperCase()} (${account.displayName} · ${account.friendCode})`}
              >
                {account.role === 'owner' ? (
                  <Crown className="w-3.5 h-3.5 text-amber-400" />
                ) : (
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                )}
                <span className="max-w-[92px] truncate">{account.displayName}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  sound.uiClick();
                  void signOut(auth);
                }}
                title="Sign out or switch account"
                aria-label="Sign out or switch account"
                className="inline-flex items-center justify-center p-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-400 hover:text-white transition-colors shrink-0"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => launchStage(getNextCampaignStage(), false)}
                className="inline-flex items-center gap-2 px-3.5 sm:px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                {Object.keys(save.completedStages).length > 0 ? 'Continue' : 'Play Now'}
              </button>
            </div>
          </div>

          {/* Mobile Nav Row (fits cleanly on 320px+ without horizontal swipe) */}
          <div className="md:hidden flex flex-wrap items-center justify-between gap-1 px-2.5 pb-2.5 text-center text-[11px] font-medium text-slate-300">
            <button
              type="button"
              onClick={() => setScreen('OPEN_WORLD_3D')}
              className="flex-1 min-w-[54px] py-1.5 rounded-lg text-sky-300 hover:text-white whitespace-nowrap"
            >
              3D World
            </button>
            <button
              type="button"
              onClick={() => setScreen('WORLD_MAP')}
              className={`flex-1 min-w-[46px] py-1.5 rounded-lg whitespace-nowrap ${
                screen === 'WORLD_MAP' ? 'text-amber-400 bg-slate-900' : 'hover:text-white'
              }`}
            >
              Map
            </button>
            <button
              type="button"
              onClick={() => setScreen('SOCIAL_PARTY')}
              className={`flex-1 min-w-[50px] py-1.5 rounded-lg whitespace-nowrap ${
                screen === 'SOCIAL_PARTY' ? 'text-amber-400 bg-slate-900' : 'hover:text-white'
              }`}
            >
              Party{socialAlerts > 0 ? ` (${socialAlerts})` : ''}
            </button>
            <button
              type="button"
              onClick={() => setScreen('UPGRADES')}
              className={`flex-1 min-w-[46px] py-1.5 rounded-lg whitespace-nowrap ${
                screen === 'UPGRADES' ? 'text-amber-400 bg-slate-900' : 'hover:text-white'
              }`}
            >
              Shop
            </button>
            <button
              type="button"
              onClick={() => setScreen('HELP_FEEDBACK')}
              className={`flex-1 min-w-[42px] py-1.5 rounded-lg whitespace-nowrap ${
                screen === 'HELP_FEEDBACK' ? 'text-amber-400 bg-slate-900' : 'hover:text-white'
              }`}
            >
              Help
            </button>
            {account.role === 'owner' && (
              <button
                type="button"
                onClick={() => setScreen('OWNER_CONSOLE')}
                className={`flex-1 min-w-[50px] py-1.5 rounded-lg whitespace-nowrap ${
                  screen === 'OWNER_CONSOLE' ? 'text-amber-400 bg-slate-900' : 'text-amber-300'
                }`}
              >
                Owner
              </button>
            )}
          </div>
        </header>
      )}

      {/* Anti-Cheat Shield Alert & Flag Status Strip */}
      {(securityNotice || account.scanSummary.flagged) && (
        <div className="bg-amber-950 border-b border-amber-700/70 px-4 py-2 text-xs text-amber-100 flex items-center justify-center gap-2 text-center">
          <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
          <span>
            {securityNotice ||
              `Account Flagged for Review: ${account.scanSummary.flagReason || 'Contact Owner'}`}
          </span>
        </div>
      )}

      {/* TITLE MENU */}
      {screen === 'TITLE_MENU' && (
        <main className="flex-1">
          <section className="relative overflow-hidden border-b border-slate-800/80">
            <div className="max-w-[1200px] mx-auto px-6 py-12 lg:py-16 grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
              <div className="lg:col-span-6 flex flex-col justify-center space-y-6">
                <p className="text-xs font-medium text-amber-400">
                  Aetheria · Five Worlds · Fifteen Stages
                </p>
                <h1 className="text-4xl sm:text-5xl font-display font-bold text-white tracking-tight leading-[1.08]">
                  Every run makes you faster. Save Aetheria.
                </h1>
                <p className="text-base text-slate-300 leading-relaxed max-w-xl">
                  Guide Kai across floating forests, crystal sanctums, maglev spires, volcanic calderas, and the Void Citadel. Recover all five Aether Cores before Vorax locks the world in stillness.
                </p>

                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => launchStage(getNextCampaignStage(), false)}
                    className="inline-flex items-center gap-2.5 px-6 py-3.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-sm transition-colors whitespace-nowrap shrink-0"
                  >
                    <Play className="w-4 h-4 fill-current" />
                    {Object.keys(save.completedStages).length > 0
                      ? 'Continue Campaign'
                      : 'Start Adventure'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      sound.uiClick();
                      setScreen('OPEN_WORLD_3D');
                    }}
                    className="inline-flex items-center gap-2 px-5 py-3.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-sm transition-colors whitespace-nowrap shrink-0"
                  >
                    <Compass className="w-4 h-4" />
                    Enter 3D Open World
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      sound.uiClick();
                      const nextMode = save.settings.renderMode === '3d' ? '2d' : '3d';
                      setSave((prev) => ({
                        ...prev,
                        settings: { ...prev.settings, renderMode: nextMode },
                      }));
                    }}
                    className={`inline-flex items-center gap-2 px-4 py-3.5 rounded-xl border text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      save.settings.renderMode === '3d'
                        ? 'bg-slate-800 border-sky-400 text-sky-300'
                        : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-200'
                    }`}
                  >
                    <Box className="w-4 h-4" />
                    {save.settings.renderMode === '3d' ? 'Stages: 3D On' : 'Stages: 3D'}
                  </button>
                  <button
                    type="button"
                    onClick={watchPrologue}
                    className="inline-flex items-center gap-2 px-4 py-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 font-medium text-sm transition-colors whitespace-nowrap shrink-0"
                  >
                    <Film className="w-4 h-4" />
                    Story Prologue
                  </button>
                  <button
                    type="button"
                    onClick={() => setScreen('WORLD_MAP')}
                    className="inline-flex items-center gap-2 px-4 py-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-100 font-medium text-sm transition-colors whitespace-nowrap shrink-0"
                  >
                    World Map
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>

                <div className="pt-4 flex flex-wrap items-center gap-4 sm:gap-5 text-xs text-slate-400">
                  <span>
                    Worlds Restored:{' '}
                    <strong className="font-mono tabular-nums text-slate-200">
                      {save.restoredWorlds.length}/5
                    </strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    Aether Shards:{' '}
                    <strong className="font-mono tabular-nums text-sky-300">
                      {save.aetherShards}
                    </strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 text-slate-300">
                    {account.role === 'owner' ? (
                      <>
                        <Crown className="w-3.5 h-3.5 text-amber-400" />
                        <strong className="text-amber-300">Owner Verified</strong>
                      </>
                    ) : (
                      <>
                        <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                        <strong className="text-emerald-300">Player Scanned</strong>
                      </>
                    )}
                  </span>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() =>
                      setSave((prev) => ({
                        ...prev,
                        settings: { ...prev.settings, musicMuted: !prev.settings.musicMuted },
                      }))
                    }
                    className="inline-flex items-center gap-1.5 text-slate-300 hover:text-white transition-colors"
                  >
                    {save.settings.musicMuted ? (
                      <VolumeX className="w-3.5 h-3.5 text-slate-400" />
                    ) : (
                      <Volume2 className="w-3.5 h-3.5 text-amber-400" />
                    )}
                    {save.settings.musicMuted ? 'Music Off' : 'Music On'}
                  </button>
                </div>
              </div>

              <div className="lg:col-span-6 relative rounded-2xl overflow-hidden border border-slate-800 bg-slate-900 min-h-[300px]">
                {!heroImgFailed ? (
                  <img
                    src={TITLE_HERO_IMAGE}
                    alt="Kai leaping across mossy viaducts toward an Aether Core monolith"
                    referrerPolicy="no-referrer"
                    onError={() => setHeroImgFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full bg-gradient-to-br from-emerald-950 via-slate-900 to-amber-950 flex items-center justify-center p-8 text-center">
                    <p className="font-display text-2xl font-bold text-amber-200">
                      Project New Horizon: Aetheria
                    </p>
                  </div>
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-transparent to-transparent pointer-events-none" />
                <div className="absolute bottom-4 left-5 right-5 flex items-center justify-between text-xs text-slate-200">
                  <span>Verdant Valley Viaduct</span>
                  <span className="font-mono text-amber-300">Act 1: The Beginning</span>
                </div>
              </div>
            </div>
          </section>

          {/* 4-Column Signature Abilities Strip */}
          <section className="max-w-[1200px] mx-auto px-6 py-10">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-1.5">
                <p className="text-xs font-mono text-amber-400">Shift / K</p>
                <h2 className="text-base font-display font-semibold text-white">
                  Velocity Dash
                </h2>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Burst forward through hazards and shatter cracked barriers while preserving momentum.
                </p>
              </div>
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-1.5">
                <p className="text-xs font-mono text-emerald-400">Space (x2 / Hold)</p>
                <h2 className="text-base font-display font-semibold text-white">
                  Aether Jump & Air Boost
                </h2>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Chain double jumps and hold midair to activate Aether glide thrusters over wide chasms.
                </p>
              </div>
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-1.5">
                <p className="text-xs font-mono text-sky-400">X / J</p>
                <h2 className="text-base font-display font-semibold text-white">
                  Energy Spin
                </h2>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Strike corrupted sentinels, bounce off aerial foes, and deflect incoming bolts back at bosses.
                </p>
              </div>
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-1.5">
                <p className="text-xs font-mono text-purple-400">Z / L (At 100%)</p>
                <h2 className="text-base font-display font-semibold text-white">
                  Aether Surge
                </h2>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Unleash a radial shockwave and enter Overdrive for peak speed and rapid dash recharge.
                </p>
              </div>
            </div>
          </section>
        </main>
      )}

      {screen === 'WORLD_MAP' && (
        <main className="flex-1">
          <WorldMapView
            save={save}
            onStartStage={(stage, speed) => launchStage(stage, Boolean(speed), null)}
            onOpenWorld3D={() => {
              sound.uiClick();
              setScreen('OPEN_WORLD_3D');
            }}
            onClaimMission={handleClaimMission}
            onChangeRenderMode={(mode) => {
              sound.uiClick();
              setSave((prev) => ({
                ...prev,
                settings: { ...prev.settings, renderMode: mode },
              }));
            }}
          />
        </main>
      )}

      {screen === 'UPGRADES' && (
        <main className="flex-1">
          <UpgradesView
            save={save}
            displayName={account.displayName}
            accountEmail={account.email}
            accountRole={account.role}
            friendCode={account.friendCode}
            onSignOut={() => void signOut(auth)}
            onUpgradeSkill={handleUpgradeSkill}
            onUnlockOrSelectOutfit={handleOutfitAction}
            onUpdateSettings={(patch) =>
              setSave((prev) => ({
                ...prev,
                settings: { ...prev.settings, ...patch },
                lastSavedAt: new Date().toISOString(),
              }))
            }
            onManualSave={() => {
              const updated = { ...save, lastSavedAt: new Date().toISOString() };
              persistSave(updated);
              setSave(updated);
              void syncCloudSave(
                account.uid,
                account.displayName,
                account.friendCode,
                account.role,
                updated,
                activeParty?.partyCode || '',
                'Cloud Saved'
              );
            }}
            onImportSave={(imported) => {
              persistSave(imported);
              setSave(imported);
            }}
            onResetProgress={() => {
              sound.uiClick();
              setSave(resetSave());
            }}
          />
        </main>
      )}

      {screen === 'SPEED_RACE' && (
        <main className="flex-1">
          <SpeedRaceView
            save={save}
            onStartRace={(stage, ghost) => launchStage(stage, true, ghost)}
          />
        </main>
      )}

      {screen === 'SOCIAL_PARTY' && (
        <main className="flex-1">
          <SocialPartyView
            uid={account.uid}
            displayName={account.displayName}
            friendCode={account.friendCode}
            save={save}
            incomingRequests={incomingRequests}
            outgoingRequests={outgoingRequests}
            friends={friends}
            activeParty={activeParty}
            partyMembers={partyMembers}
            partyMessages={partyMessages}
            partyInvites={partyInvites}
            initialFriendCode={pendingFriendCode}
            initialPartyCode={pendingPartyCode}
            onDisplayNameChanged={(newName) =>
              setAccount((prev) => (prev ? { ...prev, displayName: newName } : prev))
            }
            onClearPendingUrlCodes={() => {
              setPendingFriendCode(null);
              setPendingPartyCode(null);
              if (window.location.search) {
                window.history.replaceState({}, '', window.location.pathname);
              }
            }}
          />
        </main>
      )}

      {screen === 'CODEX' && (
        <main className="flex-1">
          <CodexView save={save} onReplayCutscene={handleReplayCutscene} />
        </main>
      )}

      {screen === 'HELP_FEEDBACK' && (
        <main className="flex-1">
          <HelpFeedbackView uid={account.uid} displayName={account.displayName} />
        </main>
      )}

      {screen === 'OWNER_CONSOLE' && account.role === 'owner' && (
        <main className="flex-1">
          <OwnerSecurityView
            ownerUid={account.uid}
            ownerName={account.displayName}
            ownerEmail={account.email}
            scanSummary={account.scanSummary}
          />
        </main>
      )}

      {screen === 'OPEN_WORLD_3D' && (
        <main className="flex-1 flex flex-col justify-center">
          <OpenWorld3DView
            save={save}
            displayName={account.displayName}
            accountRole={account.role}
            myUid={account.uid}
            partyMembers={inPartyPlay ? partyMembers : undefined}
            onPublishPartyState={inPartyPlay ? handlePublishPartyTelemetry : undefined}
            onCollectReward={(shardsDelta, keyId, xpDelta) => {
              setSave((prev) => {
                const nextXp = prev.xp + (xpDelta || 0);
                const nextKeys =
                  keyId && !prev.collectedKeys.includes(keyId)
                    ? [...prev.collectedKeys, keyId]
                    : prev.collectedKeys;
                return {
                  ...prev,
                  aetherShards: prev.aetherShards + shardsDelta,
                  xp: nextXp,
                  level: 1 + Math.floor(nextXp / 250),
                  collectedKeys: nextKeys,
                  lastSavedAt: new Date().toISOString(),
                };
              });
            }}
            onEnterBiomeStage={(stageId) => {
              const found = STAGES.find((s) => s.id === stageId) || STAGES[0];
              launchStage(found, false, null);
            }}
            onExitOpenWorld={() => {
              setActivePartyRunId(0);
              setScreen(activeParty ? 'SOCIAL_PARTY' : 'WORLD_MAP');
            }}
            onToggleMute={() =>
              setSave((prev) => ({
                ...prev,
                settings: { ...prev.settings, muted: !prev.settings.muted },
              }))
            }
            onAntiCheatIncident={handleAntiCheatIncident}
          />
        </main>
      )}

      {/* ACTIVE GAMEPLAY CANVAS (2D Classic or Three.js 3D Mode) */}
      {(screen === 'PLAYING' || screen === 'PAUSED') && (
        <main className="flex-1 flex flex-col justify-center relative">
          <div className="max-w-[1160px] w-full mx-auto px-3 sm:px-6 pt-2 sm:pt-3 flex items-center justify-between gap-2 text-xs text-slate-400">
            <span className="truncate min-w-0">
              World {activeStage.worldId} · {activeStage.name}
              {isSpeedRace && raceGhost ? ` · Racing ${raceGhost.runnerName}` : ''}
              {inPartyPlay && activeParty ? ` · Party ${activeParty.partyCode}` : ''}
            </span>
            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => {
                  sound.uiClick();
                  setSave((prev) => ({
                    ...prev,
                    settings: {
                      ...prev.settings,
                      renderMode: prev.settings.renderMode === '3d' ? '2d' : '3d',
                    },
                  }));
                }}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  effectiveRenderMode === '3d'
                    ? 'bg-sky-500 text-slate-950'
                    : 'bg-slate-800 hover:bg-slate-700 text-sky-300'
                }`}
              >
                <Box className="w-3.5 h-3.5" />
                {effectiveRenderMode === '3d' ? '3D Mode' : 'Play in 3D'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setPaused(false);
                  setActivePartyRunId(0);
                  setScreen(activeParty ? 'SOCIAL_PARTY' : 'WORLD_MAP');
                }}
                className="hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                {activeParty ? 'Return to Party' : 'Exit to World Map'}
              </button>
            </div>
          </div>

          {effectiveRenderMode === '3d' ? (
            <Game3DCanvas
              stage={activeStage}
              save={save}
              isSpeedRace={isSpeedRace}
              raceGhost={raceGhost}
              myUid={account.uid}
              partyMembers={inPartyPlay ? partyMembers : undefined}
              partyMutator={inPartyPlay && activeParty ? activeParty.mutator : 'none'}
              onPublishPartyState={inPartyPlay ? handlePublishPartyTelemetry : undefined}
              onSendPartyEmote={inPartyPlay ? handleSendQuickEmote : undefined}
              paused={paused}
              onTogglePause={() => setPaused((p) => !p)}
              onToggleMute={() =>
                setSave((prev) => ({
                  ...prev,
                  settings: { ...prev.settings, muted: !prev.settings.muted },
                }))
              }
              onSwitchTo2D={() =>
                setSave((prev) => ({
                  ...prev,
                  settings: { ...prev.settings, renderMode: '2d' },
                }))
              }
              onStageClear={handleStageClear}
              onGameOver={() => setScreen('GAME_OVER')}
              onAntiCheatIncident={handleAntiCheatIncident}
            />
          ) : (
            <GameCanvas
              stage={activeStage}
              save={save}
              isSpeedRace={isSpeedRace}
              raceGhost={raceGhost}
              myUid={account.uid}
              partyMembers={inPartyPlay ? partyMembers : undefined}
              partyMutator={inPartyPlay && activeParty ? activeParty.mutator : 'none'}
              onPublishPartyState={inPartyPlay ? handlePublishPartyTelemetry : undefined}
              onSendPartyEmote={inPartyPlay ? handleSendQuickEmote : undefined}
              paused={paused}
              onTogglePause={() => setPaused((p) => !p)}
              onToggleMute={() =>
                setSave((prev) => ({
                  ...prev,
                  settings: { ...prev.settings, muted: !prev.settings.muted },
                }))
              }
              onStageClear={handleStageClear}
              onGameOver={() => setScreen('GAME_OVER')}
              onAntiCheatIncident={handleAntiCheatIncident}
            />
          )}

          {paused && (
            <div className="fixed inset-0 z-40 bg-slate-950/90 flex items-center justify-center p-6">
              <div className="w-full max-w-sm bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-5 text-center">
                <div>
                  <p className="text-xs text-slate-400">{activeStage.name}</p>
                  <h2 className="text-2xl font-display font-bold text-white">Game Paused</h2>
                </div>
                <div className="space-y-2.5">
                  <button
                    type="button"
                    onClick={() => setPaused(false)}
                    className="w-full py-2.5 px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-sm"
                  >
                    Resume
                  </button>
                  <button
                    type="button"
                    onClick={() => launchStage(activeStage, isSpeedRace, raceGhost)}
                    className="w-full py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 font-medium text-sm"
                  >
                    Restart Stage
                  </button>
                  {activeParty && (
                    <button
                      type="button"
                      onClick={() => {
                        setPaused(false);
                        setActivePartyRunId(0);
                        setScreen('SOCIAL_PARTY');
                      }}
                      className="w-full py-2.5 px-4 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-sm"
                    >
                      Return to Party Lobby
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setPaused(false);
                      setActivePartyRunId(0);
                      setScreen('WORLD_MAP');
                    }}
                    className="w-full py-2.5 px-4 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-300 font-medium text-sm"
                  >
                    Return to World Map
                  </button>
                </div>
              </div>
            </div>
          )}
        </main>
      )}

      {/* ANIMATED STORY CUTSCENE */}
      {screen === 'STORY_CUTSCENE' && dialogueQueue.length > 0 && (
        <CinematicCutscene
          title={cutsceneTitle}
          lines={dialogueQueue}
          musicMuted={Boolean(save.settings.musicMuted)}
          onToggleMusic={() =>
            setSave((prev) => ({
              ...prev,
              settings: { ...prev.settings, musicMuted: !prev.settings.musicMuted },
            }))
          }
          onComplete={() => setScreen(afterDialogueScreen)}
        />
      )}

      {/* STAGE CLEAR & ACT 5 FINAL DECISION */}
      {screen === 'STAGE_CLEAR' && lastSummary && (
        <main className="flex-1 flex items-center justify-center p-6">
          <div className="w-full max-w-xl bg-slate-900 border border-slate-800 rounded-2xl p-6 sm:p-8 space-y-6">
            <div className="space-y-1">
              <p className="text-xs font-medium text-emerald-400">
                {lastSummary.worldJustRestored
                  ? 'World Aether Core Restored'
                  : lastSummary.isNewRecord
                    ? 'New Personal Best Time'
                    : 'Stage Complete'}
              </p>
              <h2 className="text-3xl font-display font-bold text-white">
                {lastSummary.stageName}
              </h2>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 py-4 border-y border-slate-800">
              <div>
                <p className="text-xs text-slate-400">Clear Time</p>
                <p className="text-lg font-mono tabular-nums font-semibold text-white">
                  {(lastSummary.timeMs / 1000).toFixed(2)}s
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-400">Shards</p>
                <p className="text-lg font-mono tabular-nums font-semibold text-sky-300">
                  +{lastSummary.shardsCollected}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-400">XP Earned</p>
                <p className="text-lg font-mono tabular-nums font-semibold text-emerald-300">
                  +{lastSummary.xpEarned}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-400">Damage Taken</p>
                <p className="text-lg font-mono tabular-nums font-semibold text-slate-200">
                  {lastSummary.damageTaken}
                </p>
              </div>
            </div>

            {newlyUnlockedAchs.length > 0 && (
              <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-xl px-4 py-3 text-xs text-emerald-200">
                Achievement Unlocked: <strong>{newlyUnlockedAchs.join(', ')}</strong>
              </div>
            )}

            {/* Act 5 Final Decision after defeating Vorax */}
            {lastSummary.isFinalBoss && !save.finalChoice && (
              <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 space-y-3">
                <p className="text-xs font-medium text-amber-400">
                  Act 5: The Final Decision
                </p>
                <p className="text-sm text-slate-300">
                  Vorax kneels before the Nexus. How will Kai restore the five Aether Cores?
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() =>
                      setSave((prev) => ({ ...prev, finalChoice: 'restore_balance' }))
                    }
                    className="p-3 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-left space-y-1"
                  >
                    <p className="text-xs font-semibold text-emerald-300">
                      Restore Living Balance
                    </p>
                    <p className="text-xs text-slate-300">
                      Return the Cores freely to each region and rebuild Aetheria together.
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setSave((prev) => ({ ...prev, finalChoice: 'seal_cores' }))
                    }
                    className="p-3 rounded-xl bg-purple-600/20 hover:bg-purple-600/30 border border-purple-500/40 text-left space-y-1"
                  >
                    <p className="text-xs font-semibold text-purple-300">
                      Seal the Nexus
                    </p>
                    <p className="text-xs text-slate-300">
                      Bind the Cores with Kai’s own spark so no entity can corrupt them again.
                    </p>
                  </button>
                </div>
              </div>
            )}

            {lastSummary.isFinalBoss && save.finalChoice && (
              <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 text-sm text-slate-200">
                {save.finalChoice === 'restore_balance'
                  ? 'You released the five Cores back into the winds of Aetheria. Even Vorax watches in quiet wonder as the Void Citadel begins to bloom.'
                  : 'You anchored the five Cores inside the Nexus, standing as Aetheria’s new protector alongside Mira, Rook, and Nyx.'}
              </div>
            )}

            {inPartyPlay && partyMembers.length > 0 && (
              <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-amber-300">
                    Squad Results {partyMembers.length > 1 ? '(+20 Co-op Bonus Shards)' : ''}
                  </span>
                  <span className="text-slate-400">Party {activeParty?.partyCode}</span>
                </div>
                <div className="space-y-1.5 text-xs">
                  {partyMembers.map((m) => (
                    <div key={m.uid} className="flex items-center justify-between text-slate-200">
                      <span className="font-medium truncate">
                        {m.displayName} {m.uid === account.uid ? '(You)' : ''}
                      </span>
                      <span className="font-mono tabular-nums text-slate-300">
                        {m.finished ? `${(m.finishTimeMs / 1000).toFixed(2)}s` : `${m.shards} shards · Racing`}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {(() => {
              const nextStage = getNextPlayableStage(activeStage);
              return (
                <div className="space-y-3 pt-2">
                  {nextStage && (
                    <p className="text-xs text-slate-400">
                      Up Next: <span className="text-slate-200 font-medium">{nextStage.name}</span>
                    </p>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => launchStage(activeStage, isSpeedRace, raceGhost)}
                        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 text-sm font-medium whitespace-nowrap shrink-0"
                      >
                        <RotateCcw className="w-4 h-4" />
                        Play Again
                      </button>
                      <button
                        type="button"
                        onClick={() => setScreen('UPGRADES')}
                        className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-sky-300 text-sm font-medium whitespace-nowrap shrink-0"
                      >
                        Upgrades
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5">
                      {activeParty && (
                        <button
                          type="button"
                          onClick={async () => {
                            if (activeParty.leaderUid === account.uid) {
                              await updatePartyConfig(activeParty.partyCode, { status: 'lobby' });
                            }
                            setActivePartyRunId(0);
                            setScreen('SOCIAL_PARTY');
                          }}
                          className="px-4 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-sm font-semibold whitespace-nowrap shrink-0"
                        >
                          Party Lobby
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setActivePartyRunId(0);
                          setScreen('WORLD_MAP');
                        }}
                        className={`px-4 py-2.5 rounded-xl text-sm font-medium whitespace-nowrap shrink-0 ${
                          nextStage
                            ? 'bg-slate-800 hover:bg-slate-700 text-slate-200'
                            : 'bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold'
                        }`}
                      >
                        World Map
                      </button>
                      {nextStage && (
                        <button
                          type="button"
                          onClick={() =>
                            launchStage(
                              nextStage,
                              isSpeedRace,
                              isSpeedRace ? getChampionGhost(nextStage) : null
                            )
                          }
                          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-sm font-semibold whitespace-nowrap shrink-0"
                        >
                          Next Level
                          <ArrowRight className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>
        </main>
      )}

      {/* GAME OVER */}
      {screen === 'GAME_OVER' && (
        <main className="flex-1 flex items-center justify-center p-6">
          <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl p-7 text-center space-y-5">
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-rose-400">{activeStage.name}</p>
              <h2 className="text-3xl font-display font-bold text-white">Kai Fell in Battle</h2>
              <p className="text-sm text-slate-400">
                Every run sharpens your timing. Upgrade Kai’s Vitality or jump straight back in.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row gap-3 pt-2">
              <button
                type="button"
                onClick={() => launchStage(activeStage, isSpeedRace, raceGhost)}
                className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-sm font-semibold"
              >
                <RotateCcw className="w-4 h-4" />
                Try Again
              </button>
              {activeParty && (
                <button
                  type="button"
                  onClick={() => {
                    setActivePartyRunId(0);
                    setScreen('SOCIAL_PARTY');
                  }}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-sm font-semibold"
                >
                  Party Lobby
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setActivePartyRunId(0);
                  setScreen('WORLD_MAP');
                }}
                className="flex-1 py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 text-sm font-medium"
              >
                World Map
              </button>
            </div>
          </div>
        </main>
      )}
    </div>
  );
}
