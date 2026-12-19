// small pure helpers used by the screens (unit tested in tests/game.test.ts)
import type { Bilingual, Player, TallyRow } from './types';

export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const MIN_PLAYERS = 3;
export const MAX_PLAYERS = 20;

// people type codes in lower case or with spaces/dashes; codes never use I, O, 0 or 1
export function normalizeCode(input: string): string {
  return input
    .toUpperCase()
    .split('')
    .filter((c) => CODE_ALPHABET.includes(c))
    .join('')
    .slice(0, 6);
}

export function isValidCode(code: string): boolean {
  return /^[A-Z2-9]{6}$/.test(code) && [...code].every((c) => CODE_ALPHABET.includes(c));
}

// seconds left on the server clock (offsetMs = server time - local time)
export function secondsLeft(endsAt: string | null | undefined, offsetMs: number, now = Date.now()): number {
  if (!endsAt) return 0;
  const ms = Date.parse(endsAt) - (now + offsetMs);
  return Math.max(0, Math.ceil(ms / 1000));
}

export function phaseProgress(startedAt: string | null, endsAt: string | null, offsetMs: number, now = Date.now()): number {
  if (!startedAt || !endsAt) return 0;
  const start = Date.parse(startedAt);
  const end = Date.parse(endsAt);
  if (end <= start) return 1;
  return Math.min(1, Math.max(0, (now + offsetMs - start) / (end - start)));
}

// leaderboard with shared ranks for ties (1, 2, 2, 4)
export function rankPlayers<T extends Pick<Player, 'score' | 'name'>>(players: T[]): (T & { rank: number })[] {
  const sorted = [...players].sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  let lastScore = Number.NaN;
  let lastRank = 0;
  return sorted.map((p, i) => {
    const rank = p.score === lastScore ? lastRank : i + 1;
    lastScore = p.score;
    lastRank = rank;
    return { ...p, rank };
  });
}

// whole-number percentages that add up to 100 (largest remainder)
export function percentages(votes: number[]): number[] {
  const total = votes.reduce((a, b) => a + b, 0);
  if (!total) return votes.map(() => 0);
  const raw = votes.map((v) => (v * 100) / total);
  const floor = raw.map(Math.floor);
  let left = 100 - floor.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => [r - Math.floor(r), i] as const).sort((a, b) => b[0] - a[0]);
  for (const [, i] of order) {
    if (left <= 0) break;
    if (votes[i] > 0) { floor[i] += 1; left -= 1; }
  }
  return floor;
}

// sorted results: most votes first, then name
export function sortTally(tally: TallyRow[], nameOf: (id: string) => string): TallyRow[] {
  return [...tally].sort((a, b) => b.votes - a.votes || nameOf(a.user_id).localeCompare(nameOf(b.user_id)));
}

// "Who's most likely to …?" in the chosen language. Custom questions are
// shown exactly as written, in whatever language the player typed.
export function fullQuestion(q: Bilingual, lang: 'ar' | 'en', custom = false): string {
  const end = (lang === 'ar' ? q.ar : q.en).trim().replace(/[?؟.]+$/, '');
  const arabic = custom ? /[\u0600-\u06FF]/.test(end) : lang === 'ar';
  if (arabic) return `من الأكثر احتمالاً أن ${end}؟`;
  return `Who's most likely to ${end}?`;
}

export function questionEnd(q: Bilingual, lang: 'ar' | 'en'): string {
  return (lang === 'ar' ? q.ar : q.en).trim().replace(/[?؟.]+$/, '');
}

export function formatSeconds(s: number): string {
  const m = Math.floor(s / 60);
  const r = s % 60;
  return m > 0 ? `${m}:${String(r).padStart(2, '0')}` : String(r);
}

export function inviteLink(code: string, base = window.location.origin + window.location.pathname): string {
  return `${base}#/r/${code}`;
}

export function codeFromHash(hash: string): string | null {
  const m = /^#\/r\/([A-Za-z0-9]{6})$/.exec(hash);
  return m ? m[1].toUpperCase() : null;
}
