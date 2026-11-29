import React, { useState } from 'react';
import { signInWithPopup } from 'firebase/auth';
import { LogIn, ShieldCheck, Users, Sparkles } from 'lucide-react';
import { auth, googleProvider } from '../firebase';
import { TITLE_HERO_IMAGE } from './Portraits';
import { sound } from '../game/sound';

interface AuthGateProps {
  pendingFriendCode?: string | null;
  pendingPartyCode?: string | null;
}

export const AuthGate: React.FC<AuthGateProps> = ({
  pendingFriendCode,
  pendingPartyCode,
}) => {
  const [signingIn, setSigningIn] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [imgFailed, setImgFailed] = useState(false);

  const handleGoogleSignIn = async () => {
    sound.uiClick();
    setSigningIn(true);
    setErrorMsg(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Sign-in could not be completed.';
      if (message.includes('popup-closed-by-user')) {
        setErrorMsg('Sign-in popup was closed before completing. Try again when ready.');
      } else if (message.includes('popup-blocked')) {
        setErrorMsg('Browser blocked the sign-in popup. Please allow popups for this site and retry.');
      } else {
        setErrorMsg(message);
      }
      setSigningIn(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-[1040px] bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden grid grid-cols-1 lg:grid-cols-12">
        <div className="lg:col-span-6 p-6 sm:p-10 flex flex-col justify-between gap-8">
          <div className="space-y-5">
            <p className="text-xs font-medium text-amber-400">
              Project New Horizon: Aetheria · Account Required
            </p>
            <h1 className="text-3xl sm:text-4xl font-display font-bold text-white tracking-tight leading-tight">
              Sign in to enter Aetheria
            </h1>
            <p className="text-sm text-slate-300 leading-relaxed">
              Every runner needs an account to save worlds across devices, add friends with Friend Codes, and launch live 2D or 3D co-op party runs.
            </p>

            {(pendingFriendCode || pendingPartyCode) && (
              <div className="bg-sky-500/10 border border-sky-500/30 rounded-xl px-4 py-3 text-xs text-sky-200 space-y-1">
                {pendingPartyCode && (
                  <p>
                    Party invite ready: <strong className="font-mono">{pendingPartyCode}</strong> — sign in to join!
                  </p>
                )}
                {pendingFriendCode && (
                  <p>
                    Friend Code attached: <strong className="font-mono">{pendingFriendCode}</strong>
                  </p>
                )}
              </div>
            )}

            <div className="space-y-3 pt-1">
              <div className="flex items-start gap-3">
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <div>
                  <p className="text-xs font-semibold text-white">Verified Cloud Progression</p>
                  <p className="text-xs text-slate-400">
                    Your shards, skills, outfits, unlocked cutscenes, and ghosts sync to your account automatically.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <Users className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
                <div>
                  <p className="text-xs font-semibold text-white">Friends & Live 4-Player Parties</p>
                  <p className="text-xs text-slate-400">
                    Share your Friend Code, chat in lobby rooms, see live teammates in stages, and trigger quick emotes.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <Sparkles className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <p className="text-xs font-semibold text-white">Party Spice Mutators & Combos</p>
                  <p className="text-xs text-slate-400">
                    Launch Turbo Overdrive, Shard Storm, Boss Blitz, or Cosmic Low-G party challenges with shared Surge synergy.
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="space-y-3">
            <button
              type="button"
              disabled={signingIn}
              onClick={handleGoogleSignIn}
              className="w-full inline-flex items-center justify-center gap-2.5 px-5 py-3.5 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-slate-950 font-semibold text-sm transition-colors"
            >
              <LogIn className="w-4 h-4" />
              {signingIn ? 'Opening Google Sign-In...' : 'Continue with Google Account'}
            </button>
            {errorMsg && (
              <p className="text-xs text-rose-400 text-center leading-relaxed">{errorMsg}</p>
            )}
          </div>
        </div>

        <div className="lg:col-span-6 relative min-h-[260px] lg:min-h-[480px] bg-slate-950 border-t lg:border-t-0 lg:border-l border-slate-800">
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
            <span>Five Worlds · 2D & 3D Co-op</span>
            <span className="font-mono text-amber-300">Runner Account Portal</span>
          </div>
        </div>
      </div>
    </div>
  );
};
