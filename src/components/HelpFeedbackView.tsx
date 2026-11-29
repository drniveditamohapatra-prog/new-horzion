import React, { useEffect, useState } from 'react';
import {
  Bug,
  Check,
  Copy,
  Download,
  HelpCircle,
  Lightbulb,
  Send,
  ThumbsUp,
  Trash2,
} from 'lucide-react';
import { sound } from '../game/sound';
import { FeedbackEntry } from '../game/types';

const FEEDBACK_STORAGE_KEY = 'pnh_aetheria_feedback_v1';

function loadFeedbackEntries(): FeedbackEntry[] {
  try {
    const raw = localStorage.getItem(FEEDBACK_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveFeedbackEntries(entries: FeedbackEntry[]): void {
  try {
    localStorage.setItem(FEEDBACK_STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

const HELP_TOPICS = [
  {
    title: 'Switching Between 2D & 3D Mode',
    body: 'Use the 3D Mode button on the Title Menu, World Map, or top gameplay bar to play any of the 15 stages in real-time Three.js 3D. You can switch back to 2D Classic anytime without losing your stage progress.',
  },
  {
    title: 'Movement, Abilities & Bosses',
    body: 'Move with A/D or Arrow keys, jump or double-jump with Space (hold Space midair for Air Boost), Velocity Dash with Shift/K to smash amber barriers, Energy Spin with X/J to deflect enemy bolts, and unleash Aether Surge with Z/L at 100%.',
  },
  {
    title: 'Mobile & Touch Controls',
    body: 'On phones and tablets, touch buttons appear automatically below the game screen. You can also toggle On-Screen Touch Pad anytime in Upgrades -> Controls & Accessibility.',
  },
  {
    title: 'Saving & Moving Progress Across Devices',
    body: 'Your shards, skills, outfits, unlocked cutscenes, and ghost records auto-save in your browser. Use Save Now, Export Save, and Import Save in Upgrades to carry your progress between devices or deployments.',
  },
];

const BUG_AREAS = [
  '2D Gameplay',
  '3D Mode',
  'Cutscenes & Music',
  'Controls & Mobile',
  'World Map & Upgrades',
  'Saving & Codex',
];

const BUG_TAGS = ['Minor', 'Major', 'Blocking'];
const IDEA_TAGS = ['New Feature', '3D Enhancement', 'New Level / Boss', 'Quality of Life'];

export const HelpFeedbackView: React.FC = () => {
  const [activeKind, setActiveKind] = useState<'bug' | 'idea'>('bug');
  const [filterKind, setFilterKind] = useState<'all' | 'bug' | 'idea'>('all');
  const [entries, setEntries] = useState<FeedbackEntry[]>(() => loadFeedbackEntries());

  const [title, setTitle] = useState('');
  const [area, setArea] = useState(BUG_AREAS[0]);
  const [tag, setTag] = useState(BUG_TAGS[0]);
  const [description, setDescription] = useState('');
  const [author, setAuthor] = useState('');
  const [submittedNotice, setSubmittedNotice] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    saveFeedbackEntries(entries);
  }, [entries]);

  const handleKindSwitch = (kind: 'bug' | 'idea') => {
    sound.uiClick();
    setActiveKind(kind);
    setTag(kind === 'bug' ? BUG_TAGS[0] : IDEA_TAGS[0]);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !description.trim()) return;

    const newEntry: FeedbackEntry = {
      id: `fb_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      kind: activeKind,
      title: title.trim(),
      area,
      tag,
      description: description.trim(),
      author: author.trim() || 'Aetheria Runner',
      createdAt: new Date().toISOString(),
      votes: 1,
      status: 'Open',
    };

    sound.rareCollectible();
    setEntries((prev) => [newEntry, ...prev]);
    setTitle('');
    setDescription('');
    setSubmittedNotice(
      activeKind === 'bug' ? 'Bug report logged below.' : 'Idea saved to the feedback board.'
    );
    window.setTimeout(() => setSubmittedNotice(null), 3000);
  };

  const handleUpvote = (id: string) => {
    sound.uiClick();
    setEntries((prev) =>
      prev.map((item) => (item.id === id ? { ...item, votes: item.votes + 1 } : item))
    );
  };

  const handleCycleStatus = (id: string) => {
    sound.uiClick();
    const order: FeedbackEntry['status'][] = ['Open', 'Planned', 'Resolved'];
    setEntries((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        const nextStatus = order[(order.indexOf(item.status) + 1) % order.length];
        return { ...item, status: nextStatus };
      })
    );
  };

  const handleDelete = (id: string) => {
    sound.uiClick();
    setEntries((prev) => prev.filter((item) => item.id !== id));
  };

  const handleCopyReport = async (item: FeedbackEntry) => {
    const text = `[${item.kind === 'bug' ? 'BUG' : 'IDEA'}] ${item.title}\nArea: ${item.area} | ${item.tag} | Status: ${item.status}\nBy: ${item.author}\n\n${item.description}`;
    try {
      await navigator.clipboard.writeText(text);
      sound.uiClick();
      setCopiedId(item.id);
      window.setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // Ignore clipboard permission denial
    }
  };

  const handleExportAll = () => {
    sound.uiClick();
    const blob = new Blob([JSON.stringify(entries, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'aetheria-feedback-bugs-ideas.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const bugCount = entries.filter((e) => e.kind === 'bug').length;
  const ideaCount = entries.filter((e) => e.kind === 'idea').length;
  const visibleEntries = entries.filter((e) =>
    filterKind === 'all' ? true : e.kind === filterKind
  );

  return (
    <div className="max-w-[1200px] mx-auto px-6 py-8 space-y-10">
      {/* Page Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-800 pb-6">
        <div>
          <p className="text-xs font-medium text-amber-400 mb-1">Player Support & Roadmap</p>
          <h1 className="text-3xl font-display font-bold text-white tracking-tight">
            Help & Feedback Service
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Look up gameplay guides, report bugs, or share new ideas to shape Aetheria.
          </p>
        </div>

        <div className="flex items-center gap-5 text-sm text-slate-300">
          <span>
            Bugs Logged:{' '}
            <strong className="font-mono tabular-nums text-rose-300">{bugCount}</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Ideas Shared:{' '}
            <strong className="font-mono tabular-nums text-amber-300">{ideaCount}</strong>
          </span>
        </div>
      </div>

      {/* Main Split: Feedback Service (Bugs / Ideas Form) + Help Guide */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Feedback Submission Form */}
        <section className="lg:col-span-7 bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <h2 className="text-xl font-display font-semibold text-white">
              Submit Feedback
            </h2>
            <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800">
              <button
                type="button"
                onClick={() => handleKindSwitch('bug')}
                className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  activeKind === 'bug'
                    ? 'bg-rose-500 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Bug className="w-3.5 h-3.5" />
                Bugs
              </button>
              <button
                type="button"
                onClick={() => handleKindSwitch('idea')}
                className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  activeKind === 'idea'
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Lightbulb className="w-3.5 h-3.5" />
                Ideas
              </button>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="fb-title" className="block text-xs font-medium text-slate-300">
                {activeKind === 'bug' ? 'Bug Summary' : 'Idea Title'}
              </label>
              <input
                id="fb-title"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={
                  activeKind === 'bug'
                    ? 'e.g. Dash barrier in World 2 did not break on spin'
                    : 'e.g. Add a glide ring challenge in Neon District 3D'
                }
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label htmlFor="fb-area" className="block text-xs font-medium text-slate-300">
                  Game Area
                </label>
                <select
                  id="fb-area"
                  value={area}
                  onChange={(e) => setArea(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white focus:outline-none focus:border-amber-500"
                >
                  {BUG_AREAS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="fb-tag" className="block text-xs font-medium text-slate-300">
                  {activeKind === 'bug' ? 'Severity' : 'Category'}
                </label>
                <select
                  id="fb-tag"
                  value={tag}
                  onChange={(e) => setTag(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white focus:outline-none focus:border-amber-500"
                >
                  {(activeKind === 'bug' ? BUG_TAGS : IDEA_TAGS).map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="fb-desc" className="block text-xs font-medium text-slate-300">
                {activeKind === 'bug' ? 'Steps to Reproduce / What Happened' : 'Describe Your Idea'}
              </label>
              <textarea
                id="fb-desc"
                required
                rows={4}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={
                  activeKind === 'bug'
                    ? 'Tell us which stage or mode (2D/3D) you were in and what happened...'
                    : 'Share how your idea would make exploring Aetheria even more fun...'
                }
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
              />
            </div>

            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pt-1">
              <div className="space-y-1.5 flex-1">
                <label htmlFor="fb-author" className="block text-xs font-medium text-slate-300">
                  Player Name (Optional)
                </label>
                <input
                  id="fb-author"
                  type="text"
                  value={author}
                  onChange={(e) => setAuthor(e.target.value)}
                  placeholder="Aetheria Runner"
                  className="w-full px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
                />
              </div>

              <button
                type="submit"
                className={`inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  activeKind === 'bug'
                    ? 'bg-rose-500 hover:bg-rose-400 text-slate-950'
                    : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                }`}
              >
                <Send className="w-4 h-4" />
                {activeKind === 'bug' ? 'Submit Bug' : 'Submit Idea'}
              </button>
            </div>

            {submittedNotice && (
              <p className="text-xs font-medium text-emerald-400">{submittedNotice}</p>
            )}
          </form>
        </section>

        {/* Help Guide */}
        <section className="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-5">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-xl font-display font-semibold text-white">Help Guide</h2>
            <HelpCircle className="w-5 h-5 text-sky-400 shrink-0" />
          </div>

          <div className="divide-y divide-slate-800">
            {HELP_TOPICS.map((topic) => (
              <div key={topic.title} className="py-4 first:pt-0 last:pb-0 space-y-1.5">
                <h3 className="text-sm font-display font-semibold text-white">{topic.title}</h3>
                <p className="text-xs text-slate-400 leading-relaxed">{topic.body}</p>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Bugs & Ideas Tracker Board */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-display font-semibold text-white">
              Bugs & Ideas Board
            </h2>
            <p className="text-sm text-slate-400">
              All submitted reports and ideas are saved locally so you can track, upvote, or export them.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 bg-slate-900 p-1 rounded-xl border border-slate-800">
              {(
                [
                  { id: 'all', label: `All (${entries.length})` },
                  { id: 'bug', label: `Bugs (${bugCount})` },
                  { id: 'idea', label: `Ideas (${ideaCount})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilterKind(tab.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    filterKind === tab.id
                      ? 'bg-amber-500 text-slate-950 font-semibold'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {entries.length > 0 && (
              <button
                type="button"
                onClick={handleExportAll}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs font-medium text-slate-200 whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                Export JSON
              </button>
            )}
          </div>
        </div>

        {visibleEntries.length === 0 ? (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center space-y-1.5">
            <p className="text-sm font-medium text-slate-200">
              No {filterKind === 'bug' ? 'bug reports' : filterKind === 'idea' ? 'ideas' : 'feedback items'} yet
            </p>
            <p className="text-xs text-slate-400">
              Use the Bugs or Ideas tabs above to log your first report or feature suggestion.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {visibleEntries.map((item) => (
              <div
                key={item.id}
                className="bg-slate-900 border border-slate-800 rounded-2xl p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-3 text-xs text-slate-400">
                    <span className="truncate">
                      <span
                        className={
                          item.kind === 'bug'
                            ? 'text-rose-400 font-semibold'
                            : 'text-amber-400 font-semibold'
                        }
                      >
                        {item.kind === 'bug' ? 'Bugs' : 'Ideas'}
                      </span>
                      {' · '}
                      {item.area}
                      {' · '}
                      {item.tag}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCycleStatus(item.id)}
                      className={`text-xs font-medium shrink-0 ${
                        item.status === 'Resolved'
                          ? 'text-emerald-400'
                          : item.status === 'Planned'
                            ? 'text-sky-400'
                            : 'text-slate-300'
                      }`}
                      title="Click to update status"
                    >
                      {item.status}
                    </button>
                  </div>

                  <h3 className="text-base font-display font-semibold text-white">
                    {item.title}
                  </h3>
                  <p className="text-xs text-slate-300 leading-relaxed whitespace-pre-line">
                    {item.description}
                  </p>
                </div>

                <div className="flex items-center justify-between gap-3 pt-3 border-t border-slate-800 text-xs text-slate-400">
                  <span className="truncate">
                    {item.author} · {new Date(item.createdAt).toLocaleDateString()}
                  </span>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleUpvote(item.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-mono tabular-nums"
                    >
                      <ThumbsUp className="w-3 h-3" />
                      {item.votes}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCopyReport(item)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200"
                      title="Copy report text"
                    >
                      {copiedId === item.id ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-400" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          Copy
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(item.id)}
                      className="p-1.5 rounded-lg bg-slate-950 hover:bg-rose-950/60 text-slate-400 hover:text-rose-300 transition-colors"
                      title="Delete entry"
                      aria-label="Delete entry"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
