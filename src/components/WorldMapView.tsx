import React, { useState } from 'react';
import { Box, Check, Compass, Lock, Play, Trophy } from 'lucide-react';
import { MISSIONS } from '../game/progression';
import { PlayerSave, RenderMode, StageDef, WorldId } from '../game/types';
import { getWorldStages, WORLD_THEMES } from '../game/worldData';

interface WorldMapViewProps {
  save: PlayerSave;
  onStartStage: (stage: StageDef, speedRace?: boolean) => void;
  onOpenWorld3D: () => void;
  onClaimMission: (missionId: string) => void;
  onChangeRenderMode: (mode: RenderMode) => void;
}

const WORLD_IDS: WorldId[] = [1, 2, 3, 4, 5];

export const WorldMapView: React.FC<WorldMapViewProps> = ({
  save,
  onStartStage,
  onOpenWorld3D,
  onClaimMission,
  onChangeRenderMode,
}) => {
  const [selectedWorld, setSelectedWorld] = useState<WorldId>(() => {
    const firstUnrestored = WORLD_IDS.find((id) => !save.restoredWorlds.includes(id));
    return firstUnrestored || 1;
  });

  const isWorldUnlocked = (id: WorldId): boolean => {
    if (id === 1) return true;
    const prevWorldBoss = `w${id - 1}_boss`;
    return Boolean(save.completedStages[prevWorldBoss]);
  };

  const theme = WORLD_THEMES[selectedWorld];
  const stages = getWorldStages(selectedWorld);
  const worldRestored = save.restoredWorlds.includes(selectedWorld);

  const isStageUnlocked = (stage: StageDef): boolean => {
    if (stage.type === 'SECRET') {
      const req = stage.unlockKeysRequired || 1;
      return save.collectedKeys.length >= req;
    }
    if (!isWorldUnlocked(stage.worldId)) return false;
    if (stage.type === 'MAIN') return true;
    if (stage.type === 'BOSS') {
      return Boolean(save.completedStages[`w${stage.worldId}_main`]);
    }
    return false;
  };

  const formatTime = (ms?: number) => {
    if (!ms) return '--:--';
    const s = ms / 1000;
    return `${s.toFixed(2)}s`;
  };

  return (
    <div className="max-w-[1200px] mx-auto px-6 py-8 space-y-8">
      {/* World Selector Tabs */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-800 pb-6">
        <div className="flex flex-wrap items-end justify-between gap-4 w-full md:w-auto">
          <div>
            <p className="text-xs font-medium text-slate-400 mb-1">
              Campaign Atlas · Keys Collected:{' '}
              <span className="font-mono text-amber-300 font-semibold">
                {save.collectedKeys.length}
              </span>
            </p>
            <h1 className="text-3xl font-display font-bold text-white tracking-tight">
              Five Worlds of Aetheria
            </h1>
          </div>
          <button
            type="button"
            onClick={onOpenWorld3D}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
          >
            <Compass className="w-4 h-4" />
            Explore 3D Open World
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 bg-slate-900 p-1 rounded-xl border border-slate-800">
          {WORLD_IDS.map((id) => {
            const wTheme = WORLD_THEMES[id];
            const unlocked = isWorldUnlocked(id);
            const hasKeyVaultUnlocked = getWorldStages(id).some(
              (s) => s.type === 'SECRET' && save.collectedKeys.length >= (s.unlockKeysRequired || 1)
            );
            const restored = save.restoredWorlds.includes(id);
            const active = selectedWorld === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setSelectedWorld(id)}
                className={`px-3.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                  active
                    ? 'bg-amber-500 text-slate-950 font-semibold'
                    : unlocked || hasKeyVaultUnlocked
                      ? 'text-slate-300 hover:text-white hover:bg-slate-800'
                      : 'text-slate-500 hover:text-slate-400'
                }`}
              >
                <span>
                  {id}. {wTheme.name}
                </span>
                {restored && <Check className="w-3.5 h-3.5" />}
                {!unlocked && !hasKeyVaultUnlocked && <Lock className="w-3 h-3" />}
              </button>
            );
          })}
        </div>
      </div>

      {/* Selected World Overview & Stages */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-8 space-y-6">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6">
            <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
              <div>
                <div className="flex items-center gap-2 text-xs text-slate-400 mb-1">
                  <span>{theme.actTitle}</span>
                  <span aria-hidden="true">·</span>
                  <span>{theme.mechanicLabel}</span>
                  <span aria-hidden="true">·</span>
                  <span>{worldRestored ? 'Core Restored' : 'Core Missing'}</span>
                </div>
                <h2 className="text-2xl font-display font-bold text-white">{theme.name}</h2>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                {!isWorldUnlocked(selectedWorld) && (
                  <span className="text-xs text-amber-400 font-medium">
                    Defeat World {selectedWorld - 1} Boss for Main Path (Keys still unlock Vaults)
                  </span>
                )}
                <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800">
                  <button
                    type="button"
                    onClick={() => onChangeRenderMode('2d')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      save.settings.renderMode !== '3d'
                        ? 'bg-slate-800 text-white font-semibold'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    2D
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeRenderMode('3d')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      save.settings.renderMode === '3d'
                        ? 'bg-sky-500 text-slate-950 font-semibold'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Box className="w-3.5 h-3.5" />
                    3D
                  </button>
                </div>
              </div>
            </div>
            <p className="text-sm text-slate-300 leading-relaxed max-w-2xl">
              {theme.subtitle}. {theme.challengeFocus}
            </p>
          </div>

          <div className="space-y-4">
            {stages.map((stage) => {
              const unlocked = isStageUnlocked(stage);
              const record = save.completedStages[stage.id];
              const typeLabel =
                stage.type === 'MAIN'
                  ? 'Main Stage'
                  : stage.type === 'SECRET'
                    ? 'Secret Vault (Key Unlock)'
                    : 'World Boss';

              return (
                <div
                  key={stage.id}
                  className={`bg-slate-900 border rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-colors ${
                    unlocked ? 'border-slate-800 hover:border-slate-700' : 'border-slate-800/60 opacity-75'
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2 text-xs text-slate-400">
                      <span className="font-medium text-slate-300">{typeLabel}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">Par {stage.parTimeSec}s</span>
                      {record && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums text-emerald-400">
                            Best {formatTime(record.bestTimeMs)}
                          </span>
                        </>
                      )}
                    </div>
                    <h3 className="text-lg font-display font-semibold text-white">
                      {stage.name}
                    </h3>
                    <p className="text-sm text-slate-400 max-w-xl">{stage.subtitle}</p>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    {unlocked ? (
                      <button
                        type="button"
                        onClick={() => onStartStage(stage, false)}
                        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
                      >
                        <Play className="w-4 h-4 fill-current" />
                        {record ? 'Replay' : stage.type === 'SECRET' ? 'Play Vault' : 'Play Stage'}
                      </button>
                    ) : (
                      <div className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-800 text-slate-400 text-xs font-medium whitespace-nowrap shrink-0">
                        <Lock className="w-3.5 h-3.5" />
                        {stage.type === 'SECRET'
                          ? `Needs ${stage.unlockKeysRequired} Keys (${save.collectedKeys.length}/${stage.unlockKeysRequired})`
                          : stage.type === 'BOSS'
                            ? 'Clear Main Stage First'
                            : `Beat World ${stage.worldId - 1} Boss`}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Daily & Weekly Missions Panel */}
        <aside className="lg:col-span-4 bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-5">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-lg font-display font-semibold text-white">
                Active Missions
              </h2>
              <p className="text-xs text-slate-400">
                Complete runs to earn Aether Shards and Star Tokens.
              </p>
            </div>
            <Trophy className="w-5 h-5 text-amber-400 shrink-0" />
          </div>

          <div className="divide-y divide-slate-800">
            {MISSIONS.map((m) => {
              const progress = Math.min(m.target, save.missionProgress[m.metric] || 0);
              const complete = progress >= m.target;
              const claimed = save.claimedMissions.includes(m.id);

              return (
                <div key={m.id} className="py-3.5 first:pt-0 last:pb-0 space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <span className="text-xs text-slate-400 capitalize">
                        {m.period} mission
                      </span>
                      <p className="text-sm font-medium text-slate-100">{m.title}</p>
                    </div>
                    <span className="text-xs font-mono tabular-nums text-slate-300 shrink-0">
                      {progress}/{m.target}
                    </span>
                  </div>

                  <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                    <div
                      className={`h-full transition-all ${
                        complete ? 'bg-emerald-400' : 'bg-sky-400'
                      }`}
                      style={{ width: `${(progress / m.target) * 100}%` }}
                    />
                  </div>

                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-400 tabular-nums">
                      +{m.rewardShards} Shards · +{m.rewardTokens} Token
                    </span>
                    {claimed ? (
                      <span className="text-emerald-400 font-medium">Claimed</span>
                    ) : complete ? (
                      <button
                        type="button"
                        onClick={() => onClaimMission(m.id)}
                        className="px-2.5 py-1 rounded-md bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold transition-colors"
                      >
                        Claim
                      </button>
                    ) : (
                      <span className="text-slate-500">In progress</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </aside>
      </div>
    </div>
  );
};
