import React, { useState } from 'react';
import titleHeroImg from '../assets/images/aetheria_title_hero_1794726419593.jpg';
import kaiPortraitImg from '../assets/images/portrait_kai_1794726419680.jpg';
import miraPortraitImg from '../assets/images/portrait_mira_1794726419658.jpg';
import nyxPortraitImg from '../assets/images/portrait_nyx_1794726421283.jpg';
import voraxPortraitImg from '../assets/images/portrait_vorax_1794726420828.jpg';
import { SpeakerId } from '../game/types';

export const TITLE_HERO_IMAGE = titleHeroImg;

const PORTRAIT_PATHS: Record<Exclude<SpeakerId, 'rook'>, string> = {
  kai: kaiPortraitImg,
  mira: miraPortraitImg,
  nyx: nyxPortraitImg,
  vorax: voraxPortraitImg,
};

interface PortraitProps {
  speaker: SpeakerId;
  alt: string;
  className?: string;
}

export const CharacterPortrait: React.FC<PortraitProps> = ({
  speaker,
  alt,
  className = 'w-16 h-16',
}) => {
  const [errored, setErrored] = useState(false);

  if (speaker === 'rook' || errored) {
    const bgMap: Record<SpeakerId, string> = {
      kai: 'from-emerald-900 to-slate-900 text-emerald-300',
      mira: 'from-amber-900 to-slate-900 text-amber-300',
      rook: 'from-sky-900 to-slate-900 text-sky-300',
      nyx: 'from-indigo-900 to-slate-900 text-indigo-300',
      vorax: 'from-zinc-800 to-slate-950 text-amber-200',
    };
    return (
      <div
        className={`${className} rounded-xl bg-gradient-to-br ${bgMap[speaker]} border border-slate-700 flex items-center justify-center shrink-0 font-display font-bold text-xl`}
        aria-label={alt}
      >
        {speaker.charAt(0).toUpperCase()}
      </div>
    );
  }

  return (
    <img
      src={PORTRAIT_PATHS[speaker]}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setErrored(true)}
      className={`${className} rounded-xl object-cover border border-slate-700 shrink-0 bg-slate-900`}
    />
  );
};
