import { describe, expect, it } from 'vitest';
import {
  codeFromHash, formatSeconds, fullQuestion, isValidCode, normalizeCode, percentages,
  phaseProgress, questionEnd, rankPlayers, secondsLeft, sortTally,
} from '../src/lib/game';
import { CATEGORIES } from '../src/lib/types';
import { parseAvatar, randomAvatar, AVATAR_EMOJIS } from '../src/lib/avatars';
import { format, dicts } from '../src/lib/i18n';
import { ERROR_CODES, toErrorCode } from '../src/lib/api';
import questions from '../supabase/questions/questions.json';

describe('room codes', () => {
  it('normalizes what people type', () => {
    expect(normalizeCode(' ab-c d23 ')).toBe('ABCD23');
    expect(normalizeCode('abcdefghij')).toBe('ABCDEF');
    expect(normalizeCode('o0i1')).toBe(''); // never used in codes
  });
  it('validates codes', () => {
    expect(isValidCode('ABC234')).toBe(true);
    expect(isValidCode('ABC23')).toBe(false);
    expect(isValidCode('ABC1O0')).toBe(false);
  });
  it('reads the invite link', () => {
    expect(codeFromHash('#/r/abc234')).toBe('ABC234');
    expect(codeFromHash('#/x/abc234')).toBeNull();
  });
});

describe('questions on screen', () => {
  const q = { ar: 'يصبح مشهوراً', en: 'become famous' };
  it('adds the prefix in the chosen language', () => {
    expect(fullQuestion(q, 'en')).toBe("Who's most likely to become famous?");
    expect(fullQuestion(q, 'ar')).toBe('من الأكثر احتمالاً أن يصبح مشهوراً؟');
  });
  it("uses the language a player's own question was written in", () => {
    const en = { ar: 'sing in the shower?', en: 'sing in the shower?' };
    const ar = { ar: 'يغني في الحمام؟', en: 'يغني في الحمام؟' };
    expect(fullQuestion(en, 'ar', true)).toBe("Who's most likely to sing in the shower?");
    expect(fullQuestion(ar, 'en', true)).toBe('من الأكثر احتمالاً أن يغني في الحمام؟');
    expect(questionEnd(en, 'en')).toBe('sing in the shower');
  });
});

describe('timer', () => {
  const now = Date.parse('2026-12-19T10:00:00Z');
  it('uses the server clock offset', () => {
    const ends = '2026-12-19T10:00:30Z';
    expect(secondsLeft(ends, 0, now)).toBe(30);
    expect(secondsLeft(ends, 10_000, now)).toBe(20); // server is 10s ahead
    expect(secondsLeft(ends, 40_000, now)).toBe(0);
    expect(secondsLeft(null, 0, now)).toBe(0);
  });
  it('reports progress between 0 and 1', () => {
    expect(phaseProgress('2026-12-19T09:59:50Z', '2026-12-19T10:00:10Z', 0, now)).toBeCloseTo(0.5);
    expect(phaseProgress('2026-12-19T09:59:00Z', '2026-12-19T09:59:10Z', 0, now)).toBe(1);
  });
  it('formats seconds', () => {
    expect(formatSeconds(9)).toBe('9');
    expect(formatSeconds(90)).toBe('1:30');
  });
});

describe('leaderboard and votes', () => {
  it('shares ranks on ties', () => {
    const r = rankPlayers([
      { name: 'b', score: 4 }, { name: 'a', score: 4 }, { name: 'c', score: 9 }, { name: 'd', score: 1 },
    ]);
    expect(r.map((p) => [p.name, p.rank])).toEqual([['c', 1], ['a', 2], ['b', 2], ['d', 4]]);
  });
  it('percentages always add up to 100', () => {
    expect(percentages([1, 1, 1])).toEqual([34, 33, 33]);
    expect(percentages([3, 1])).toEqual([75, 25]);
    expect(percentages([0, 0])).toEqual([0, 0]);
    expect(percentages([2, 0, 1]).reduce((a, b) => a + b)).toBe(100);
    expect(percentages([2, 0, 1])[1]).toBe(0);
  });
  it('sorts results by votes then name', () => {
    const row = (user_id: string, votes: number) => ({ user_id, votes, is_top: false, points: 0, correct: false, predict_tie: false, voted: true, voters: null });
    const names: Record<string, string> = { a: 'Zed', b: 'Amy', c: 'Bob' };
    expect(sortTally([row('a', 1), row('b', 1), row('c', 3)], (id) => names[id]).map((r) => r.user_id)).toEqual(['c', 'b', 'a']);
  });
});

describe('avatars', () => {
  it('round-trips', () => {
    const a = randomAvatar(() => 0.5);
    expect(a).toMatch(/\|\d+$/);
    expect(AVATAR_EMOJIS).toContain(parseAvatar(a).emoji);
    expect(parseAvatar('garbage').from).toMatch(/^#/);
  });
});

describe('translations', () => {
  it('formats placeholders', () => {
    expect(format('Round {n} of {total}', { n: 2, total: 5 })).toBe('Round 2 of 5');
  });
  it('Arabic and English have the same keys', () => {
    const keys = (o: object, p = ''): string[] =>
      Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' && !Array.isArray(v) ? keys(v, `${p}${k}.`) : [`${p}${k}`]));
    expect(keys(dicts.ar).sort()).toEqual(keys(dicts.en).sort());
    expect(dicts.ar.howSteps.length).toBe(dicts.en.howSteps.length);
  });
  it('every server error has a message in both languages', () => {
    for (const c of ERROR_CODES) {
      expect(dicts.ar.errors[c]).toBeTruthy();
      expect(dicts.en.errors[c]).toBeTruthy();
    }
    expect(toErrorCode('ERROR: ALREADY_VOTED')).toBe('ALREADY_VOTED');
    expect(toErrorCode('Failed to fetch')).toBe('NETWORK');
  });
});

describe('question database', () => {
  const all = questions as unknown as [string, number, string, string][];
  it('has 300+ clean questions across all 10 categories', () => {
    expect(all.filter((q) => q[1] === 0).length).toBeGreaterThanOrEqual(300);
    for (const c of CATEGORIES) expect(all.filter((q) => q[0] === c && q[1] === 0).length).toBeGreaterThanOrEqual(30);
  });
  it('every question is complete in both languages and none repeats', () => {
    const en = new Set<string>();
    const ar = new Set<string>();
    for (const [cat, adult, e, a] of all) {
      expect(CATEGORIES).toContain(cat);
      expect([0, 1]).toContain(adult);
      expect(e.trim().length).toBeGreaterThan(5);
      expect(/[\u0600-\u06FF]/.test(a)).toBe(true);
      expect(/[?؟]$/.test(e) || /[?؟]$/.test(a)).toBe(false);
      en.add(e.toLowerCase()); ar.add(a);
    }
    expect(en.size).toBe(all.length);
    expect(ar.size).toBe(all.length);
  });
  it('has adult (non-explicit) questions only as an extra', () => {
    const adult = all.filter((q) => q[1] === 1).length;
    expect(adult).toBeGreaterThan(10);
    expect(adult).toBeLessThan(all.length / 4);
  });
});
