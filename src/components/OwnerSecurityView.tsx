import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Crown,
  Flag,
  Search,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { sound } from '../game/sound';
import {
  AccountFlagRecord,
  AccountScanSummary,
  AntiCheatIncident,
  FeedbackEntry,
  PublicRunner,
} from '../game/types';
import {
  lookupRunnerByFriendCode,
  setAccountFlag,
  subscribeOwnerSecurityDashboard,
  updateAntiCheatLogStatus,
  updateCloudFeedback,
} from '../services/firebaseSocial';

interface OwnerSecurityViewProps {
  ownerUid: string;
  ownerName: string;
  ownerEmail: string;
  scanSummary: AccountScanSummary;
}

export const OwnerSecurityView: React.FC<OwnerSecurityViewProps> = ({
  ownerUid,
  ownerName,
  ownerEmail,
  scanSummary,
}) => {
  const [runners, setRunners] = useState<PublicRunner[]>([]);
  const [logs, setLogs] = useState<AntiCheatIncident[]>([]);
  const [flags, setFlags] = useState<Record<string, AccountFlagRecord>>({});
  const [feedbackList, setFeedbackList] = useState<FeedbackEntry[]>([]);
  const [tab, setTab] = useState<'scanner' | 'anticheat' | 'feedback'>('scanner');

  const [scanCodeInput, setScanCodeInput] = useState('');
  const [scanResult, setScanResult] = useState<PublicRunner | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);

  const [flagReason, setFlagReason] = useState('Manual security review required');
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    const unsub = subscribeOwnerSecurityDashboard({
      onRunners: setRunners,
      onLogs: setLogs,
      onFlags: setFlags,
      onAllFeedback: setFeedbackList,
    });
    return () => unsub();
  }, []);

  const handleScanCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!scanCodeInput.trim()) return;
    sound.uiClick();
    setScanning(true);
    setScanError(null);
    setScanResult(null);
    try {
      const found = await lookupRunnerByFriendCode(scanCodeInput);
      if (!found) {
        setScanError('No account matched that Friend Code.');
      } else {
        setScanResult(found);
      }
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'Scan failed.');
    } finally {
      setScanning(false);
    }
  };

  const handleToggleFlag = async (runner: PublicRunner) => {
    if (runner.uid === ownerUid) return;
    sound.uiClick();
    setBusyId(runner.uid);
    const currentlyFlagged = Boolean(flags[runner.uid]?.flagged);
    try {
      await setAccountFlag(
        runner.uid,
        ownerUid,
        !currentlyFlagged,
        currentlyFlagged ? '' : flagReason
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleIncidentAction = async (
    logId: string,
    status: AntiCheatIncident['status'],
    actionTaken: string
  ) => {
    sound.uiClick();
    setBusyId(logId);
    try {
      await updateAntiCheatLogStatus(logId, status, actionTaken);
    } finally {
      setBusyId(null);
    }
  };

  const openIncidents = logs.filter((l) => l.status === 'open').length;
  const flaggedCount = Object.values(flags).filter((f) => f.flagged).length;

  return (
    <div className="max-w-[1200px] mx-auto px-6 py-8 space-y-8">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-800 pb-6">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs text-amber-400">
            <Crown className="w-3.5 h-3.5" />
            <span>Verified Owner Account</span>
            <span aria-hidden="true">·</span>
            <span>{ownerEmail}</span>
          </div>
          <h1 className="text-3xl font-display font-bold text-white tracking-tight">
            Account Scanner & Anti-Cheat Center
          </h1>
          <p className="text-sm text-slate-400">
            Scan player accounts to verify Owner vs Player roles, inspect live anti-cheat triggers, and triage global bug & idea submissions.
          </p>
        </div>

        <div className="flex items-center gap-6 text-sm shrink-0">
          <div>
            <span className="text-slate-400 mr-2">Accounts</span>
            <span className="font-mono tabular-nums font-semibold text-white">
              {runners.length}
            </span>
          </div>
          <div>
            <span className="text-slate-400 mr-2">Open Alerts</span>
            <span className={`font-mono tabular-nums font-semibold ${openIncidents > 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
              {openIncidents}
            </span>
          </div>
          <div>
            <span className="text-slate-400 mr-2">Flagged</span>
            <span className="font-mono tabular-nums font-semibold text-amber-300">
              {flaggedCount}
            </span>
          </div>
        </div>
      </div>

      {/* Verified Identity & Active Safeguards Bar */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <p className="text-sm font-semibold text-white">
              Active Session Scan: {ownerName} — Role Verified as Owner
            </p>
            <p className="text-xs text-slate-400">
              Email Verified: {scanSummary.verifiedEmail ? 'Yes' : 'No'} · Server Role Anchor: {scanSummary.adminDocVerified ? 'Verified' : 'Rule-Anchored'} · Save Signature: {scanSummary.saveIntegrityValid ? 'Intact' : 'Sanitized'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800 shrink-0">
          {(
            [
              { id: 'scanner', label: 'Account Scanner' },
              { id: 'anticheat', label: `Anti-Cheat Alerts (${logs.length})` },
              { id: 'feedback', label: `Player Reports (${feedbackList.length})` },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                sound.uiClick();
                setTab(item.id);
              }}
              className={`px-3.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                tab === item.id
                  ? 'bg-amber-500 text-slate-950 font-semibold'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'scanner' && (
        <div className="space-y-6">
          {/* Quick Friend-Code Account Scan */}
          <form
            onSubmit={handleScanCode}
            className="bg-slate-900 border border-slate-800 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-end gap-3"
          >
            <div className="flex-1 space-y-1.5">
              <label className="block text-xs font-medium text-slate-300">
                Scan Account by Friend Code
              </label>
              <input
                type="text"
                value={scanCodeInput}
                onChange={(e) => setScanCodeInput(e.target.value.toUpperCase())}
                placeholder="Enter Friend Code (e.g. AE9K4M2P)"
                maxLength={10}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm font-mono uppercase text-white placeholder:text-slate-600 focus:outline-none focus:border-sky-500"
              />
            </div>
            <button
              type="submit"
              disabled={scanning || scanCodeInput.trim().length < 6}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-slate-950 text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              <Search className="w-4 h-4" />
              {scanning ? 'Scanning...' : 'Scan Account'}
            </button>
          </form>

          {scanError && (
            <p className="text-xs text-rose-400 px-1">{scanError}</p>
          )}

          {scanResult && (
            <div className="bg-slate-900 border border-sky-500/40 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs text-slate-400">
                  <span className={scanResult.role === 'owner' ? 'text-amber-400 font-semibold' : 'text-sky-400 font-semibold'}>
                    {scanResult.role === 'owner' ? 'Owner Account' : 'Player Account'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">{scanResult.friendCode}</span>
                  <span aria-hidden="true">·</span>
                  <span>Level {scanResult.level}</span>
                </div>
                <p className="text-lg font-display font-semibold text-white">
                  {scanResult.displayName}
                </p>
                <p className="text-xs text-slate-400">
                  Shards: {scanResult.aetherShards} · Worlds Restored: {scanResult.restoredWorldsCount}/5 · {scanResult.statusText}
                </p>
              </div>
              {scanResult.uid !== ownerUid && (
                <button
                  type="button"
                  disabled={busyId === scanResult.uid}
                  onClick={() => handleToggleFlag(scanResult)}
                  className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    flags[scanResult.uid]?.flagged
                      ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                      : 'bg-rose-600 hover:bg-rose-500 text-white'
                  }`}
                >
                  <Flag className="w-3.5 h-3.5" />
                  {flags[scanResult.uid]?.flagged ? 'Clear Account Flag' : 'Flag Account'}
                </button>
              )}
            </div>
          )}

          {/* Flag Reason Input + Roster */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
            <div className="p-5 border-b border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-display font-semibold text-white">
                  Scanned Runner Accounts
                </h2>
                <p className="text-xs text-slate-400">
                  Server-verified Owner vs Player role directory and live anti-cheat standings.
                </p>
              </div>
              <input
                type="text"
                value={flagReason}
                onChange={(e) => setFlagReason(e.target.value)}
                maxLength={120}
                aria-label="Default flag reason"
                className="sm:w-72 px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-200 focus:outline-none focus:border-amber-500"
              />
            </div>

            <div className="divide-y divide-slate-800">
              {runners.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-400">
                  No runner accounts scanned yet.
                </div>
              ) : (
                runners.map((r) => {
                  const isRowOwner = r.role === 'owner';
                  const flagInfo = flags[r.uid];
                  const userAlerts = logs.filter((l) => l.uid === r.uid && l.status === 'open').length;

                  return (
                    <div
                      key={r.uid}
                      className="p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          {isRowOwner ? (
                            <Crown className="w-4 h-4 text-amber-400 shrink-0" />
                          ) : (
                            <UserCheck className="w-4 h-4 text-sky-400 shrink-0" />
                          )}
                          <span className="text-sm font-semibold text-white truncate">
                            {r.displayName}
                          </span>
                          <span className="text-xs text-slate-500" aria-hidden="true">·</span>
                          <span className={`text-xs font-medium ${isRowOwner ? 'text-amber-300' : 'text-sky-300'}`}>
                            {isRowOwner ? 'Owner' : 'Player'}
                          </span>
                          <span className="text-xs text-slate-500" aria-hidden="true">·</span>
                          <span className="text-xs font-mono text-slate-400">{r.friendCode}</span>
                          {flagInfo?.flagged && (
                            <>
                              <span className="text-xs text-slate-500" aria-hidden="true">·</span>
                              <span className="text-xs font-semibold text-rose-400">Flagged</span>
                            </>
                          )}
                        </div>
                        <p className="text-xs text-slate-400 font-mono tabular-nums">
                          Lv.{r.level} · {r.aetherShards} Shards · {r.restoredWorldsCount}/5 Worlds · {userAlerts} open alerts · {r.statusText}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {r.uid !== ownerUid && (
                          <button
                            type="button"
                            disabled={busyId === r.uid}
                            onClick={() => handleToggleFlag(r)}
                            className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                              flagInfo?.flagged
                                ? 'bg-slate-800 hover:bg-slate-700 text-emerald-300'
                                : 'bg-rose-950/70 hover:bg-rose-900 border border-rose-800/70 text-rose-200'
                            }`}
                          >
                            {flagInfo?.flagged ? 'Clear Flag' : 'Flag Player'}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {tab === 'anticheat' && (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
          <div className="p-5 border-b border-slate-800">
            <h2 className="text-base font-display font-semibold text-white">
              Anti-Cheat Anomaly Log
            </h2>
            <p className="text-xs text-slate-400">
              Automatic triggers from physics velocity bounds, air-time monitors, clock drift checks, and save integrity validation.
            </p>
          </div>
          {logs.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <CheckCircle2 className="w-8 h-8 text-emerald-400 mx-auto" />
              <p className="text-sm font-medium text-white">All accounts clean</p>
              <p className="text-xs text-slate-400">
                No speed, teleport, clock, or save tampering anomalies recorded.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-800">
              {logs.map((log) => (
                <div
                  key={log.id}
                  className="p-4 sm:px-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      {log.severity === 'high' || log.severity === 'critical' ? (
                        <ShieldAlert className="w-4 h-4 text-rose-400" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-amber-400" />
                      )}
                      <span className="font-semibold text-white">{log.displayName}</span>
                      <span className="text-slate-500" aria-hidden="true">·</span>
                      <span className="font-mono text-rose-300">{log.category}</span>
                      <span className="text-slate-500" aria-hidden="true">·</span>
                      <span className="text-slate-400">{log.stageOrZone}</span>
                      <span className="text-slate-500" aria-hidden="true">·</span>
                      <span className={log.status === 'open' ? 'text-amber-300 font-medium' : 'text-emerald-400 font-medium'}>
                        {log.status}
                      </span>
                    </div>
                    <p className="text-sm text-slate-200">{log.detail}</p>
                    <p className="text-xs text-slate-400">
                      Shield response: {log.actionTaken} · {new Date(log.createdAtMs).toLocaleString()}
                    </p>
                  </div>

                  {log.status === 'open' && (
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={busyId === log.id}
                        onClick={() => handleIncidentAction(log.id, 'reviewed', 'Reviewed & verified by Owner')}
                        className="px-3.5 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold whitespace-nowrap"
                      >
                        Mark Reviewed
                      </button>
                      <button
                        type="button"
                        disabled={busyId === log.id}
                        onClick={() => handleIncidentAction(log.id, 'dismissed', 'Dismissed false positive by Owner')}
                        className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium whitespace-nowrap"
                      >
                        Dismiss
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'feedback' && (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
          <div className="p-5 border-b border-slate-800">
            <h2 className="text-base font-display font-semibold text-white">
              All Player Bugs & Ideas
            </h2>
            <p className="text-xs text-slate-400">
              Owner triage view across submitted bug reports and feature suggestions.
            </p>
          </div>
          {feedbackList.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-400">
              No player reports submitted yet.
            </div>
          ) : (
            <div className="divide-y divide-slate-800">
              {feedbackList.map((fb) => {
                const nextMap: Record<FeedbackEntry['status'], FeedbackEntry['status']> = {
                  Open: 'Planned',
                  Planned: 'Resolved',
                  Resolved: 'Open',
                };
                return (
                  <div
                    key={fb.id}
                    className="p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                        <span className={fb.kind === 'bug' ? 'text-rose-300 font-semibold' : 'text-sky-300 font-semibold'}>
                          {fb.kind === 'bug' ? 'Bug' : 'Idea'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{fb.area}</span>
                        <span aria-hidden="true">·</span>
                        <span>By {fb.author}</span>
                        <span aria-hidden="true">·</span>
                        <span className="text-amber-300">{fb.status}</span>
                      </div>
                      <p className="text-sm font-semibold text-white">{fb.title}</p>
                      <p className="text-xs text-slate-300">{fb.description}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        sound.uiClick();
                        void updateCloudFeedback(fb.id, { status: nextMap[fb.status] });
                      }}
                      className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-medium whitespace-nowrap shrink-0"
                    >
                      Set {nextMap[fb.status]}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
