import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Crown,
  Link2,
  LogOut,
  Play,
  Send,
  Shield,
  Sparkles,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { PARTY_MUTATORS, PARTY_QUICK_EMOTES, getMutatorDef } from '../game/partyData';
import { OUTFITS } from '../game/progression';
import { sound } from '../game/sound';
import {
  FriendRequestRecord,
  PartyInviteRecord,
  PartyMemberTelemetry,
  PartyMessageRecord,
  PartyMutator,
  PartyRoomRecord,
  PlayerSave,
  PublicRunner,
  RenderMode,
} from '../game/types';
import { STAGES } from '../game/worldData';
import {
  createPartyRoom,
  joinPartyByCode,
  kickPartyMember,
  leaveOrDisbandParty,
  lookupRunnerByFriendCode,
  normalizeCodeInput,
  removeFriendRequestOrFriendship,
  respondToFriendRequest,
  respondToPartyInvite,
  sendFriendRequest,
  sendPartyInvite,
  sendPartyMessage,
  updateMyPartyMemberState,
  updatePartyConfig,
  updateRunnerCallsign,
} from '../services/firebaseSocial';

interface SocialPartyViewProps {
  uid: string;
  displayName: string;
  friendCode: string;
  save: PlayerSave;
  incomingRequests: FriendRequestRecord[];
  outgoingRequests: FriendRequestRecord[];
  friends: Array<{ requestId: string; runner: PublicRunner }>;
  activeParty: PartyRoomRecord | null;
  partyMembers: PartyMemberTelemetry[];
  partyMessages: PartyMessageRecord[];
  partyInvites: PartyInviteRecord[];
  initialFriendCode?: string | null;
  initialPartyCode?: string | null;
  onDisplayNameChanged: (newName: string) => void;
  onClearPendingUrlCodes: () => void;
}

