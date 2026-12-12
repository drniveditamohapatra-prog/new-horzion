import React, { useRef, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  updateProfile,
} from 'firebase/auth';
import {
  Crown,
  Eye,
  EyeOff,
  KeyRound,
  LogIn,
  Mail,
  ShieldCheck,
  UserPlus,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { auth, signInGoogleQuick } from '../firebase';
import {
  loadSavedRunnerProfiles,
  removeSavedRunnerProfile,
  SavedRunnerProfile,
  sanitizeDisplayName,
  setPendingRegistrationCallsign,
} from '../services/firebaseSocial';
import { TITLE_HERO_IMAGE } from './Portraits';
import { sound } from '../game/sound';

interface AuthGateProps {
  pendingFriendCode?: string | null;
  pendingPartyCode?: string | null;
}

type AuthMode = 'login' | 'register';

function formatAuthError(err: unknown): {
  message: string;
  suggestLoginSwitch?: boolean;
} {
  const raw = err instanceof Error ? err.message : String(err || '');
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: string }).code || '')
      : '';
  const combined = `${code} ${raw}`.toLowerCase();

  if (combined.includes('popup-closed-by-user')) {
    return { message: 'Sign-in popup was closed before completing. Try again when ready.' };
  }
  if (combined.includes('popup-blocked')) {
    return { message: 'Browser blocked the sign-in popup. Allow popups for this site and retry.' };
  }
  if (combined.includes('email-already-in-use')) {
    return {
      message: 'An account with this email already exists. Switch to Log In to sign in fast!',
      suggestLoginSwitch: true,
    };
  }
  if (
    combined.includes('invalid-credential') ||
    combined.includes('wrong-password') ||
    combined.includes('user-not-found')
  ) {
    return {
      message:
        'Email or password did not match. Double-check your password, reset it, or use Continue with Google if you registered with Google.',
    };
  }
  if (combined.includes('invalid-email')) {
    return { message: 'Please enter a valid email address.' };
  }
  if (combined.includes('weak-password')) {
    return { message: 'Password must be at least 6 characters long.' };
  }
  if (combined.includes('too-many-requests')) {
    return { message: 'Too many attempts right now. Wait a moment or sign in with Google.' };
  }
  if (combined.includes('operation-not-allowed')) {
    return {
      message:
        'Email/Password sign-in is not turned on yet in the Firebase Console (Authentication -> Sign-in method). Enable Email/Password there, or use Continue with Google right now.',
    };
  }
  return { message: raw || 'Sign-in could not be completed.' };
}

