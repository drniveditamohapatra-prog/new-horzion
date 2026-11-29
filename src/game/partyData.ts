import { PartyMutator } from './types';

export interface PartyMutatorDef {
  id: PartyMutator;
  name: string;
  shortTag: string;
  description: string;
  accentClass: string;
}

export const PARTY_MUTATORS: PartyMutatorDef[] = [
  {
    id: 'none',
    name: 'Classic Synergy',
    shortTag: 'Standard',
    description: 'Pure Aetheria rules plus shared Party Aether Link (+15% Surge rate per teammate).',
    accentClass: 'text-emerald-300',
  },
  {
    id: 'turbo_stride',
    name: 'Turbo Overdrive',
    shortTag: '+25% Speed',
    description: 'Supercharged run speed and 30% faster Velocity Dash recharge for rapid party races.',
    accentClass: 'text-amber-300',
  },
  {
    id: 'shard_frenzy',
    name: 'Shard Storm',
    shortTag: '2x Shards',
    description: 'Doubles collected Aether Shards and expands Kai’s shard magnetic pull field.',
    accentClass: 'text-sky-300',
  },
  {
    id: 'titan_clash',
    name: 'Boss Blitz',
    shortTag: '+50% Spin Power',
    description: 'Boosts Energy Spin strike damage and Surge buildup for fast guardian takedowns.',
    accentClass: 'text-rose-300',
  },
  {
    id: 'low_gravity_dash',
    name: 'Cosmic Low-G',
    shortTag: 'High Float',
    description: 'Low-gravity leaps and extended Air Boost thrusters across every gap.',
    accentClass: 'text-purple-300',
  },
];

export const PARTY_QUICK_EMOTES = ['Ready!', 'Go Fast!', 'On Boss!', 'GG!'] as const;

export function getMutatorDef(mutator?: PartyMutator): PartyMutatorDef {
  return PARTY_MUTATORS.find((m) => m.id === mutator) || PARTY_MUTATORS[0];
}
