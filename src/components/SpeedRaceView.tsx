import React, { useState } from 'react';
import { Timer, Play, Flag } from 'lucide-react';
import { GhostRecord, PlayerSave, StageDef } from '../game/types';
import { getChampionGhost, STAGES, WORLD_THEMES } from '../game/worldData';

interface SpeedRaceViewProps {
  save: PlayerSave;
  onStartRace: (stage: StageDef, ghost: GhostRecord) => void;
}

export const SpeedRaceView: React.FC<SpeedRaceViewProps> = ({ save, onStartRace }) => {
  const raceStages = STAGES.filter((s) => s.type === 'MAIN');
  const [selectedStageId, setSelectedStageId] = useState<string>(raceStages[0].id);

  const stage = raceStages.find((s) => s.id === selectedStageId) || raceStages[0];
  const championGhost = getChampionGhost(stage);
  const personalGhost = save.ghosts[stage.id];
  const theme = WORLD_THEMES[stage.worldId];

  const formatMs = (ms: number) => `${(ms / 1000).toFixed(2)}s`;

  const leaderboardEntries = [
    {
      rank: 1,
      runner: 'Nyx (Master Benchmark)',
      timeMs: Math.round(championGhost.timeMs * 0.88),
      source: 'Season 1 Time Trial',
    },
    {
      rank: 2,
      runner: championGhost.runnerName,
      timeMs: championGhost.timeMs,
      source: 'Featured Ghost',
    },
    ...(personalGhost
      ? [
          {
            rank: 0,
            runner: 'Kai (Your Personal Best)',
            timeMs: personalGhost.timeMs,
            source: 'Local Ghost Replay',
          },
        ]
      : []),
    {
      rank: 3,
      runner: 'Par Target',
      timeMs: stage.parTimeSec * 1000,
      source: 'Campaign Par',
    },
  ]
    .sort((a, b) => a.timeMs - b.timeMs)
    .map((row, idx) => ({ ...row, rank: idx + 1 }));

  return (
    <div className="max-w-[1200px] mx-auto px-6 py-8 space-y-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-800 pb-6">
        <div>
          <p className="text-xs font-medium text-slate-400 mb-1">
            Competitive Ghost Trials · Standardized Stats
          </p>
          <h1 className="text-3xl font-display font-bold text-white tracking-tight">
            Speed Race & Weekly Challenge
          </h1>
        </div>
        <div className="text-xs text-slate-400">
          All runners compete with equal Rank-1 abilities for fair leaderboard timing.
        </div>
      </div>

      {/* Stage Selector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        <div className="lg:col-span-5 space-y-3">
          {raceStages.map((s) => {
            const w = WORLD_THEMES[s.worldId];
            const active = s.id === stage.id;
            const pb = save.ghosts[s.id]?.timeMs;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setSelectedStageId(s.id)}
                className={`w-full text-left p-4 rounded-2xl border transition-colors flex items-center justify-between gap-4 ${
                  active
                    ? 'bg-slate-900 border-amber-500 text-white'
                    : 'bg-slate-900/60 border-slate-800 text-slate-300 hover:border-slate-700'
                }`}
              >
                <div>
                  <p className="text-xs text-slate-400">
                    World {s.worldId} · {w.name}
                  </p>
                  <p className="text-base font-display font-semibold">{s.name}</p>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-xs text-slate-400">Personal Best</p>
                  <p className="text-sm font-mono tabular-nums text-emerald-400">
                    {pb ? formatMs(pb) : '--.--s'}
                  </p>
                </div>
              </button>
            );
          })}
        </div>

        {/* Selected Stage Ghost Race & Leaderboard */}
        <div className="lg:col-span-7 space-y-6">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-xs text-amber-400 font-medium mb-1">
                  Weekly Course · {theme.name}
                </p>
                <h2 className="text-2xl font-display font-bold text-white">{stage.name}</h2>
                <p className="text-sm text-slate-400 mt-1">{stage.subtitle}</p>
              </div>
              <Timer className="w-6 h-6 text-sky-400 shrink-0" />
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onStartRace(stage, championGhost)}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                <Play className="w-4 h-4 fill-current" />
                Race {championGhost.runnerName}
              </button>

              {personalGhost && (
                <button
                  type="button"
                  onClick={() => onStartRace(stage, personalGhost)}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 text-sm font-medium transition-colors whitespace-nowrap shrink-0"
                >
                  <Flag className="w-4 h-4 text-sky-400" />
                  Race Personal Ghost ({formatMs(personalGhost.timeMs)})
                </button>
              )}
            </div>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
            <div className="px-4 sm:px-6 py-4 border-b border-slate-800 flex items-center justify-between gap-2">
              <h3 className="text-base font-display font-semibold text-white">
                Course Leaderboard
              </h3>
              <span className="text-xs text-slate-400">Par Time: {stage.parTimeSec}s</span>
            </div>
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-slate-400 border-b border-slate-800 bg-slate-950/40">
                <tr>
                  <th className="py-3 px-3 sm:px-6 font-medium">Rank</th>
                  <th className="py-3 px-2 sm:px-4 font-medium">Runner</th>
                  <th className="hidden sm:table-cell py-3 px-4 font-medium">Category</th>
                  <th className="py-3 px-3 sm:px-6 font-medium text-right">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {leaderboardEntries.map((row) => (
                  <tr
                    key={`${row.rank}_${row.runner}`}
                    className={
                      row.runner.includes('You') ? 'bg-emerald-500/10 text-white' : 'text-slate-300'
                    }
                  >
                    <td className="py-3 px-3 sm:px-6 font-mono tabular-nums">{row.rank}</td>
                    <td className="py-3 px-2 sm:px-4 font-medium">{row.runner}</td>
                    <td className="hidden sm:table-cell py-3 px-4 text-xs text-slate-400">
                      {row.source}
                    </td>
                    <td className="py-3 px-3 sm:px-6 font-mono tabular-nums text-right font-semibold">
                      {formatMs(row.timeMs)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
