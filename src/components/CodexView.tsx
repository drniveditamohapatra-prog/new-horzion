import React, { useEffect, useState } from 'react';
import { Award, BookOpen, Film, Lock, Music, Play, Square } from 'lucide-react';
import { ACHIEVEMENTS, MEMORY_FRAGMENTS } from '../game/progression';
import { MusicTrack, sound } from '../game/sound';
import { DialogueLine, PlayerSave, SpeakerId } from '../game/types';
import { PROLOGUE_SCENES, STAGES, WORLD_THEMES } from '../game/worldData';
import { CharacterPortrait } from './Portraits';

interface CodexViewProps {
  save: PlayerSave;
  onReplayCutscene: (title: string, lines: DialogueLine[]) => void;
}

const SOUNDTRACK_LIST: {
  id: Exclude<MusicTrack, 'none'>;
  title: string;
  subtitle: string;
}[] = [
  { id: 'title', title: 'Horizon Overture', subtitle: 'Title Menu Theme' },
  { id: 'cutscene', title: 'Echoes of the Five Cores', subtitle: 'Story & Cutscene Theme' },
  { id: 'world_1', title: 'Verdant Viaduct', subtitle: 'World 1 · Verdant Valley' },
  { id: 'world_2', title: 'Sunken Resonance', subtitle: 'World 2 · Crystal Ruins' },
  { id: 'world_3', title: 'Skyline Overdrive', subtitle: 'World 3 · Neon District' },
  { id: 'world_4', title: 'Caldera Surge', subtitle: 'World 4 · Ember Frontier' },
  { id: 'world_5', title: 'Fractured Nexus', subtitle: 'World 5 · Void Citadel' },
  { id: 'boss', title: 'Sovereign Clash', subtitle: 'World Boss Battle Theme' },
  { id: 'victory', title: 'Core Restored', subtitle: 'Stage Victory Fanfare' },
];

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

