import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  Unsubscribe,
  updateDoc,
  where,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  inspectSaveIntegrity,
  isVerifiedOwnerEmail,
  resolveAccountRole,
  signSaveWithIntegrity,
} from '../game/antiCheat';
import { normalizeSave } from '../game/progression';
import {
  AccountFlagRecord,
  AccountRole,
  AccountScanSummary,
  AntiCheatCategory,
  AntiCheatIncident,
  AntiCheatSeverity,
  FeedbackEntry,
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

export interface EnsuredAccount {
  uid: string;
  displayName: string;
  email: string;
  photoURL: string;
  friendCode: string;
  role: AccountRole;
  scanSummary: AccountScanSummary;
  save: PlayerSave;
}

export interface SavedRunnerProfile {
  uid: string;
  displayName: string;
  email: string;
  friendCode: string;
  role: AccountRole;
  provider: 'google' | 'password';
  lastUsedAt: string;
}

const SAVED_RUNNERS_STORAGE_KEY = 'pnh_saved_runners_v1';
let pendingRegistrationCallsign: string | null = null;

export function setPendingRegistrationCallsign(name: string | null): void {
  pendingRegistrationCallsign = name ? sanitizeDisplayName(name, '') || null : null;
}

export function consumePendingRegistrationCallsign(): string | null {
  const value = pendingRegistrationCallsign;
  pendingRegistrationCallsign = null;
  return value;
}

export function detectAuthProvider(user: User): 'google' | 'password' {
  const isGoogle = user.providerData?.some((p) => p?.providerId === 'google.com');
  return isGoogle ? 'google' : 'password';
}

export function loadSavedRunnerProfiles(): SavedRunnerProfile[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(SAVED_RUNNERS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is SavedRunnerProfile =>
          Boolean(
            item &&
              typeof item === 'object' &&
              typeof (item as SavedRunnerProfile).uid === 'string' &&
              typeof (item as SavedRunnerProfile).email === 'string' &&
              typeof (item as SavedRunnerProfile).displayName === 'string'
          )
      )
      .slice(0, 5);
  } catch {
    return [];
  }
}

export function upsertSavedRunnerProfile(
  ensured: EnsuredAccount,
  provider: 'google' | 'password'
): SavedRunnerProfile[] {
  if (typeof window === 'undefined') return [];
  const nextEntry: SavedRunnerProfile = {
    uid: ensured.uid,
    displayName: ensured.displayName,
    email: ensured.email,
    friendCode: ensured.friendCode,
    role: ensured.role,
    provider,
    lastUsedAt: new Date().toISOString(),
  };
  const existing = loadSavedRunnerProfiles().filter(
    (p) => p.uid !== ensured.uid && p.email.toLowerCase() !== ensured.email.toLowerCase()
  );
  const updated = [nextEntry, ...existing].slice(0, 5);
  try {
    window.localStorage.setItem(SAVED_RUNNERS_STORAGE_KEY, JSON.stringify(updated));
  } catch {
    // Ignore storage quota issues cleanly
  }
  return updated;
}

export function removeSavedRunnerProfile(uid: string): SavedRunnerProfile[] {
  if (typeof window === 'undefined') return [];
  const updated = loadSavedRunnerProfiles().filter((p) => p.uid !== uid);
  try {
    window.localStorage.setItem(SAVED_RUNNERS_STORAGE_KEY, JSON.stringify(updated));
  } catch {
    // Ignore storage issues
  }
  return updated;
}

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function sanitizeDisplayName(raw: string, fallback = 'Aetheria Runner'): string {
  const cleaned = raw.replace(/\s+/g, ' ').trim().slice(0, 32);
  return cleaned.length >= 2 ? cleaned : fallback;
}

export function sanitizeIdSegment(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
}

export function generateDeterministicFriendCode(uid: string): string {
  let hash = 0;
  for (let i = 0; i < uid.length; i++) {
    hash = (hash * 31 + uid.charCodeAt(i)) >>> 0;
  }
  let code = 'AE';
  for (let i = 0; i < 6; i++) {
    code += CODE_CHARS[(hash >>> (i * 5)) % CODE_CHARS.length];
  }
  return code;
}

export function generatePartyCode(): string {
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  }
  return code;
}

export function normalizeCodeInput(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
}

function stripUndefined<T>(obj: T): T {
  return JSON.parse(JSON.stringify(obj)) as T;
}

function sanitizeSaveForCloud(save: PlayerSave): PlayerSave {
  const cleanGhosts: PlayerSave['ghosts'] = {};
  for (const [stageId, ghost] of Object.entries(save.ghosts || {})) {
    cleanGhosts[stageId] = {
      ...ghost,
      runnerName: sanitizeDisplayName(ghost.runnerName || 'Kai', 'Kai'),
      frames: (ghost.frames || []).slice(0, 260),
    };
  }
  return stripUndefined({
    ...save,
    level: Math.max(1, Math.min(999, Math.round(save.level || 1))),
    xp: Math.max(0, Math.round(save.xp || 0)),
    aetherShards: Math.max(0, Math.round(save.aetherShards || 0)),
    starTokens: Math.max(0, Math.round(save.starTokens || 0)),
    achievementPoints: Math.max(0, Math.round(save.achievementPoints || 0)),
    selectedOutfit: (save.selectedOutfit || 'emerald_nomad').slice(0, 40),
    ghosts: cleanGhosts,
    lastSavedAt: save.lastSavedAt || new Date().toISOString(),
  });
}