export const SocialPartyView: React.FC<SocialPartyViewProps> = ({
  uid,
  displayName,
  friendCode,
  save,
  incomingRequests,
  outgoingRequests,
  friends,
  activeParty,
  partyMembers,
  partyMessages,
  partyInvites,
  initialFriendCode,
  initialPartyCode,
  onDisplayNameChanged,
  onClearPendingUrlCodes,
}) => {
  const [editingName, setEditingName] = useState(displayName);
  const [nameSaving, setNameSaving] = useState(false);

  const [friendCodeInput, setFriendCodeInput] = useState(initialFriendCode || '');
  const [friendBusy, setFriendBusy] = useState(false);
  const [friendNotice, setFriendNotice] = useState<string | null>(null);

  const [partyCodeInput, setPartyCodeInput] = useState(initialPartyCode || '');
  const [partyBusy, setPartyBusy] = useState(false);
  const [partyNotice, setPartyNotice] = useState<string | null>(null);
  const [chatInput, setChatInput] = useState('');

  const [copiedFlag, setCopiedFlag] = useState<string | null>(null);

  useEffect(() => {
    setEditingName(displayName);
  }, [displayName]);

  useEffect(() => {
    if (initialFriendCode) setFriendCodeInput(initialFriendCode);
    if (initialPartyCode) setPartyCodeInput(initialPartyCode);
  }, [initialFriendCode, initialPartyCode]);

  const copyText = async (text: string, flag: string) => {
    try {
      await navigator.clipboard.writeText(text);
      sound.uiClick();
      setCopiedFlag(flag);
      window.setTimeout(() => setCopiedFlag(null), 2000);
    } catch {
      // Clipboard blocked in iframe; fallback silent
    }
  };

  const handleSaveCallsign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (editingName.trim().length < 2) return;
    setNameSaving(true);
    try {
      const updated = await updateRunnerCallsign(uid, friendCode, editingName);
      if (activeParty) {
        await updateMyPartyMemberState(activeParty.partyCode, uid, { displayName: updated });
      }
      onDisplayNameChanged(updated);
      sound.checkpoint();
      setFriendNotice('Runner Callsign updated.');
      window.setTimeout(() => setFriendNotice(null), 2500);
    } finally {
      setNameSaving(false);
    }
  };

  const handleAddFriendByCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = normalizeCodeInput(friendCodeInput);
    if (cleaned.length < 6) {
      setFriendNotice('Enter a valid 6–10 character Friend Code.');
      return;
    }
    if (cleaned === friendCode) {
      setFriendNotice('That is your own Friend Code.');
      return;
    }
    setFriendBusy(true);
    setFriendNotice(null);
    try {
      const target = await lookupRunnerByFriendCode(cleaned);
      if (!target) {
        setFriendNotice(`No runner found with Friend Code ${cleaned}.`);
        return;
      }
      const res = await sendFriendRequest(
        {
          uid,
          displayName,
          outfitId: save.selectedOutfit,
          level: save.level,
        },
        target
      );
      sound.rareCollectible();
      if (res === 'already_friends') {
        setFriendNotice(`${target.displayName} is already on your Friends list.`);
      } else if (res === 'already_pending') {
        setFriendNotice(`A friend request with ${target.displayName} is already pending.`);
      } else {
        setFriendNotice(`Friend request sent to ${target.displayName}!`);
        setFriendCodeInput('');
        onClearPendingUrlCodes();
      }
    } catch (err) {
      setFriendNotice(err instanceof Error ? err.message : 'Could not send friend request.');
    } finally {
      setFriendBusy(false);
    }
  };

  const handleCreateParty = async () => {
    setPartyBusy(true);
    setPartyNotice(null);
    try {
      const defaultStage =
        STAGES.find((s) => s.type !== 'SECRET' && !save.completedStages[s.id]) || STAGES[0];
      await createPartyRoom(
        { uid, displayName, outfitId: save.selectedOutfit, level: save.level },
        defaultStage.id,
        save.settings.renderMode
      );
      sound.rareCollectible();
    } catch (err) {
      setPartyNotice(err instanceof Error ? err.message : 'Could not create party.');
    } finally {
      setPartyBusy(false);
    }
  };

  const handleJoinParty = async (e: React.FormEvent) => {
    e.preventDefault();
    setPartyBusy(true);
    setPartyNotice(null);
    try {
      await joinPartyByCode(
        { uid, displayName, outfitId: save.selectedOutfit, level: save.level },
        partyCodeInput
      );
      sound.checkpoint();
      setPartyCodeInput('');
      onClearPendingUrlCodes();
    } catch (err) {
      setPartyNotice(err instanceof Error ? err.message : 'Could not join party.');
    } finally {
      setPartyBusy(false);
    }
  };

  const handleJoinInvite = async (inv: PartyInviteRecord) => {
    setPartyBusy(true);
    setPartyNotice(null);
    try {
      await respondToPartyInvite(inv.id, 'accepted');
      await joinPartyByCode(
        { uid, displayName, outfitId: save.selectedOutfit, level: save.level },
        inv.partyId
      );
      sound.checkpoint();
    } catch (err) {
      setPartyNotice(err instanceof Error ? err.message : 'Could not join invited party.');
    } finally {
      setPartyBusy(false);
    }
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeParty || !chatInput.trim()) return;
    const msg = chatInput;
    setChatInput('');
    await sendPartyMessage(activeParty, { uid, displayName }, msg, 'chat');
  };

  const handleSendQuickCallout = async (text: string) => {
    if (!activeParty) return;
    sound.uiClick();
    await sendPartyMessage(activeParty, { uid, displayName }, text, 'callout');
    await updateMyPartyMemberState(activeParty.partyCode, uid, {
      emote: text,
      emoteAt: Date.now(),
    });
  };

  const isLeader = activeParty?.leaderUid === uid;
  const myMember = partyMembers.find((m) => m.uid === uid);
  const selectedPartyStage =
    activeParty?.stageId === 'open_world'
      ? { id: 'open_world', name: '3D Open World Realm' }
      : STAGES.find((s) => s.id === activeParty?.stageId) || STAGES[0];
  const activeMutator = getMutatorDef(activeParty?.mutator);

  const unlockedStagesForParty = STAGES.filter((s) => {
    if (s.type === 'SECRET') {
      return save.collectedKeys.length >= (s.unlockKeysRequired || 1);
    }
    if (s.worldId === 1) return true;
    return Boolean(save.completedStages[`w${s.worldId - 1}_boss`]);
  });

  const baseShareUrl =
    typeof window !== 'undefined' ? `${window.location.origin}${window.location.pathname}` : '';

  return (
    <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-8 space-y-8">
      {/* Page Header & Runner Card */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch border-b border-slate-800 pb-6">
        <div className="lg:col-span-7 flex flex-col justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-amber-400 mb-1">
              Connected Multiplayer Hub
            </p>
            <h1 className="text-3xl font-display font-bold text-white tracking-tight">
              Friends & Co-op Party
            </h1>
            <p className="text-sm text-slate-400 mt-1">
              Add friends with your Friend Code, form squads of up to 4 runners, pick a Party Spice Mutator, and race together in 2D or 3D.
            </p>
          </div>

          <form onSubmit={handleSaveCallsign} className="flex flex-wrap items-end gap-3">
            <div className="flex-1 min-w-[180px] max-w-xs space-y-1">
              <label htmlFor="runner-callsign" className="block text-xs font-medium text-slate-300">
                Your Runner Callsign
              </label>
              <input
                id="runner-callsign"
                type="text"
                maxLength={32}
                minLength={2}
                value={editingName}
                onChange={(e) => setEditingName(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl bg-slate-900 border border-slate-800 text-sm text-white focus:outline-none focus:border-amber-500"
              />
            </div>
            <button
              type="submit"
              disabled={nameSaving || editingName.trim() === displayName || editingName.trim().length < 2}
              className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0"
            >
              {nameSaving ? 'Saving...' : 'Update Name'}
            </button>
          </form>
        </div>

        <div className="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-2xl p-5 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-xs text-slate-400">Your Friend Code</p>
              <p className="text-2xl font-mono font-bold tracking-wider text-amber-300">
                {friendCode}
              </p>
            </div>
            <div className="text-right text-xs text-slate-400">
              <p>
                Level <strong className="font-mono text-white">{save.level}</strong>
              </p>
              <p>
                Worlds <strong className="font-mono text-emerald-300">{save.restoredWorlds.length}/5</strong>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => copyText(friendCode, 'friend_code')}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-100 whitespace-nowrap"
            >
              {copiedFlag === 'friend_code' ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  Code Copied
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  Copy Code
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => copyText(`${baseShareUrl}?friend=${friendCode}`, 'friend_link')}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 text-xs font-medium text-sky-200 whitespace-nowrap"
            >
              {copiedFlag === 'friend_link' ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  Invite Link Copied
                </>
              ) : (
                <>
                  <Link2 className="w-3.5 h-3.5" />
                  Copy Friend Link
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Incoming Party Invites Banner */}
      {partyInvites.length > 0 && (
        <section className="space-y-2.5">
          {partyInvites.map((inv) => (
            <div
              key={inv.id}
              className="bg-amber-500/10 border border-amber-500/30 rounded-2xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-4"
            >
              <div className="text-xs sm:text-sm text-slate-100">
                <strong className="text-amber-300">{inv.fromName}</strong> invited you to{' '}
                <strong>{inv.partyName}</strong> ({inv.stageName} · Code{' '}
                <span className="font-mono text-amber-200">{inv.partyId}</span>)
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={partyBusy}
                  onClick={() => handleJoinInvite(inv)}
                  className="px-3.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold"
                >
                  Join Party
                </button>
                <button
                  type="button"
                  onClick={() => respondToPartyInvite(inv.id, 'declined')}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs"
                >
                  Decline
                </button>
              </div>
            </div>
          ))}
        </section>
      )}

      {/* Main 2-Column Workspace: Left Party Room / Right Friends */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* LEFT COLUMN: LIVE PARTY ROOM */}
        <section className="lg:col-span-7 bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
            <div className="flex items-center gap-2.5">
              <Users className="w-5 h-5 text-amber-400" />
              <div>
                <h2 className="text-xl font-display font-semibold text-white">
                  {activeParty ? activeParty.name : 'Party Lobby'}
                </h2>
                <p className="text-xs text-slate-400">
                  {activeParty
                    ? `Code: ${activeParty.partyCode} · ${partyMembers.length}/4 Runners`
                    : 'Create a squad or enter a 6-character Party Code'}
                </p>
              </div>
            </div>

            {activeParty && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => copyText(activeParty.partyCode, 'party_code')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-mono text-amber-300"
                >
                  {copiedFlag === 'party_code' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {activeParty.partyCode}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    copyText(`${baseShareUrl}?party=${activeParty.partyCode}`, 'party_link')
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200"
                >
                  {copiedFlag === 'party_link' ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Link2 className="w-3.5 h-3.5" />
                  )}
                  Share Link
                </button>
                <button
                  type="button"
                  onClick={() => leaveOrDisbandParty(uid, activeParty)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-950/70 hover:bg-rose-900 text-xs font-medium text-rose-200"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  {isLeader ? 'Disband' : 'Leave'}
                </button>
              </div>
            )}
          </div>

          {!activeParty ? (
            <div className="space-y-6">
              <div className="bg-slate-950 border border-slate-800 rounded-xl p-5 space-y-3">
                <div className="flex items-start gap-3">
                  <Sparkles className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <h3 className="text-sm font-display font-semibold text-white">
                      Party Benefits & Spice Mutators
                    </h3>
                    <p className="text-xs text-slate-400 leading-relaxed">
                      Every party member inside a stage activates <strong className="text-slate-200">Party Aether Link</strong> (+15% Surge rate & +10% Shards per teammate), spawns as a live runner with emotes, and unlocks custom mutators like Turbo Overdrive and Boss Blitz.
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={partyBusy}
                  onClick={handleCreateParty}
                  className="w-full py-3 px-4 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-semibold text-sm transition-colors"
                >
                  {partyBusy ? 'Creating Squad...' : 'Create New Party'}
                </button>
              </div>

              <form onSubmit={handleJoinParty} className="space-y-2">
                <label htmlFor="join-party-code" className="block text-xs font-medium text-slate-300">
                  Join Existing Party by 6-Character Code
                </label>
                <div className="flex gap-2">
                  <input
                    id="join-party-code"
                    type="text"
                    maxLength={6}
                    value={partyCodeInput}
                    onChange={(e) => setPartyCodeInput(normalizeCodeInput(e.target.value).slice(0, 6))}
                    placeholder="e.g. SKY842"
                    className="flex-1 px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 font-mono uppercase tracking-wider text-sm text-white placeholder:text-slate-600 focus:outline-none focus:border-amber-500"
                  />
                  <button
                    type="submit"
                    disabled={partyBusy || partyCodeInput.length < 6}
                    className="px-5 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-slate-950 text-sm font-semibold whitespace-nowrap shrink-0"
                  >
                    Join Party
                  </button>
                </div>
              </form>

              {partyNotice && <p className="text-xs text-rose-400">{partyNotice}</p>}
            </div>
          ) : (
            <div className="space-y-6">
              {/* Party Members Roster */}
              <div className="space-y-2.5">
                <p className="text-xs font-medium text-slate-400">Squad Runners ({partyMembers.length}/4)</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {partyMembers.map((member) => {
                    const outfit = OUTFITS.find((o) => o.id === member.outfitId) || OUTFITS[0];
                    const memberIsLeader = member.uid === activeParty.leaderUid;
                    return (
                      <div
                        key={member.uid}
                        className="bg-slate-950 border border-slate-800 rounded-xl p-3.5 flex items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className="w-9 h-9 rounded-lg border border-slate-700 flex items-center justify-center shrink-0"
                            style={{ backgroundColor: outfit.primaryColor }}
                          >
                            <span
                              className="w-4 h-1.5 rounded-full"
                              style={{ backgroundColor: outfit.scarfColor }}
                            />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-sm font-semibold text-white truncate">
                                {member.displayName}
                              </span>
                              {memberIsLeader && <Crown className="w-3.5 h-3.5 text-amber-400 shrink-0" />}
                            </div>
                            <p className="text-xs text-slate-400">
                              Lv.{member.level} ·{' '}
                              <span className={member.ready ? 'text-emerald-400 font-medium' : 'text-amber-300'}>
                                {member.ready ? 'Ready' : 'Preparing'}
                              </span>
                            </p>
                          </div>
                        </div>

                        {isLeader && member.uid !== uid && (
                          <button
                            type="button"
                            onClick={() => kickPartyMember(activeParty, member.uid)}
                            className="p-1.5 rounded-lg bg-slate-900 hover:bg-rose-950 text-slate-400 hover:text-rose-300"
                            title="Remove from party"
                            aria-label="Remove member"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Stage, Mode & Spice Mutator Settings */}
              <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label htmlFor="party-stage" className="block text-xs font-medium text-slate-400">
                      Destination Stage {isLeader ? '' : '(Leader picks)'}
                    </label>
                    <select
                      id="party-stage"
                      disabled={!isLeader}
                      value={activeParty.stageId}
                      onChange={(e) =>
                        updatePartyConfig(activeParty.partyCode, { stageId: e.target.value })
                      }
                      className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-800 text-xs text-white disabled:opacity-70"
                    >
                      <option value="open_world">3D Open World Realm (Free-Roam Co-op)</option>
                      {unlockedStagesForParty.map((s) => (
                        <option key={s.id} value={s.id}>
                          World {s.worldId}: {s.name} ({s.type})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <span className="block text-xs font-medium text-slate-400">
                      Render Dimension
                    </span>
                    <div className="flex items-center gap-1 bg-slate-900 p-1 rounded-lg border border-slate-800">
                      {(['2d', '3d'] as RenderMode[]).map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          disabled={!isLeader}
                          onClick={() =>
                            updatePartyConfig(activeParty.partyCode, { renderMode: mode })
                          }
                          className={`flex-1 py-1.5 rounded-md text-xs font-semibold uppercase transition-colors ${
                            activeParty.renderMode === mode
                              ? 'bg-sky-500 text-slate-950'
                              : 'text-slate-400 hover:text-white'
                          } disabled:opacity-75`}
                        >
                          {mode === '2d' ? '2D Classic' : '3D Mode'}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Party Spice Mutator Selector */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-300">Party Spice Mutator</span>
                    <span className={`font-semibold ${activeMutator.accentClass}`}>
                      {activeMutator.name} ({activeMutator.shortTag})
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                    {PARTY_MUTATORS.map((mut) => (
                      <button
                        key={mut.id}
                        type="button"
                        disabled={!isLeader}
                        onClick={() =>
                          updatePartyConfig(activeParty.partyCode, {
                            mutator: mut.id as PartyMutator,
                          })
                        }
                        className={`px-2 py-2 rounded-lg border text-left transition-colors ${
                          activeParty.mutator === mut.id
                            ? 'bg-slate-800 border-amber-500 text-white'
                            : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                        } disabled:opacity-75`}
                      >
                        <p className="text-[11px] font-semibold truncate">{mut.name}</p>
                        <p className={`text-[10px] ${mut.accentClass}`}>{mut.shortTag}</p>
                      </button>
                    ))}
                  </div>
                  <p className="text-xs text-slate-400">{activeMutator.description}</p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-800">
                  <button
                    type="button"
                    onClick={() =>
                      updateMyPartyMemberState(activeParty.partyCode, uid, {
                        ready: !myMember?.ready,
                      })
                    }
                    className={`px-4 py-2.5 rounded-xl text-xs font-semibold transition-colors ${
                      myMember?.ready
                        ? 'bg-emerald-500/20 border border-emerald-500/40 text-emerald-300'
                        : 'bg-slate-800 hover:bg-slate-700 text-white'
                    }`}
                  >
                    {myMember?.ready ? 'Ready (Click to Unready)' : 'Mark Ready'}
                  </button>

                  {isLeader ? (
                    <button
                      type="button"
                      onClick={async () => {
                        sound.rareCollectible();
                        await updatePartyConfig(activeParty.partyCode, {
                          status: 'playing',
                          runId: (activeParty.runId || 0) + 1,
                        });
                      }}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-sm font-semibold"
                    >
                      <Play className="w-4 h-4 fill-current" />
                      Launch Party Run ({selectedPartyStage.name})
                    </button>
                  ) : (
                    <span className="text-xs text-slate-400">
                      Waiting for <strong className="text-slate-200">{activeParty.leaderName}</strong> to launch...
                    </span>
                  )}
                </div>
              </div>

              {/* Real-time Party Chat & Quick Callouts */}
              <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-300">Squad Comms</span>
                  <div className="flex flex-wrap gap-1.5">
                    {PARTY_QUICK_EMOTES.map((emote) => (
                      <button
                        key={emote}
                        type="button"
                        onClick={() => handleSendQuickCallout(emote)}
                        className="px-2.5 py-1 rounded-md bg-slate-900 hover:bg-slate-800 border border-slate-800 text-[11px] text-amber-300 font-medium"
                      >
                        {emote}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="max-h-40 overflow-y-auto space-y-1.5 pr-1 text-xs">
                  {partyMessages.length === 0 ? (
                    <p className="text-slate-500 py-2">
                      Say hello or tap a quick callout above to coordinate with your squad.
                    </p>
                  ) : (
                    partyMessages.map((msg) => (
                      <div key={msg.id} className="leading-relaxed">
                        <span className="font-semibold text-sky-300">{msg.senderName}: </span>
                        <span
                          className={
                            msg.kind === 'callout' ? 'text-amber-300 font-medium' : 'text-slate-200'
                          }
                        >
                          {msg.text}
                        </span>
                      </div>
                    ))
                  )}
                </div>

                <form onSubmit={handleSendChat} className="flex gap-2">
                  <input
                    type="text"
                    maxLength={240}
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    placeholder="Send a message to your party..."
                    className="flex-1 px-3 py-2 rounded-lg bg-slate-900 border border-slate-800 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
                  />
                  <button
                    type="submit"
                    disabled={!chatInput.trim()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 text-xs font-semibold"
                  >
                    <Send className="w-3.5 h-3.5" />
                    Send
                  </button>
                </form>
              </div>
            </div>
          )}
        </section>

        {/* RIGHT COLUMN: ADD FRIENDS & FRIENDS ROSTER */}
        <section className="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-6 space-y-6">
          <div className="space-y-3 border-b border-slate-800 pb-5">
            <div className="flex items-center gap-2">
              <UserPlus className="w-5 h-5 text-sky-400" />
              <h2 className="text-xl font-display font-semibold text-white">Add Friend</h2>
            </div>

            <form onSubmit={handleAddFriendByCode} className="flex gap-2">
              <input
                type="text"
                maxLength={10}
                value={friendCodeInput}
                onChange={(e) => setFriendCodeInput(normalizeCodeInput(e.target.value))}
                placeholder="Friend Code (e.g. AE7K92M4)"
                className="flex-1 px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-800 font-mono uppercase text-xs sm:text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
              />
              <button
                type="submit"
                disabled={friendBusy || friendCodeInput.length < 6}
                className="px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-slate-950 text-xs font-semibold whitespace-nowrap shrink-0"
              >
                {friendBusy ? 'Sending...' : 'Add Friend'}
              </button>
            </form>
            {friendNotice && <p className="text-xs text-emerald-300">{friendNotice}</p>}
          </div>

          {/* Pending Requests */}
          {(incomingRequests.length > 0 || outgoingRequests.length > 0) && (
            <div className="space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Pending Requests
              </h3>
              <div className="space-y-2">
                {incomingRequests.map((req) => (
                  <div
                    key={req.id}
                    className="bg-slate-950 border border-slate-800 rounded-xl p-3 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-white truncate">{req.fromName}</p>
                      <p className="text-xs text-slate-400">Level {req.fromLevel} wants to connect</p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={async () => {
                          sound.rareCollectible();
                          await respondToFriendRequest(req.id, 'accepted');
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold"
                      >
                        Accept
                      </button>
                      <button
                        type="button"
                        onClick={() => respondToFriendRequest(req.id, 'declined')}
                        className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs"
                      >
                        Decline
                      </button>
                    </div>
                  </div>
                ))}

                {outgoingRequests.map((req) => (
                  <div
                    key={req.id}
                    className="bg-slate-950 border border-slate-800 rounded-xl p-3 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-200 truncate">{req.toName}</p>
                      <p className="text-xs text-slate-500">Request pending</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeFriendRequestOrFriendship(req.id)}
                      className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-400 text-xs"
                    >
                      Cancel
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Friends Roster */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                <UserCheck className="w-3.5 h-3.5 text-emerald-400" />
                Friends ({friends.length})
              </h3>
              <span className="text-xs text-slate-500 flex items-center gap-1">
                <Shield className="w-3 h-3" />
                Code Sync
              </span>
            </div>

            {friends.length === 0 ? (
              <div className="bg-slate-950 border border-slate-800 rounded-xl p-5 text-center space-y-1.5">
                <p className="text-sm font-medium text-slate-200">No friends added yet</p>
                <p className="text-xs text-slate-400">
                  Copy your Friend Link above and send it to a friend, or enter their Friend Code to team up.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {friends.map(({ requestId, runner }) => {
                  const outfit = OUTFITS.find((o) => o.id === runner.selectedOutfit) || OUTFITS[0];
                  const inSameParty = Boolean(activeParty && runner.activePartyId === activeParty.partyCode);
                  return (
                    <div
                      key={runner.uid}
                      className="bg-slate-950 border border-slate-800 rounded-xl p-3.5 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className="w-8 h-8 rounded-lg border border-slate-700 flex items-center justify-center shrink-0"
                            style={{ backgroundColor: outfit.primaryColor }}
                          >
                            <span
                              className="w-4 h-1.5 rounded-full"
                              style={{ backgroundColor: outfit.scarfColor }}
                            />
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-white truncate">
                              {runner.displayName}
                            </p>
                            <p className="text-xs text-slate-400 truncate">
                              Lv.{runner.level} · {runner.restoredWorldsCount}/5 Worlds · {runner.statusText}
                            </p>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => removeFriendRequestOrFriendship(requestId)}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-slate-900 shrink-0"
                          title="Remove Friend"
                          aria-label="Remove Friend"
                        >
                          <UserMinus className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-900">
                        <span className="text-[11px] font-mono text-slate-500">
                          {runner.friendCode}
                        </span>

                        <div className="flex items-center gap-2">
                          {activeParty && !inSameParty && (
                            <button
                              type="button"
                              onClick={async () => {
                                sound.uiClick();
                                await sendPartyInvite(
                                  activeParty,
                                  { uid, displayName },
                                  runner.uid,
                                  selectedPartyStage.name
                                );
                                setFriendNotice(`Party invite sent to ${runner.displayName}!`);
                                window.setTimeout(() => setFriendNotice(null), 2500);
                              }}
                              className="px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold"
                            >
                              Invite to Party
                            </button>
                          )}

                          {!activeParty && runner.activePartyId && (
                            <button
                              type="button"
                              onClick={async () => {
                                setPartyBusy(true);
                                try {
                                  await joinPartyByCode(
                                    {
                                      uid,
                                      displayName,
                                      outfitId: save.selectedOutfit,
                                      level: save.level,
                                    },
                                    runner.activePartyId
                                  );
                                  sound.checkpoint();
                                } catch (err) {
                                  setPartyNotice(
                                    err instanceof Error ? err.message : 'Could not join party.'
                                  );
                                } finally {
                                  setPartyBusy(false);
                                }
                              }}
                              className="px-2.5 py-1 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold"
                            >
                              Join {runner.activePartyId}
                            </button>
                          )}

                          {inSameParty && (
                            <span className="text-xs text-emerald-400 font-medium">In Your Party</span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
