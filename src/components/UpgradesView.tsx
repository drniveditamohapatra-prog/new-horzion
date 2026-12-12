import React, { useRef, useState } from 'react';
import { Check, ArrowUpCircle, Download, LogOut, Save, Upload } from 'lucide-react';
import { OUTFITS, parseImportedSave, SKILL_TREE } from '../game/progression';
import { sound } from '../game/sound';
import { ControlPreset, PlayerSave } from '../game/types';

interface UpgradesViewProps {
  save: PlayerSave;
  displayName?: string;
  accountEmail?: string;
  accountRole?: 'owner' | 'player';
  friendCode?: string;
  onSignOut?: () => void;
  onUpgradeSkill: (skillId: string) => void;
  onUnlockOrSelectOutfit: (outfitId: string) => void;
  onUpdateSettings: (patch: Partial<PlayerSave['settings']>) => void;
  onManualSave: () => void;
  onImportSave: (imported: PlayerSave) => void;
  onResetProgress: () => void;
}

export const UpgradesView: React.FC<UpgradesViewProps> = ({
  save,
  displayName,
  accountEmail,
  accountRole,
  friendCode,
  onSignOut,
  onUpgradeSkill,
  onUnlockOrSelectOutfit,
  onUpdateSettings,
  onManualSave,
  onImportSave,
  onResetProgress,
}) => {
  const [branch, setBranch] = useState<'velocity' | 'aether' | 'survival'>('velocity');
  const [confirmReset, setConfirmReset] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleSaveNow = () => {
    sound.checkpoint();
    onManualSave();
    setSaveFeedback('Progress & new contents saved.');
    window.setTimeout(() => setSaveFeedback(null), 2500);
  };

  const handleExportSave = () => {
    sound.uiClick();
    const blob = new Blob([JSON.stringify(save, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `aetheria-save-lv${save.level}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setSaveFeedback('Save file exported.');
    window.setTimeout(() => setSaveFeedback(null), 2500);
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      const parsed = parseImportedSave(text);
      if (parsed) {
        sound.rareCollectible();
        onImportSave(parsed);
        setSaveFeedback('Save file restored!');
      } else {
        sound.hurt();
        setSaveFeedback('Invalid save file.');
      }
      window.setTimeout(() => setSaveFeedback(null), 3000);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const filteredSkills = SKILL_TREE.filter((s) => s.branch === branch);

  return (
    <div className="max-w-[1200px] mx-auto px-6 py-8 space-y-10">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-800 pb-6">
        <div>
          <p className="text-xs font-medium text-slate-400 mb-1">Mira’s Workshop</p>
          <h1 className="text-3xl font-display font-bold text-white tracking-tight">
            Skill Tree & Customisation
          </h1>
        </div>
        <div className="flex items-center gap-6 text-sm">
          <div>
            <span className="text-slate-400 mr-2">Aether Shards</span>
            <span className="font-mono tabular-nums font-semibold text-sky-300">
              {save.aetherShards}
            </span>
          </div>
          <div>
            <span className="text-slate-400 mr-2">Star Tokens</span>
            <span className="font-mono tabular-nums font-semibold text-amber-300">
              {save.starTokens}
            </span>
          </div>
        </div>
      </div>

      {/* Three-Branch Skill Tree */}
      <section className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h2 className="text-xl font-display font-semibold text-white">
            Core Ability Upgrades
          </h2>
          <div className="flex items-center gap-1 bg-slate-900 p-1 rounded-xl border border-slate-800">
            {(['velocity', 'aether', 'survival'] as const).map((b) => (
              <button
                key={b}
                type="button"
                onClick={() => setBranch(b)}
                className={`px-4 py-2 rounded-lg text-xs font-medium capitalize transition-colors whitespace-nowrap shrink-0 ${
                  branch === b
                    ? 'bg-amber-500 text-slate-950 font-semibold'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {b} Branch
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {filteredSkills.map((node) => {
            const currentLvl = save.skills[node.id] || 0;
            const isMax = currentLvl >= node.maxLevel;
            const nextCost = isMax ? 0 : node.costs[currentLvl];
            const canAfford = !isMax && save.aetherShards >= nextCost;

            return (
              <div
                key={node.id}
                className="bg-slate-900 border border-slate-800 rounded-2xl p-6 flex flex-col justify-between gap-5"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <span className="capitalize">{node.branch}</span>
                    <span className="font-mono tabular-nums text-slate-200">
                      Rank {currentLvl}/{node.maxLevel}
                    </span>
                  </div>
                  <h3 className="text-lg font-display font-semibold text-white">
                    {node.name}
                  </h3>
                  <p className="text-sm text-slate-400 leading-relaxed">{node.description}</p>
                </div>

                <div className="space-y-3 pt-2 border-t border-slate-800">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-400">Current Output</span>
                    <span className="font-mono tabular-nums text-emerald-400">
                      {node.statSummary(currentLvl)}
                    </span>
                  </div>
                  {isMax ? (
                    <div className="w-full py-2.5 rounded-xl bg-slate-800 text-emerald-400 text-xs font-semibold text-center">
                      Maximum Rank Reached
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={!canAfford}
                      onClick={() => onUpgradeSkill(node.id)}
                      className={`w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-xs font-semibold transition-colors ${
                        canAfford
                          ? 'bg-sky-500 hover:bg-sky-400 text-slate-950'
                          : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                      }`}
                    >
                      <ArrowUpCircle className="w-4 h-4" />
                      Upgrade ({nextCost} Shards)
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Cosmetic Outfits */}
      <section className="space-y-4">
        <div>
          <h2 className="text-xl font-display font-semibold text-white">
            Cosmetic Outfits (Zero Gameplay Advantage)
          </h2>
          <p className="text-sm text-slate-400">
            Personalise Kai’s mantle and Aether trail using Star Tokens earned from missions and achievements.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {OUTFITS.map((outfit) => {
            const owned = save.unlockedOutfits.includes(outfit.id);
            const equipped = save.selectedOutfit === outfit.id;
            const canAfford = save.starTokens >= outfit.costStarTokens;

            return (
              <div
                key={outfit.id}
                className="bg-slate-900 border border-slate-800 rounded-2xl p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  <div className="flex items-center gap-3">
                    <div
                      className="w-10 h-10 rounded-lg border border-slate-700 flex items-center justify-center shrink-0"
                      style={{ backgroundColor: outfit.primaryColor }}
                    >
                      <span
                        className="w-5 h-2 rounded-full"
                        style={{ backgroundColor: outfit.scarfColor }}
                      />
                    </div>
                    <div>
                      <h3 className="text-base font-display font-semibold text-white">
                        {outfit.name}
                      </h3>
                      <p className="text-xs text-slate-400">{outfit.unlockHint}</p>
                    </div>
                  </div>
                  <p className="text-xs text-slate-400 leading-relaxed">{outfit.description}</p>
                </div>

                {equipped ? (
                  <div className="inline-flex items-center justify-center gap-1.5 py-2 rounded-xl bg-emerald-500/15 text-emerald-300 text-xs font-semibold">
                    <Check className="w-3.5 h-3.5" />
                    Equipped
                  </div>
                ) : owned ? (
                  <button
                    type="button"
                    onClick={() => onUnlockOrSelectOutfit(outfit.id)}
                    className="py-2 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-semibold transition-colors"
                  >
                    Equip Outfit
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!canAfford}
                    onClick={() => onUnlockOrSelectOutfit(outfit.id)}
                    className={`py-2 px-4 rounded-xl text-xs font-semibold transition-colors ${
                      canAfford
                        ? 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                        : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                    }`}
                  >
                    Unlock ({outfit.costStarTokens} Tokens)
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Controls & Accessibility */}
      <section className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-5">
        <h2 className="text-lg font-display font-semibold text-white">
          Controls & Accessibility
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="space-y-2">
            <label className="block text-xs font-medium text-slate-300">
              Keyboard Layout
            </label>
            <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800">
              {(
                [
                  { id: 'standard', label: 'Arrows/WASD + Shift/X/Z' },
                  { id: 'wasd_jkl', label: 'WASD + J/K/L' },
                ] as { id: ControlPreset; label: string }[]
              ).map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => onUpdateSettings({ controlPreset: preset.id })}
                  className={`flex-1 px-2.5 py-2 rounded-lg text-xs font-medium transition-colors ${
                    save.settings.controlPreset === preset.id
                      ? 'bg-slate-800 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between bg-slate-950 border border-slate-800 rounded-xl px-4 py-3">
            <div>
              <p className="text-sm font-medium text-slate-100">On-Screen Touch Pad</p>
              <p className="text-xs text-slate-400">Display virtual controls on desktop</p>
            </div>
            <button
              type="button"
              onClick={() =>
                onUpdateSettings({ showTouchControls: !save.settings.showTouchControls })
              }
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                save.settings.showTouchControls
                  ? 'bg-emerald-500 text-slate-950'
                  : 'bg-slate-800 text-slate-300'
              }`}
            >
              {save.settings.showTouchControls ? 'On' : 'Off'}
            </button>
          </div>

          <div className="flex items-center justify-between bg-slate-950 border border-slate-800 rounded-xl px-4 py-3">
            <div>
              <p className="text-sm font-medium text-slate-100">Background Music</p>
              <p className="text-xs text-slate-400">Adaptive soundtrack per world and boss</p>
            </div>
            <button
              type="button"
              onClick={() =>
                onUpdateSettings({ musicMuted: !save.settings.musicMuted })
              }
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                !save.settings.musicMuted
                  ? 'bg-emerald-500 text-slate-950'
                  : 'bg-slate-800 text-slate-300'
              }`}
            >
              {!save.settings.musicMuted ? 'On' : 'Off'}
            </button>
          </div>

          <div className="flex items-center justify-between bg-slate-950 border border-slate-800 rounded-xl px-4 py-3">
            <div>
              <p className="text-sm font-medium text-slate-100">Reduced Screen Shake</p>
              <p className="text-xs text-slate-400">Minimize camera impact motion</p>
            </div>
            <button
              type="button"
              onClick={() => onUpdateSettings({ reducedShake: !save.settings.reducedShake })}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                save.settings.reducedShake
                  ? 'bg-emerald-500 text-slate-950'
                  : 'bg-slate-800 text-slate-300'
              }`}
            >
              {save.settings.reducedShake ? 'On' : 'Off'}
            </button>
          </div>

          <div className="flex items-center justify-between bg-slate-950 border border-slate-800 rounded-xl px-4 py-3">
            <div>
              <p className="text-sm font-medium text-slate-100">3D Graphics Mode</p>
              <p className="text-xs text-slate-400">Play stages in Three.js 3D or 2D Classic</p>
            </div>
            <button
              type="button"
              onClick={() =>
                onUpdateSettings({
                  renderMode: save.settings.renderMode === '3d' ? '2d' : '3d',
                })
              }
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                save.settings.renderMode === '3d'
                  ? 'bg-sky-500 text-slate-950'
                  : 'bg-slate-800 text-slate-300'
              }`}
            >
              {save.settings.renderMode === '3d' ? '3D On' : '2D'}
            </button>
          </div>
        </div>

        <div className="pt-4 border-t border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs text-slate-300">
              {displayName
                ? `Cloud synced for ${displayName} (${accountEmail || 'Verified Account'}) · Role: ${accountRole === 'owner' ? 'Verified Owner' : 'Player'} · Friend Code: ${friendCode || '------'} · Anti-Cheat Active`
                : 'Campaign progress, unlocked cutscenes, outfits, and ghost records sync to your account.'}
            </p>
            <p className="text-xs text-slate-500">
              {saveFeedback ? (
                <span className="text-emerald-400 font-medium">{saveFeedback}</span>
              ) : save.lastSavedAt ? (
                `Last saved: ${new Date(save.lastSavedAt).toLocaleString()}`
              ) : (
                'Cloud auto-save active'
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleSaveNow}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold transition-colors"
            >
              <Save className="w-3.5 h-3.5" />
              Save Now
            </button>
            <button
              type="button"
              onClick={handleExportSave}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              Export Save
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium transition-colors"
            >
              <Upload className="w-3.5 h-3.5" />
              Import Save
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              onChange={handleImportFile}
              className="hidden"
            />
            {confirmReset ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onResetProgress();
                    setConfirmReset(false);
                  }}
                  className="px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold"
                >
                  Confirm Reset
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="px-3.5 py-1.5 rounded-lg bg-slate-800 text-slate-200 text-xs font-medium"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="px-3.5 py-1.5 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-400 text-xs font-medium"
              >
                Reset Save
              </button>
            )}
            {onSignOut && (
              <button
                type="button"
                onClick={onSignOut}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-rose-950/60 hover:bg-rose-900 border border-rose-800/60 text-rose-200 text-xs font-medium transition-colors"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out
              </button>
            )}
          </div>
        </div>
      </section>
    </div>
  );
};