export const AuthGate: React.FC<AuthGateProps> = ({
  pendingFriendCode,
  pendingPartyCode,
}) => {
  const [mode, setMode] = useState<AuthMode>('login');
  const [savedProfiles, setSavedProfiles] = useState<SavedRunnerProfile[]>(() =>
    loadSavedRunnerProfiles()
  );
  const [selectedQuickProfile, setSelectedQuickProfile] = useState<SavedRunnerProfile | null>(null);

  const [callsign, setCallsign] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [busyAction, setBusyAction] = useState<'none' | 'email' | 'google' | 'reset'>('none');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [suggestLoginSwitch, setSuggestLoginSwitch] = useState(false);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);
  const [imgFailed, setImgFailed] = useState(false);

  const passwordInputRef = useRef<HTMLInputElement | null>(null);
  const busy = busyAction !== 'none';

  const switchMode = (next: AuthMode) => {
    sound.uiClick();
    setMode(next);
    setErrorMsg(null);
    setNoticeMsg(null);
    setSuggestLoginSwitch(false);
    if (next === 'register') {
      setSelectedQuickProfile(null);
    }
  };

  const handleGoogleSignIn = async (hintEmail?: string) => {
    sound.uiClick();
    setBusyAction('google');
    setErrorMsg(null);
    setNoticeMsg(null);
    setSuggestLoginSwitch(false);
    try {
      await signInGoogleQuick(hintEmail);
    } catch (err) {
      const formatted = formatAuthError(err);
      setErrorMsg(formatted.message);
      setBusyAction('none');
    }
  };

  const handleQuickProfileClick = (profile: SavedRunnerProfile) => {
    sound.uiClick();
    setErrorMsg(null);
    setNoticeMsg(null);
    setSuggestLoginSwitch(false);

    if (profile.provider === 'google') {
      void handleGoogleSignIn(profile.email);
      return;
    }

    setMode('login');
    setSelectedQuickProfile(profile);
    setEmail(profile.email);
    setPassword('');
    setNoticeMsg(`Selected ${profile.displayName} (${profile.friendCode}) — enter password to log in.`);
    window.setTimeout(() => {
      passwordInputRef.current?.focus();
    }, 30);
  };

  const handleRemoveQuickProfile = (e: React.MouseEvent, uid: string) => {
    e.stopPropagation();
    sound.uiClick();
    const updated = removeSavedRunnerProfile(uid);
    setSavedProfiles(updated);
    if (selectedQuickProfile?.uid === uid) {
      setSelectedQuickProfile(null);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    sound.uiClick();
    setErrorMsg(null);
    setNoticeMsg(null);
    setSuggestLoginSwitch(false);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setErrorMsg('Please enter a valid email address.');
      return;
    }

    if (mode === 'register') {
      const cleanName = sanitizeDisplayName(callsign, '');
      if (cleanName.length < 2) {
        setErrorMsg('Choose a Runner Callsign with at least 2 characters.');
        return;
      }
      if (password.length < 6) {
        setErrorMsg('Password must be at least 6 characters long.');
        return;
      }
      if (password !== confirmPassword) {
        setErrorMsg('Passwords do not match. Please re-type your password.');
        return;
      }

      setBusyAction('email');
      setPendingRegistrationCallsign(cleanName);
      try {
        const cred = await createUserWithEmailAndPassword(auth, trimmedEmail, password);
        await updateProfile(cred.user, { displayName: cleanName }).catch(() => undefined);
        void sendEmailVerification(cred.user).catch(() => undefined);
      } catch (err) {
        setPendingRegistrationCallsign(null);
        const formatted = formatAuthError(err);
        setErrorMsg(formatted.message);
        setSuggestLoginSwitch(Boolean(formatted.suggestLoginSwitch));
        setBusyAction('none');
      }
      return;
    }

    if (!password) {
      setErrorMsg('Please enter your password.');
      passwordInputRef.current?.focus();
      return;
    }

    setBusyAction('email');
    try {
      await signInWithEmailAndPassword(auth, trimmedEmail, password);
    } catch (err) {
      const formatted = formatAuthError(err);
      setErrorMsg(formatted.message);
      setBusyAction('none');
    }
  };

  const handleResetPassword = async () => {
    sound.uiClick();
    setErrorMsg(null);
    setNoticeMsg(null);
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setErrorMsg('Enter your email above first, then click Forgot password.');
      return;
    }
    setBusyAction('reset');
    try {
      await sendPasswordResetEmail(auth, trimmedEmail);
      setNoticeMsg(`Password reset email sent to ${trimmedEmail}. Check your inbox or spam folder.`);
    } catch (err) {
      const formatted = formatAuthError(err);
      setErrorMsg(formatted.message);
    } finally {
      setBusyAction('none');
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-[1080px] bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden grid grid-cols-1 lg:grid-cols-12">
        <div className="lg:col-span-6 p-6 sm:p-8 flex flex-col justify-between gap-6">
          <div className="space-y-4">
            <p className="text-xs font-medium text-amber-400">
              Project New Horizon: Aetheria · Runner Account Portal
            </p>
            <h1 className="text-3xl font-display font-bold text-white tracking-tight leading-tight">
              {mode === 'login' ? 'Log in to Aetheria' : 'Create your Runner Account'}
            </h1>
            <p className="text-sm text-slate-300 leading-relaxed">
              {mode === 'login'
                ? 'Jump back into your saved worlds, Friend Codes, and 3D Open World co-op parties.'
                : 'Register a free Runner Account in seconds to save progress, add friends, and join 4-player parties.'}
            </p>

            {(pendingFriendCode || pendingPartyCode) && (
              <div className="bg-sky-500/10 border border-sky-500/30 rounded-xl px-4 py-3 text-xs text-sky-200 space-y-1">
                {pendingPartyCode && (
                  <p>
                    Party invite ready: <strong className="font-mono">{pendingPartyCode}</strong> — log in or register to join!
                  </p>
                )}
                {pendingFriendCode && (
                  <p>
                    Friend Code attached: <strong className="font-mono">{pendingFriendCode}</strong>
                  </p>
                )}
              </div>
            )}

            {/* Quick Log In Saved Accounts */}
            {savedProfiles.length > 0 && (
              <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-300">
                    <Zap className="w-3.5 h-3.5" />
                    Quick Log In ({savedProfiles.length})
                  </span>
                  <span className="text-[11px] text-slate-400">
                    1-tap Google or pre-filled email
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {savedProfiles.map((profile) => {
                    const selected = selectedQuickProfile?.uid === profile.uid;
                    return (
                      <div
                        key={profile.uid}
                        role="button"
                        tabIndex={0}
                        onClick={() => !busy && handleQuickProfileClick(profile)}
                        onKeyDown={(ev) => {
                          if ((ev.key === 'Enter' || ev.key === ' ') && !busy) {
                            ev.preventDefault();
                            handleQuickProfileClick(profile);
                          }
                        }}
                        className={`group relative text-left rounded-xl border px-3 py-2.5 cursor-pointer transition-colors ${
                          selected
                            ? 'bg-amber-500/15 border-amber-400'
                            : 'bg-slate-900 hover:bg-slate-800 border-slate-800 hover:border-slate-700'
                        }`}
                      >
                        <button
                          type="button"
                          aria-label={`Remove saved account ${profile.displayName}`}
                          onClick={(ev) => handleRemoveQuickProfile(ev, profile.uid)}
                          className="absolute top-1.5 right-1.5 p-1 rounded text-slate-500 hover:text-rose-300 hover:bg-slate-800 transition-colors"
                        >
                          <X className="w-3 h-3" />
                        </button>
                        <div className="flex items-center gap-2 pr-5">
                          <div className="w-8 h-8 rounded-lg bg-slate-800 border border-slate-700 flex items-center justify-center text-xs font-bold text-amber-300 shrink-0">
                            {profile.displayName.slice(0, 2).toUpperCase()}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1">
                              <span className="text-xs font-semibold text-white truncate">
                                {profile.displayName}
                              </span>
                              {profile.role === 'owner' && (
                                <Crown className="w-3 h-3 text-amber-400 shrink-0" />
                              )}
                            </div>
                            <p className="text-[11px] text-slate-400 truncate">
                              {profile.provider === 'google' ? '1-Tap Google' : 'Password'} ·{' '}
                              <span className="font-mono">{profile.friendCode}</span>
                            </p>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Mode Switch Tabs */}
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-950 border border-slate-800">
              <button
                type="button"
                disabled={busy}
                onClick={() => switchMode('login')}
                className={`inline-flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg text-xs sm:text-sm font-semibold transition-colors ${
                  mode === 'login'
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-300 hover:text-white hover:bg-slate-900'
                }`}
              >
                <LogIn className="w-4 h-4" />
                Log In
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => switchMode('register')}
                className={`inline-flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg text-xs sm:text-sm font-semibold transition-colors ${
                  mode === 'register'
                    ? 'bg-sky-500 text-slate-950'
                    : 'text-slate-300 hover:text-white hover:bg-slate-900'
                }`}
              >
                <UserPlus className="w-4 h-4" />
                Create Account
              </button>
            </div>

            {/* Email + Password Form */}
            <form onSubmit={handleEmailSubmit} className="space-y-3">
              {mode === 'register' && (
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-300">Runner Callsign</span>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={32}
                    disabled={busy}
                    value={callsign}
                    onChange={(e) => setCallsign(e.target.value)}
                    placeholder="e.g. SkyRunner Kai"
                    autoComplete="nickname"
                    className="w-full rounded-xl bg-slate-950 border border-slate-800 focus:border-sky-400 focus:outline-none px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500"
                  />
                </label>
              )}

              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-300">Email Address</span>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="email"
                    required
                    disabled={busy}
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      if (selectedQuickProfile && e.target.value !== selectedQuickProfile.email) {
                        setSelectedQuickProfile(null);
                      }
                    }}
                    placeholder="runner@example.com"
                    autoComplete="email"
                    className="w-full rounded-xl bg-slate-950 border border-slate-800 focus:border-amber-400 focus:outline-none pl-10 pr-3.5 py-2.5 text-sm text-white placeholder:text-slate-500"
                  />
                </div>
              </label>

              <label className="block space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-300">Password</span>
                  {mode === 'login' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleResetPassword}
                      className="text-[11px] text-sky-400 hover:text-sky-300 transition-colors"
                    >
                      {busyAction === 'reset' ? 'Sending...' : 'Forgot password?'}
                    </button>
                  )}
                </div>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    ref={passwordInputRef}
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    disabled={busy}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={mode === 'register' ? 'At least 6 characters' : 'Enter password'}
                    autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                    className="w-full rounded-xl bg-slate-950 border border-slate-800 focus:border-amber-400 focus:outline-none pl-10 pr-10 py-2.5 text-sm text-white placeholder:text-slate-500"
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </label>

              {mode === 'register' && (
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-300">Confirm Password</span>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    disabled={busy}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-type password"
                    autoComplete="new-password"
                    className="w-full rounded-xl bg-slate-950 border border-slate-800 focus:border-sky-400 focus:outline-none px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500"
                  />
                </label>
              )}

              <button
                type="submit"
                disabled={busy}
                className={`w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl font-semibold text-sm transition-colors disabled:opacity-60 ${
                  mode === 'register'
                    ? 'bg-sky-500 hover:bg-sky-400 text-slate-950'
                    : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                }`}
              >
                {mode === 'register' ? (
                  <>
                    <UserPlus className="w-4 h-4" />
                    {busyAction === 'email'
                      ? 'Creating Runner Account...'
                      : 'Create Account & Play'}
                  </>
                ) : (
                  <>
                    <LogIn className="w-4 h-4" />
                    {busyAction === 'email' ? 'Logging In...' : 'Log In'}
                  </>
                )}
              </button>
            </form>

            {noticeMsg && (
              <p className="text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 rounded-xl px-3.5 py-2.5 leading-relaxed">
                {noticeMsg}
              </p>
            )}

            {errorMsg && (
              <div className="bg-rose-500/10 border border-rose-500/30 rounded-xl px-3.5 py-2.5 space-y-2">
                <p className="text-xs text-rose-300 leading-relaxed">{errorMsg}</p>
                {suggestLoginSwitch && (
                  <button
                    type="button"
                    onClick={() => switchMode('login')}
                    className="text-xs font-semibold text-amber-300 hover:text-amber-200 underline underline-offset-4"
                  >
                    Switch to Log In with {email}
                  </button>
                )}
              </div>
            )}

            <div className="flex items-center gap-3">
              <div className="h-px flex-1 bg-slate-800" />
              <span className="text-[11px] text-slate-500 uppercase tracking-wider">
                or instant Google access
              </span>
              <div className="h-px flex-1 bg-slate-800" />
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={() => void handleGoogleSignIn()}
              className="w-full inline-flex items-center justify-center gap-2.5 px-5 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 disabled:opacity-60 text-white font-semibold text-sm transition-colors"
            >
              <LogIn className="w-4 h-4 text-amber-400" />
              {busyAction === 'google'
                ? 'Opening Google...'
                : mode === 'register'
                ? 'Instant Create / Sign In with Google'
                : 'Continue with Google Account'}
            </button>
          </div>

          <div className="pt-2 border-t border-slate-800/80 grid grid-cols-2 gap-3 text-xs text-slate-400">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>Owner & Anti-Cheat Scan</span>
            </div>
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-sky-400 shrink-0" />
              <span>Friend Codes & 4P Co-op</span>
            </div>
          </div>
        </div>

        <div className="lg:col-span-6 relative min-h-[260px] lg:min-h-[560px] bg-slate-950 border-t lg:border-t-0 lg:border-l border-slate-800">
          {!imgFailed ? (
            <img
              src={TITLE_HERO_IMAGE}
              alt="Kai overlooking Aetheria viaducts toward the Aether Core"
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full bg-gradient-to-br from-emerald-950 via-slate-900 to-amber-950 flex items-center justify-center p-8 text-center">
              <p className="font-display text-2xl font-bold text-amber-200">
                Project New Horizon: Aetheria
              </p>
            </div>
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/20 to-transparent pointer-events-none" />
          <div className="absolute bottom-5 left-5 right-5 flex items-center justify-between text-xs text-slate-200">
            <span>Five Worlds · 3D Open World Physics</span>
            <span className="font-mono text-amber-300">Fast Account Portal</span>
          </div>
        </div>
      </div>
    </div>
  );
};