function timestampToMs(ts: unknown): number {
  if (ts instanceof Timestamp) return ts.toMillis();
  if (ts && typeof ts === 'object' && 'toMillis' in ts && typeof (ts as Timestamp).toMillis === 'function') {
    return (ts as Timestamp).toMillis();
  }
  return Date.now();
}

export async function ensureUserAccount(
  user: User,
  localSave: PlayerSave
): Promise<EnsuredAccount> {
  const uid = user.uid;
  const userPath = `users/${uid}`;
  const runnerPath = `runners/${uid}`;
  const pendingName = consumePendingRegistrationCallsign();

  try {
    const userRef = doc(db, 'users', uid);
    const snap = await getDoc(userRef);

    const fallbackName = sanitizeDisplayName(
      user.displayName || pendingName || (user.email ? user.email.split('@')[0] : 'Aetheria Runner')
    );
    const email = (user.email || `${uid}@aetheria.app`).slice(0, 120);
    const photoURL = (user.photoURL || '').slice(0, 500);

    // 1. Account Security & Ownership Scan
    let adminDocVerified = false;
    if (isVerifiedOwnerEmail(user.email, user.emailVerified)) {
      await setDoc(doc(db, 'admins', uid), {
        uid,
        email,
        role: 'owner',
        verifiedAt: serverTimestamp(),
      }).catch(() => undefined);
      adminDocVerified = true;
    } else {
      const adminSnap = await getDoc(doc(db, 'admins', uid)).catch(() => null);
      adminDocVerified = Boolean(adminSnap?.exists());
    }

    const role: AccountRole = resolveAccountRole(user.email, user.emailVerified, adminDocVerified);

    // Check any Owner moderation flags on this account
    const flagSnap = await getDoc(doc(db, 'accountFlags', uid)).catch(() => null);
    const flagData = flagSnap?.exists() ? (flagSnap.data() as Record<string, unknown>) : null;
    const isFlagged = Boolean(flagData?.flagged);
    const flagReason = String(flagData?.reason || '');

    if (snap.exists()) {
      const data = snap.data() as Record<string, unknown>;
      const friendCode =
        typeof data.friendCode === 'string' && /^[A-Z0-9]{6,10}$/.test(data.friendCode)
          ? data.friendCode
          : generateDeterministicFriendCode(uid);
      const displayName = sanitizeDisplayName(String(data.displayName || fallbackName), fallbackName);
      const normalized = normalizeSave((data.save as Partial<PlayerSave>) || localSave);
      const integrity = inspectSaveIntegrity(normalized, false);
      const cloudSave = integrity.sanitized;

      if (!integrity.valid && integrity.reason) {
        void createAntiCheatLog(uid, displayName, {
          category: 'save_tamper',
          severity: 'high',
          detail: integrity.reason,
          stageOrZone: 'Account Scan',
          actionTaken: 'Sanitized and re-signed cloud save bounds',
        });
      }

      if (data.role !== role) {
        await updateDoc(userRef, {
          role,
          save: sanitizeSaveForCloud(cloudSave),
          updatedAt: serverTimestamp(),
        }).catch((err) => handleFirestoreError(err, OperationType.UPDATE, userPath));
      }

      // Ensure friendCode index & public runner card stay fresh
      await setDoc(
        doc(db, 'friendCodes', friendCode),
        {
          code: friendCode,
          uid,
          displayName,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      ).catch((err) => handleFirestoreError(err, OperationType.WRITE, `friendCodes/${friendCode}`));

      const runnerSnap = await getDoc(doc(db, 'runners', uid));
      const existingPartyId = runnerSnap.exists()
        ? String((runnerSnap.data() as Record<string, unknown>).activePartyId || '')
        : '';

      await setDoc(doc(db, 'runners', uid), {
        uid,
        displayName,
        friendCode,
        role,
        selectedOutfit: cloudSave.selectedOutfit.slice(0, 40),
        level: Math.max(1, Math.min(200, Math.round(cloudSave.level))),
        restoredWorldsCount: Math.max(0, Math.min(5, cloudSave.restoredWorlds.length)),
        achievementPoints: Math.max(0, Math.min(5000, Math.round(cloudSave.achievementPoints))),
        aetherShards: Math.max(0, Math.min(500000, Math.round(cloudSave.aetherShards))),
        activePartyId: existingPartyId.slice(0, 24),
        statusText: existingPartyId ? `In Party ${existingPartyId}` : 'Online in Aetheria',
        updatedAt: serverTimestamp(),
      }).catch((err) => handleFirestoreError(err, OperationType.WRITE, runnerPath));

      return {
        uid,
        displayName,
        email,
        photoURL: typeof data.photoURL === 'string' ? data.photoURL : photoURL,
        friendCode,
        role,
        scanSummary: {
          role,
          verifiedEmail: Boolean(user.emailVerified),
          adminDocVerified,
          saveIntegrityValid: integrity.valid,
          flagged: isFlagged,
          flagReason,
          scannedAtIso: new Date().toISOString(),
        },
        save: cloudSave,
      };
    }

    // First sign-in: bootstrap new account from any existing local save (integrity-checked)
    const friendCode = generateDeterministicFriendCode(uid);
    const integrity = inspectSaveIntegrity(localSave, false);
    const initialSave = sanitizeSaveForCloud(signSaveWithIntegrity(integrity.sanitized));

    await setDoc(userRef, {
      uid,
      displayName: fallbackName,
      email,
      ...(photoURL ? { photoURL } : {}),
      friendCode,
      role,
      save: initialSave,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await setDoc(doc(db, 'friendCodes', friendCode), {
      code: friendCode,
      uid,
      displayName: fallbackName,
      updatedAt: serverTimestamp(),
    });

    await setDoc(doc(db, 'runners', uid), {
      uid,
      displayName: fallbackName,
      friendCode,
      role,
      selectedOutfit: initialSave.selectedOutfit.slice(0, 40),
      level: Math.max(1, Math.min(200, Math.round(initialSave.level))),
      restoredWorldsCount: Math.max(0, Math.min(5, initialSave.restoredWorlds.length)),
      achievementPoints: Math.max(0, Math.min(5000, Math.round(initialSave.achievementPoints))),
      aetherShards: Math.max(0, Math.min(500000, Math.round(initialSave.aetherShards))),
      activePartyId: '',
      statusText: 'Online in Aetheria',
      updatedAt: serverTimestamp(),
    });

    return {
      uid,
      displayName: fallbackName,
      email,
      photoURL,
      friendCode,
      role,
      scanSummary: {
        role,
        verifiedEmail: Boolean(user.emailVerified),
        adminDocVerified,
        saveIntegrityValid: integrity.valid,
        flagged: isFlagged,
        flagReason,
        scannedAtIso: new Date().toISOString(),
      },
      save: initialSave,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}

export async function syncCloudSave(
  uid: string,
  displayName: string,
  friendCode: string,
  role: AccountRole,
  save: PlayerSave,
  activePartyId = '',
  statusText = 'Online in Aetheria'
): Promise<void> {
  const integrity = inspectSaveIntegrity(save, false);
  const cleanSave = sanitizeSaveForCloud(integrity.sanitized);
  const safeName = sanitizeDisplayName(displayName);
  const safeParty = activePartyId.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 24);
  const safeStatus = statusText.trim().slice(0, 80) || 'Online in Aetheria';

  try {
    await updateDoc(doc(db, 'users', uid), {
      displayName: safeName,
      friendCode,
      role,
      save: cleanSave,
      updatedAt: serverTimestamp(),
    });

    await setDoc(doc(db, 'runners', uid), {
      uid,
      displayName: safeName,
      friendCode,
      role,
      selectedOutfit: cleanSave.selectedOutfit.slice(0, 40),
      level: Math.max(1, Math.min(200, Math.round(cleanSave.level))),
      restoredWorldsCount: Math.max(0, Math.min(5, cleanSave.restoredWorlds.length)),
      achievementPoints: Math.max(0, Math.min(5000, Math.round(cleanSave.achievementPoints))),
      aetherShards: Math.max(0, Math.min(500000, Math.round(cleanSave.aetherShards))),
      activePartyId: safeParty,
      statusText: safeStatus,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function updateRunnerCallsign(
  uid: string,
  friendCode: string,
  newName: string
): Promise<string> {
  const safeName = sanitizeDisplayName(newName);
  try {
    await updateDoc(doc(db, 'users', uid), {
      displayName: safeName,
      updatedAt: serverTimestamp(),
    });
    await updateDoc(doc(db, 'runners', uid), {
      displayName: safeName,
      updatedAt: serverTimestamp(),
    });
    await updateDoc(doc(db, 'friendCodes', friendCode), {
      displayName: safeName,
      updatedAt: serverTimestamp(),
    });
    return safeName;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function lookupRunnerByFriendCode(rawCode: string): Promise<PublicRunner | null> {
  const code = normalizeCodeInput(rawCode);
  if (!/^[A-Z0-9]{6,10}$/.test(code)) return null;

  try {
    const codeSnap = await getDoc(doc(db, 'friendCodes', code));
    if (!codeSnap.exists()) return null;
    const { uid } = codeSnap.data() as { uid: string };
    const runnerSnap = await getDoc(doc(db, 'runners', uid));
    if (!runnerSnap.exists()) return null;
    return runnerSnap.data() as PublicRunner;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `friendCodes/${code}`);
  }
}

export async function sendFriendRequest(
  me: { uid: string; displayName: string; outfitId: string; level: number },
  target: PublicRunner
): Promise<'sent' | 'already_friends' | 'already_pending'> {
  if (me.uid === target.uid) {
    throw new Error('You cannot add yourself as a friend.');
  }
  const pair = [me.uid, target.uid].sort();
  const requestId = sanitizeIdSegment(`${pair[0]}__${pair[1]}`);
  const reqRef = doc(db, 'friendRequests', requestId);

  try {
    const existingSnap = await getDoc(reqRef);
    if (existingSnap.exists()) {
      const existingData = existingSnap.data() as FriendRequestRecord;
      if (existingData.status === 'accepted') return 'already_friends';
      if (existingData.status === 'pending') return 'already_pending';
      // Previously declined: remove old record before creating a fresh request
      await deleteDoc(reqRef);
    }

    await setDoc(reqRef, {
      id: requestId,
      fromUid: me.uid,
      fromName: sanitizeDisplayName(me.displayName),
      fromOutfit: (me.outfitId || 'emerald_nomad').slice(0, 40),
      fromLevel: Math.max(1, Math.min(999, Math.round(me.level))),
      toUid: target.uid,
      toName: sanitizeDisplayName(target.displayName),
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return 'sent';
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `friendRequests/${requestId}`);
  }
}

export async function respondToFriendRequest(
  requestId: string,
  status: 'accepted' | 'declined'
): Promise<void> {
  try {
    await updateDoc(doc(db, 'friendRequests', requestId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `friendRequests/${requestId}`);
  }
}

export async function removeFriendRequestOrFriendship(requestId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'friendRequests', requestId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `friendRequests/${requestId}`);
  }
}

export function subscribeFriendships(
  uid: string,
  onUpdate: (data: {
    incoming: FriendRequestRecord[];
    outgoing: FriendRequestRecord[];
    friends: Array<{ requestId: string; runner: PublicRunner }>;
  }) => void
): Unsubscribe {
  let incomingDocs: FriendRequestRecord[] = [];
  let outgoingDocs: FriendRequestRecord[] = [];
  const friendUnsubs = new Map<string, Unsubscribe>();
  const friendRunners = new Map<string, PublicRunner>();

  const mapDoc = (d: { id: string; data: () => Record<string, unknown> }): FriendRequestRecord => {
    const raw = d.data();
    return {
      id: String(raw.id || d.id),
      fromUid: String(raw.fromUid || ''),
      fromName: String(raw.fromName || 'Runner'),
      fromOutfit: String(raw.fromOutfit || 'emerald_nomad'),
      fromLevel: Number(raw.fromLevel || 1),
      toUid: String(raw.toUid || ''),
      toName: String(raw.toName || 'Runner'),
      status: (raw.status as FriendRequestRecord['status']) || 'pending',
      createdAtMs: timestampToMs(raw.createdAt),
    };
  };

  const emit = () => {
    const acceptedEdges: Array<{ requestId: string; friendUid: string; fallbackName: string }> = [];
    for (const r of [...incomingDocs, ...outgoingDocs]) {
      if (r.status === 'accepted') {
        const friendUid = r.fromUid === uid ? r.toUid : r.fromUid;
        const fallbackName = r.fromUid === uid ? r.toName : r.fromName;
        if (!acceptedEdges.some((e) => e.friendUid === friendUid)) {
          acceptedEdges.push({ requestId: r.id, friendUid, fallbackName });
        }
      }
    }

    // Sync live listeners for each friend's public runner card
    const activeFriendUids = new Set(acceptedEdges.map((e) => e.friendUid));
    for (const [fUid, unsub] of friendUnsubs.entries()) {
      if (!activeFriendUids.has(fUid)) {
        unsub();
        friendUnsubs.delete(fUid);
        friendRunners.delete(fUid);
      }
    }

    for (const edge of acceptedEdges) {
      if (!friendUnsubs.has(edge.friendUid)) {
        const unsub = onSnapshot(
          doc(db, 'runners', edge.friendUid),
          (snap) => {
            if (snap.exists()) {
              friendRunners.set(edge.friendUid, snap.data() as PublicRunner);
            }
            onUpdate({
              incoming: incomingDocs.filter((r) => r.status === 'pending'),
              outgoing: outgoingDocs.filter((r) => r.status === 'pending'),
              friends: acceptedEdges
                .map((e) => ({
                  requestId: e.requestId,
                  runner:
                    friendRunners.get(e.friendUid) ||
                    ({
                      uid: e.friendUid,
                      displayName: e.fallbackName,
                      friendCode: '------',
                      selectedOutfit: 'emerald_nomad',
                      level: 1,
                      restoredWorldsCount: 0,
                      achievementPoints: 0,
                      aetherShards: 0,
                      activePartyId: '',
                      statusText: 'Aetheria Runner',
                    } as PublicRunner),
                })),
            });
          },
          (err) => handleFirestoreError(err, OperationType.GET, `runners/${edge.friendUid}`)
        );
        friendUnsubs.set(edge.friendUid, unsub);
      }
    }

    onUpdate({
      incoming: incomingDocs.filter((r) => r.status === 'pending'),
      outgoing: outgoingDocs.filter((r) => r.status === 'pending'),
      friends: acceptedEdges.map((e) => ({
        requestId: e.requestId,
        runner:
          friendRunners.get(e.friendUid) ||
          ({
            uid: e.friendUid,
            displayName: e.fallbackName,
            friendCode: '------',
            selectedOutfit: 'emerald_nomad',
            level: 1,
            restoredWorldsCount: 0,
            achievementPoints: 0,
            aetherShards: 0,
            activePartyId: '',
            statusText: 'Aetheria Runner',
          } as PublicRunner),
      })),
    });
  };

  const unsubIncoming = onSnapshot(
    query(collection(db, 'friendRequests'), where('toUid', '==', uid), limit(50)),
    (snap) => {
      incomingDocs = snap.docs.map(mapDoc);
      emit();
    },
    (err) => handleFirestoreError(err, OperationType.LIST, 'friendRequests')
  );

  const unsubOutgoing = onSnapshot(
    query(collection(db, 'friendRequests'), where('fromUid', '==', uid), limit(50)),
    (snap) => {
      outgoingDocs = snap.docs.map(mapDoc);
      emit();
    },
    (err) => handleFirestoreError(err, OperationType.LIST, 'friendRequests')
  );

  return () => {
    unsubIncoming();
    unsubOutgoing();
    for (const u of friendUnsubs.values()) u();
    friendUnsubs.clear();
  };
}

export async function createPartyRoom(
  me: { uid: string; displayName: string; outfitId: string; level: number },
  stageId: string,
  renderMode: RenderMode
): Promise<string> {
  let partyCode = generatePartyCode();
  for (let attempt = 0; attempt < 4; attempt++) {
    const snap = await getDoc(doc(db, 'parties', partyCode));
    if (!snap.exists()) break;
    partyCode = generatePartyCode();
  }

  const partyName = sanitizeDisplayName(`${me.displayName}'s Party`, 'Aetheria Party').slice(0, 40);
  try {
    await setDoc(doc(db, 'parties', partyCode), {
      partyCode,
      leaderUid: me.uid,
      leaderName: sanitizeDisplayName(me.displayName),
      name: partyName,
      stageId,
      renderMode,
      mutator: 'none',
      status: 'lobby',
      runId: 0,
      memberUids: [me.uid],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await setDoc(doc(db, 'parties', partyCode, 'members', me.uid), {
      uid: me.uid,
      partyId: partyCode,
      displayName: sanitizeDisplayName(me.displayName),
      outfitId: (me.outfitId || 'emerald_nomad').slice(0, 40),
      level: Math.max(1, Math.min(200, Math.round(me.level))),
      ready: true,
      x: 0,
      y: 0,
      z: 0,
      facing: 1,
      dashing: false,
      surgeActive: false,
      hp: 4,
      shards: 0,
      finished: false,
      finishTimeMs: 0,
      emote: '',
      emoteAt: 0,
      updatedAt: serverTimestamp(),
    });

    return partyCode;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `parties/${partyCode}`);
  }
}

export async function joinPartyByCode(
  me: { uid: string; displayName: string; outfitId: string; level: number },
  rawCode: string
): Promise<string> {
  const partyCode = normalizeCodeInput(rawCode).slice(0, 6);
  if (!/^[A-Z0-9]{6}$/.test(partyCode)) {
    throw new Error('Party code must be 6 letters or numbers.');
  }

  const partyRef = doc(db, 'parties', partyCode);
  try {
    const snap = await getDoc(partyRef);
    if (!snap.exists()) {
      throw new Error(`No active party found with code ${partyCode}.`);
    }
    const data = snap.data() as PartyRoomRecord;
    if (data.status === 'disbanded') {
      throw new Error('That party has been disbanded.');
    }
    if (!data.memberUids.includes(me.uid)) {
      if (data.memberUids.length >= 4) {
        throw new Error('This party is already full (4/4 runners).');
      }
      await updateDoc(partyRef, {
        memberUids: [...data.memberUids, me.uid],
        updatedAt: serverTimestamp(),
      });
    }

    await setDoc(doc(db, 'parties', partyCode, 'members', me.uid), {
      uid: me.uid,
      partyId: partyCode,
      displayName: sanitizeDisplayName(me.displayName),
      outfitId: (me.outfitId || 'emerald_nomad').slice(0, 40),
      level: Math.max(1, Math.min(200, Math.round(me.level))),
      ready: false,
      x: 0,
      y: 0,
      z: 0,
      facing: 1,
      dashing: false,
      surgeActive: false,
      hp: 4,
      shards: 0,
      finished: false,
      finishTimeMs: 0,
      emote: '',
      emoteAt: 0,
      updatedAt: serverTimestamp(),
    });

    return partyCode;
  } catch (error) {
    if (error instanceof Error && (error.message.includes('Party code') || error.message.includes('active party') || error.message.includes('disbanded') || error.message.includes('full'))) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `parties/${partyCode}`);
  }
}

export async function leaveOrDisbandParty(uid: string, party: PartyRoomRecord): Promise<void> {
  const partyRef = doc(db, 'parties', party.partyCode);
  try {
    if (party.leaderUid === uid) {
      await updateDoc(partyRef, {
        status: 'disbanded',
        updatedAt: serverTimestamp(),
      });
    } else {
      await deleteDoc(doc(db, 'parties', party.partyCode, 'members', uid)).catch(() => undefined);
      await updateDoc(partyRef, {
        memberUids: party.memberUids.filter((id) => id !== uid),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `parties/${party.partyCode}`);
  }
}

export async function kickPartyMember(
  party: PartyRoomRecord,
  targetUid: string
): Promise<void> {
  if (targetUid === party.leaderUid) return;
  try {
    await deleteDoc(doc(db, 'parties', party.partyCode, 'members', targetUid)).catch(() => undefined);
    await updateDoc(doc(db, 'parties', party.partyCode), {
      memberUids: party.memberUids.filter((id) => id !== targetUid),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `parties/${party.partyCode}`);
  }
}

export async function updatePartyConfig(
  partyCode: string,
  patch: Partial<{
    name: string;
    stageId: string;
    renderMode: RenderMode;
    mutator: PartyMutator;
    status: PartyRoomRecord['status'];
    runId: number;
  }>
): Promise<void> {
  try {
    await updateDoc(doc(db, 'parties', partyCode), {
      ...patch,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `parties/${partyCode}`);
  }
}

export async function updateMyPartyMemberState(
  partyCode: string,
  uid: string,
  patch: Partial<
    Pick<
      PartyMemberTelemetry,
      | 'displayName'
      | 'outfitId'
      | 'level'
      | 'ready'
      | 'x'
      | 'y'
      | 'z'
      | 'facing'
      | 'dashing'
      | 'surgeActive'
      | 'hp'
      | 'shards'
      | 'finished'
      | 'finishTimeMs'
      | 'emote'
      | 'emoteAt'
    >
  >
): Promise<void> {
  const safePatch: Record<string, unknown> = { ...patch, updatedAt: serverTimestamp() };
  if (typeof patch.displayName === 'string') {
    safePatch.displayName = sanitizeDisplayName(patch.displayName);
  }
  if (typeof patch.z === 'number') {
    safePatch.z = Math.max(-5000, Math.min(5000, Number(patch.z.toFixed(2))));
  }
  if (typeof patch.hp === 'number') {
    safePatch.hp = Math.max(0, Math.min(20, Math.round(patch.hp)));
  }
  if (typeof patch.shards === 'number') {
    safePatch.shards = Math.max(0, Math.round(patch.shards));
  }
  if (typeof patch.finishTimeMs === 'number') {
    safePatch.finishTimeMs = Math.max(0, Math.round(patch.finishTimeMs));
  }
  if (typeof patch.emote === 'string') {
    safePatch.emote = patch.emote.slice(0, 24);
  }
  try {
    await updateDoc(doc(db, 'parties', partyCode, 'members', uid), safePatch);
  } catch {
    // Ignore transient updates if party disbanded mid-frame
  }
}

export async function sendPartyMessage(
  party: PartyRoomRecord,
  me: { uid: string; displayName: string },
  text: string,
  kind: 'chat' | 'callout' = 'chat'
): Promise<void> {
  const cleanText = text.trim().slice(0, 240);
  if (!cleanText) return;
  const msgId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  try {
    await setDoc(doc(db, 'parties', party.partyCode, 'messages', msgId), {
      id: msgId,
      partyId: party.partyCode,
      senderUid: me.uid,
      senderName: sanitizeDisplayName(me.displayName),
      text: cleanText,
      kind,
      visibleUids: party.memberUids.slice(0, 4),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `parties/${party.partyCode}/messages/${msgId}`);
  }
}

export async function sendPartyInvite(
  party: PartyRoomRecord,
  me: { uid: string; displayName: string },
  toUid: string,
  stageName: string
): Promise<void> {
  const inviteId = sanitizeIdSegment(`inv_${party.partyCode}_${toUid}`);
  try {
    const existingSnap = await getDoc(doc(db, 'partyInvites', inviteId));
    if (existingSnap.exists()) {
      await deleteDoc(doc(db, 'partyInvites', inviteId));
    }
    await setDoc(doc(db, 'partyInvites', inviteId), {
      id: inviteId,
      partyId: party.partyCode,
      partyName: sanitizeDisplayName(party.name, 'Aetheria Party').slice(0, 40),
      fromUid: me.uid,
      fromName: sanitizeDisplayName(me.displayName),
      toUid,
      stageName: stageName.slice(0, 48) || 'Verdant Valley',
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `partyInvites/${inviteId}`);
  }
}

export async function respondToPartyInvite(
  inviteId: string,
  status: 'accepted' | 'declined'
): Promise<void> {
  try {
    await updateDoc(doc(db, 'partyInvites', inviteId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `partyInvites/${inviteId}`);
  }
}

export function subscribeMyActiveParties(
  uid: string,
  onParty: (party: PartyRoomRecord | null) => void
): Unsubscribe {
  return onSnapshot(
    query(collection(db, 'parties'), where('memberUids', 'array-contains', uid), limit(5)),
    (snap) => {
      const active = snap.docs
        .map((d) => d.data() as PartyRoomRecord)
        .find((p) => p.status !== 'disbanded');
      onParty(active || null);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, 'parties')
  );
}

export function subscribePartyDetails(
  partyCode: string,
  uid: string,
  memberUids: string[],
  onMembers: (members: PartyMemberTelemetry[]) => void,
  onMessages: (messages: PartyMessageRecord[]) => void
): Unsubscribe {
  const membersMap = new Map<string, PartyMemberTelemetry>();
  const memberUnsubs: Unsubscribe[] = [];

  for (const mUid of memberUids.slice(0, 4)) {
    const u = onSnapshot(
      doc(db, 'parties', partyCode, 'members', mUid),
      (snap) => {
        if (snap.exists()) {
          membersMap.set(mUid, snap.data() as PartyMemberTelemetry);
        } else {
          membersMap.delete(mUid);
        }
        onMembers(
          memberUids
            .map((id) => membersMap.get(id))
            .filter((x): x is PartyMemberTelemetry => Boolean(x))
        );
      },
      (err) => handleFirestoreError(err, OperationType.GET, `parties/${partyCode}/members/${mUid}`)
    );
    memberUnsubs.push(u);
  }

  const unsubMessages = onSnapshot(
    query(
      collection(db, 'parties', partyCode, 'messages'),
      where('visibleUids', 'array-contains', uid),
      limit(50)
    ),
    (snap) => {
      const list: PartyMessageRecord[] = snap.docs.map((d) => {
        const raw = d.data() as Record<string, unknown>;
        return {
          id: String(raw.id || d.id),
          partyId: String(raw.partyId || partyCode),
          senderUid: String(raw.senderUid || ''),
          senderName: String(raw.senderName || 'Runner'),
          text: String(raw.text || ''),
          kind: (raw.kind as 'chat' | 'callout') || 'chat',
          visibleUids: (raw.visibleUids as string[]) || [],
          createdAtMs: timestampToMs(raw.createdAt),
        };
      });
      list.sort((a, b) => a.createdAtMs - b.createdAtMs);
      onMessages(list.slice(-40));
    },
    (err) => handleFirestoreError(err, OperationType.LIST, `parties/${partyCode}/messages`)
  );

  return () => {
    for (const u of memberUnsubs) u();
    unsubMessages();
  };
}

export function subscribeIncomingPartyInvites(
  uid: string,
  onInvites: (invites: PartyInviteRecord[]) => void
): Unsubscribe {
  return onSnapshot(
    query(collection(db, 'partyInvites'), where('toUid', '==', uid), limit(20)),
    (snap) => {
      const pending = snap.docs
        .map((d) => d.data() as PartyInviteRecord)
        .filter((inv) => inv.status === 'pending');
      onInvites(pending);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, 'partyInvites')
  );
}

// Cloud Bugs & Ideas Feedback Service
export function subscribeMyFeedback(
  uid: string,
  onEntries: (entries: FeedbackEntry[]) => void
): Unsubscribe {
  return onSnapshot(
    query(collection(db, 'feedback'), where('authorUid', '==', uid), limit(60)),
    (snap) => {
      const list: FeedbackEntry[] = snap.docs.map((d) => {
        const raw = d.data() as Record<string, unknown>;
        const ms = timestampToMs(raw.createdAt);
        return {
          id: String(raw.id || d.id),
          kind: (raw.kind as 'bug' | 'idea') || 'bug',
          title: String(raw.title || ''),
          area: String(raw.area || ''),
          tag: String(raw.tag || ''),
          description: String(raw.description || ''),
          author: String(raw.author || 'Aetheria Runner'),
          createdAt: new Date(ms).toISOString(),
          votes: Number(raw.votes || 1),
          status: (raw.status as FeedbackEntry['status']) || 'Open',
        };
      });
      list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      onEntries(list);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, 'feedback')
  );
}

export async function createCloudFeedback(
  uid: string,
  entry: Omit<FeedbackEntry, 'id' | 'createdAt' | 'votes' | 'status'>
): Promise<void> {
  const id = `fb_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  try {
    await setDoc(doc(db, 'feedback', id), {
      id,
      authorUid: uid,
      kind: entry.kind,
      title: entry.title.trim().slice(0, 120),
      area: entry.area.trim().slice(0, 40),
      tag: entry.tag.trim().slice(0, 40),
      description: entry.description.trim().slice(0, 1200),
      author: sanitizeDisplayName(entry.author, 'Aetheria Runner'),
      votes: 1,
      status: 'Open',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `feedback/${id}`);
  }
}

export async function updateCloudFeedback(
  id: string,
  patch: { votes?: number; status?: FeedbackEntry['status'] }
): Promise<void> {
  try {
    await updateDoc(doc(db, 'feedback', id), {
      ...patch,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `feedback/${id}`);
  }
}

export async function deleteCloudFeedback(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'feedback', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `feedback/${id}`);
  }
}

// Anti-Cheat Telemetry & Owner Security Scanner Services
export async function createAntiCheatLog(
  uid: string,
  displayName: string,
  payload: {
    category: AntiCheatCategory;
    severity: AntiCheatSeverity;
    detail: string;
    stageOrZone: string;
    actionTaken: string;
  }
): Promise<void> {
  const id = sanitizeIdSegment(`ac_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`);
  try {
    await setDoc(doc(db, 'anticheatLogs', id), {
      id,
      uid,
      displayName: sanitizeDisplayName(displayName),
      category: payload.category,
      severity: payload.severity,
      detail: payload.detail.trim().slice(0, 300) || 'Security anomaly recorded',
      stageOrZone: payload.stageOrZone.trim().slice(0, 64) || 'Aetheria',
      actionTaken: payload.actionTaken.trim().slice(0, 120) || 'Normalized state',
      status: 'open',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `anticheatLogs/${id}`);
  }
}

export function subscribeMyAntiCheatLogs(
  uid: string,
  onLogs: (logs: AntiCheatIncident[]) => void
): Unsubscribe {
  return onSnapshot(
    query(collection(db, 'anticheatLogs'), where('uid', '==', uid), limit(30)),
    (snap) => {
      const list: AntiCheatIncident[] = snap.docs.map((d) => {
        const raw = d.data() as Record<string, unknown>;
        return {
          id: String(raw.id || d.id),
          uid: String(raw.uid || ''),
          displayName: String(raw.displayName || 'Runner'),
          category: (raw.category as AntiCheatCategory) || 'speed_anomaly',
          severity: (raw.severity as AntiCheatSeverity) || 'medium',
          detail: String(raw.detail || ''),
          stageOrZone: String(raw.stageOrZone || ''),
          actionTaken: String(raw.actionTaken || ''),
          status: (raw.status as AntiCheatIncident['status']) || 'open',
          createdAtMs: timestampToMs(raw.createdAt),
        };
      });
      list.sort((a, b) => b.createdAtMs - a.createdAtMs);
      onLogs(list);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, 'anticheatLogs')
  );
}

export function subscribeOwnerSecurityDashboard(onData: {
  onRunners: (runners: PublicRunner[]) => void;
  onLogs: (logs: AntiCheatIncident[]) => void;
  onFlags: (flags: Record<string, AccountFlagRecord>) => void;
  onAllFeedback: (entries: FeedbackEntry[]) => void;
}): Unsubscribe {
  const unsubRunners = onSnapshot(
    query(collection(db, 'runners'), limit(60)),
    (snap) => {
      const list = snap.docs.map((d) => d.data() as PublicRunner);
      list.sort((a, b) => (b.role === 'owner' ? 1 : 0) - (a.role === 'owner' ? 1 : 0) || b.level - a.level);
      onData.onRunners(list);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, 'runners')
  );

  const unsubLogs = onSnapshot(
    query(collection(db, 'anticheatLogs'), limit(80)),
    (snap) => {
      const list: AntiCheatIncident[] = snap.docs.map((d) => {
        const raw = d.data() as Record<string, unknown>;
        return {
          id: String(raw.id || d.id),
          uid: String(raw.uid || ''),
          displayName: String(raw.displayName || 'Runner'),
          category: (raw.category as AntiCheatCategory) || 'speed_anomaly',
          severity: (raw.severity as AntiCheatSeverity) || 'medium',
          detail: String(raw.detail || ''),
          stageOrZone: String(raw.stageOrZone || ''),
          actionTaken: String(raw.actionTaken || ''),
          status: (raw.status as AntiCheatIncident['status']) || 'open',
          createdAtMs: timestampToMs(raw.createdAt),
        };
      });
      list.sort((a, b) => b.createdAtMs - a.createdAtMs);
      onData.onLogs(list);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, 'anticheatLogs')
  );

  const unsubFlags = onSnapshot(
    query(collection(db, 'accountFlags'), limit(60)),
    (snap) => {
      const map: Record<string, AccountFlagRecord> = {};
      for (const d of snap.docs) {
        const raw = d.data() as Record<string, unknown>;
        const targetUid = String(raw.uid || d.id);
        map[targetUid] = {
          uid: targetUid,
          flagged: Boolean(raw.flagged),
          reason: String(raw.reason || ''),
          updatedByUid: String(raw.updatedByUid || ''),
          updatedAtMs: timestampToMs(raw.updatedAt),
        };
      }
      onData.onFlags(map);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, 'accountFlags')
  );

  const unsubFeedback = onSnapshot(
    query(collection(db, 'feedback'), limit(60)),
    (snap) => {
      const list: FeedbackEntry[] = snap.docs.map((d) => {
        const raw = d.data() as Record<string, unknown>;
        const ms = timestampToMs(raw.createdAt);
        return {
          id: String(raw.id || d.id),
          kind: (raw.kind as 'bug' | 'idea') || 'bug',
          title: String(raw.title || ''),
          area: String(raw.area || ''),
          tag: String(raw.tag || ''),
          description: String(raw.description || ''),
          author: String(raw.author || 'Aetheria Runner'),
          createdAt: new Date(ms).toISOString(),
          votes: Number(raw.votes || 1),
          status: (raw.status as FeedbackEntry['status']) || 'Open',
        };
      });
      list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      onData.onAllFeedback(list);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, 'feedback')
  );

  return () => {
    unsubRunners();
    unsubLogs();
    unsubFlags();
    unsubFeedback();
  };
}

export async function updateAntiCheatLogStatus(
  logId: string,
  status: AntiCheatIncident['status'],
  actionTaken: string
): Promise<void> {
  try {
    await updateDoc(doc(db, 'anticheatLogs', logId), {
      status,
      actionTaken: actionTaken.trim().slice(0, 120) || 'Reviewed by Owner',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `anticheatLogs/${logId}`);
  }
}

export async function setAccountFlag(
  targetUid: string,
  ownerUid: string,
  flagged: boolean,
  reason: string
): Promise<void> {
  try {
    await setDoc(doc(db, 'accountFlags', targetUid), {
      uid: targetUid,
      flagged,
      reason: reason.trim().slice(0, 200),
      updatedByUid: ownerUid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `accountFlags/${targetUid}`);
  }
}

