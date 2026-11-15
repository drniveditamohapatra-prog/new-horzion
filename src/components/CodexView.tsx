import React from 'react';
import { Award, BookOpen, Lock } from 'lucide-react';
import { ACHIEVEMENTS, MEMORY_FRAGMENTS } from '../game/progression';
import { PlayerSave, SpeakerId } from '../game/types';
import { STAGES, WORLD_THEMES } from '../game/worldData';
import { CharacterPortrait } from './Portraits';

interface CodexViewProps {
  save: PlayerSave;
}

const CHARACTERS: {
  id: SpeakerId;
  name: string;
  role: string;
  bio: string;
}[] = [
  {
    id: 'kai',
    name: 'Kai',
    role: 'Aether Runner',
    bio: 'An energetic young adventurer from Verdant Valley who discovers an ancient gauntlet capable of channeling Aether into high-velocity movement and combat.',
  },
  {
    id: 'mira',
    name: 'Mira',
    role: 'The Inventor',
    bio: 'Workshop prodigy who decodes pre-schism machinery, calibrates Kai’s Velocity Dash, and tracks the missing Aether Cores across all five regions.',
  },
  {
    id: 'rook',
    name: 'Rook',
    role: 'The Explorer',
    bio: 'Pathfinder and chronicler who maps hidden Ancient Key routes, secret vaults, and speedrunner shortcuts across Aetheria.',
  },
  {
    id: 'nyx',
    name: 'Nyx',
    role: 'Mysterious Guardian',
    bio: 'Keeper of older truths who watches over the Caldera and Citadel, revealing the bond between the fifth spark and Kai’s own origin.',
  },
  {
    id: 'vorax',
    name: 'Vorax',
    role: 'Ancient Sovereign',
    bio: 'Once a guardian sworn to protect Aetheria, Vorax concluded that freedom breeds catastrophe and sought to lock every Core under permanent control.',
  },
];

export const CodexView: React.FC<CodexViewProps> = ({ save }) => {
  const clearedCount = Object.keys(save.completedStages).length;

  return (
    <div className="max-w-[1200px] mx-auto px-6 py-8 space-y-10">
      {/* Player Identity Profile Summary */}
      <section className="bg-slate-900 border border-slate-800 rounded-2xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="flex items-center gap-4">
          <CharacterPortrait speaker="kai" alt="Kai Profile Avatar" className="w-16 h-16" />
          <div>
            <p className="text-xs font-medium text-slate-400">Adventurer Profile</p>
            <h1 className="text-2xl font-display font-bold text-white">
              Kai · Level {save.level}
            </h1>
            <p className="text-sm text-slate-400">
              {save.finalChoice === 'restore_balance'
                ? 'Ending Chosen: Restored Living Balance to Aetheria'
                : save.finalChoice === 'seal_cores'
                  ? 'Ending Chosen: Sealed the Cores for a New Era'
                  : 'Campaign Active — Restoring the Five Aether Cores'}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-6 text-left md:text-right">
          <div>
            <p className="text-xs text-slate-400">Stages Cleared</p>
            <p className="text-xl font-display font-bold tabular-nums text-white">
              {clearedCount}/{STAGES.length}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-400">Worlds Restored</p>
            <p className="text-xl font-display font-bold tabular-nums text-emerald-400">
              {save.restoredWorlds.length}/5
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-400">Ancient Keys</p>
            <p className="text-xl font-display font-bold tabular-nums text-amber-300">
              {save.collectedKeys.length}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-400">Achievement Pts</p>
            <p className="text-xl font-display font-bold tabular-nums text-sky-300">
              {save.achievementPoints}
            </p>
          </div>
        </div>
      </section>

      {/* Characters of Aetheria */}
      <section className="space-y-4">
        <h2 className="text-xl font-display font-semibold text-white">
          Characters of Aetheria
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {CHARACTERS.map((char) => (
            <div
              key={char.id}
              className="bg-slate-900 border border-slate-800 rounded-2xl p-5 flex items-start gap-4"
            >
              <CharacterPortrait speaker={char.id} alt={char.name} className="w-16 h-16" />
              <div className="space-y-1">
                <p className="text-xs text-amber-400 font-medium">{char.role}</p>
                <h3 className="text-lg font-display font-semibold text-white">{char.name}</h3>
                <p className="text-xs text-slate-400 leading-relaxed">{char.bio}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Memory Fragments */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-xl font-display font-semibold text-white">
              Memory Fragments
            </h2>
            <p className="text-sm text-slate-400">
              Hidden lore artifacts recovered across Aetheria ({save.collectedMemories.length}/
              {MEMORY_FRAGMENTS.length}).
            </p>
          </div>
          <BookOpen className="w-5 h-5 text-purple-400" />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {MEMORY_FRAGMENTS.map((mem) => {
            const unlocked = save.collectedMemories.includes(mem.id);
            const worldName = WORLD_THEMES[mem.worldId].name;
            return (
              <div
                key={mem.id}
                className={`bg-slate-900 border rounded-2xl p-5 space-y-2 ${
                  unlocked ? 'border-slate-800' : 'border-slate-800/60 opacity-70'
                }`}
              >
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>
                    {worldName} · {mem.speaker}
                  </span>
                  {!unlocked && <Lock className="w-3.5 h-3.5 text-slate-500" />}
                </div>
                <h3 className="text-base font-display font-semibold text-white">
                  {unlocked ? mem.title : 'Undiscovered Memory Fragment'}
                </h3>
                <p className="text-sm text-slate-400 leading-relaxed">
                  {unlocked
                    ? mem.excerpt
                    : `Explore hidden high routes in ${worldName} to recover this memory.`}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Achievements */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-display font-semibold text-white">
            Achievement Badges
          </h2>
          <Award className="w-5 h-5 text-amber-400" />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {ACHIEVEMENTS.map((ach) => {
            const unlocked = save.unlockedAchievements.includes(ach.id);
            return (
              <div
                key={ach.id}
                className={`bg-slate-900 border rounded-2xl p-5 space-y-1.5 ${
                  unlocked ? 'border-emerald-500/40' : 'border-slate-800 opacity-75'
                }`}
              >
                <div className="flex items-center justify-between text-xs">
                  <span className={unlocked ? 'text-emerald-400 font-semibold' : 'text-slate-500'}>
                    {unlocked ? 'Unlocked' : 'Locked'}
                  </span>
                  <span className="font-mono tabular-nums text-slate-400">
                    {ach.points} pts · +{ach.rewardTokens} Tokens
                  </span>
                </div>
                <h3 className="text-base font-display font-semibold text-white">{ach.title}</h3>
                <p className="text-xs text-slate-400">{ach.description}</p>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