export const CodexView: React.FC<CodexViewProps> = ({ save, onReplayCutscene }) => {
  const clearedCount = Object.keys(save.completedStages).length;
  const [playingTrack, setPlayingTrack] = useState<MusicTrack>(() => sound.getCurrentTrack());

  useEffect(() => {
    setPlayingTrack(sound.getCurrentTrack());
  }, []);

  const cutsceneEntries: {
    id: string;
    title: string;
    subtitle: string;
    lines: DialogueLine[];
    unlocked: boolean;
    unlockHint: string;
  }[] = [
    {
      id: 'prologue',
      title: 'What Happened to Aetheria?',
      subtitle: 'Opening Story Prologue · 4 Animated Scenes',
      lines: PROLOGUE_SCENES,
      unlocked: true,
      unlockHint: 'Available anytime',
    },
  ];

  for (const stage of STAGES) {
    const worldName = WORLD_THEMES[stage.worldId].name;
    const isStageCleared = Boolean(save.completedStages[stage.id]);
    if (stage.introDialogue && stage.introDialogue.length > 0) {
      const id = `${stage.id}:intro`;
      cutsceneEntries.push({
        id,
        title: `${stage.name} — Opening`,
        subtitle: `${worldName} · ${stage.introDialogue.length} Scenes`,
        lines: stage.introDialogue,
        unlocked: save.unlockedCutscenes.includes(id) || isStageCleared,
        unlockHint: `Enter ${stage.name} to save`,
      });
    }
    if (stage.outroDialogue && stage.outroDialogue.length > 0) {
      const id = `${stage.id}:outro`;
      cutsceneEntries.push({
        id,
        title: `${stage.name} — Finale`,
        subtitle: `${worldName} · ${stage.outroDialogue.length} Scenes`,
        lines: stage.outroDialogue,
        unlocked: save.unlockedCutscenes.includes(id) || isStageCleared,
        unlockHint: `Complete ${stage.name} to save`,
      });
    }
  }

  const unlockedCutsceneCount = cutsceneEntries.filter((c) => c.unlocked).length;

  const handleToggleTrack = (trackId: Exclude<MusicTrack, 'none'>) => {
    sound.unlock();
    if (playingTrack === trackId) {
      sound.playMusic('title');
      setPlayingTrack('title');
    } else {
      sound.playMusic(trackId);
      setPlayingTrack(trackId);
    }
  };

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

      {/* Saved Story Cutscenes Archive */}
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-display font-semibold text-white">
              Saved Story Cutscenes
            </h2>
            <p className="text-sm text-slate-400">
              Replay animated story scenes unlocked during your journey ({unlockedCutsceneCount}/
              {cutsceneEntries.length} saved).
            </p>
          </div>
          <Film className="w-5 h-5 text-sky-400 shrink-0" />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {cutsceneEntries.map((entry) => (
            <div
              key={entry.id}
              className={`bg-slate-900 border rounded-2xl p-5 flex flex-col justify-between gap-4 ${
                entry.unlocked ? 'border-slate-800' : 'border-slate-800/60 opacity-75'
              }`}
            >
              <div className="space-y-1">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>{entry.subtitle}</span>
                  {!entry.unlocked && <Lock className="w-3.5 h-3.5 text-slate-500 shrink-0" />}
                </div>
                <h3 className="text-base font-display font-semibold text-white">
                  {entry.title}
                </h3>
                {!entry.unlocked && (
                  <p className="text-xs text-slate-500">{entry.unlockHint}</p>
                )}
              </div>

              {entry.unlocked ? (
                <button
                  type="button"
                  onClick={() => {
                    sound.uiClick();
                    onReplayCutscene(entry.title, entry.lines);
                  }}
                  className="inline-flex items-center justify-center gap-2 py-2 px-4 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 text-sky-300 text-xs font-semibold transition-colors"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  Watch Cutscene
                </button>
              ) : (
                <div className="py-2 px-4 rounded-xl bg-slate-950 border border-slate-800 text-slate-500 text-xs text-center">
                  Locked
                </div>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Aetheria Soundtrack Jukebox */}
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-display font-semibold text-white">
              Aetheria Soundtrack
            </h2>
            <p className="text-sm text-slate-400">
              {save.settings.musicMuted
                ? 'Music is currently muted in settings. Unmute music in Upgrades or Title Menu to listen.'
                : 'Adaptive themes saved for every region, cutscene, and boss encounter.'}
            </p>
          </div>
          <Music className="w-5 h-5 text-amber-400 shrink-0" />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {SOUNDTRACK_LIST.map((track) => {
            const isPlaying = playingTrack === track.id && !save.settings.musicMuted;
            return (
              <div
                key={track.id}
                className={`bg-slate-900 border rounded-xl px-4 py-3.5 flex items-center justify-between gap-3 ${
                  isPlaying ? 'border-amber-500/50 bg-slate-900/90' : 'border-slate-800'
                }`}
              >
                <div className="min-w-0">
                  <h3 className="text-sm font-display font-semibold text-white truncate">
                    {track.title}
                  </h3>
                  <p className="text-xs text-slate-400 truncate">{track.subtitle}</p>
                </div>
                <button
                  type="button"
                  disabled={Boolean(save.settings.musicMuted)}
                  onClick={() => handleToggleTrack(track.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold shrink-0 transition-colors ${
                    save.settings.musicMuted
                      ? 'bg-slate-800 text-slate-500 cursor-not-allowed'
                      : isPlaying
                        ? 'bg-amber-500 text-slate-950'
                        : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
                  }`}
                >
                  {isPlaying ? (
                    <>
                      <Square className="w-3 h-3 fill-current" />
                      Stop
                    </>
                  ) : (
                    <>
                      <Play className="w-3 h-3 fill-current" />
                      Play
                    </>
                  )}
                </button>
              </div>
            );
          })}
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
