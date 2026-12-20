import { useEffect, useRef, useState, type MutableRefObject, type ReactNode } from 'react';
import { Chip } from './ui';
import { useI18n } from '../lib/i18n';
import { CATEGORIES, ROUND_OPTIONS, VOTE_TIMES, type Mode, type Settings } from '../lib/types';
import { play } from '../lib/sound';

function Segmented<T extends string | number>({ value, options, onChange, disabled, label }: {
  value: T; options: { v: T; label: ReactNode }[]; onChange: (v: T) => void; disabled?: boolean; label: string;
}) {
  return (
    <div>
      <div className="mb-1.5 text-sm text-ink/70">{label}</div>
      <div className="flex rounded-2xl bg-black/25 p-1">
        {options.map((o) => (
          <button
            key={String(o.v)}
            type="button"
            disabled={disabled}
            onClick={() => { play('click'); onChange(o.v); }}
            className={`h-9 flex-1 rounded-xl text-sm font-extrabold transition disabled:cursor-default ${
              value === o.v ? 'bg-ink text-paper' : 'text-ink/60 hover:text-ink'
            }`}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function Toggle({ label, hint, value, onChange, disabled }: {
  label: string; hint: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean;
}) {
  return (
    <label className={`flex items-center justify-between gap-3 rounded-2xl bg-ink/5 px-3 py-2.5 ${disabled ? '' : 'cursor-pointer'}`}>
      <span className="min-w-0">
        <span className="block text-sm font-bold">{label}</span>
        <span className="block text-xs text-ink/50">{hint}</span>
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={value}
        aria-label={label}
        disabled={disabled}
        onClick={() => { play('click'); onChange(!value); }}
        className={`relative h-7 w-12 shrink-0 rounded-full transition disabled:cursor-default border-2 border-ink ${value ? 'bg-emerald-400' : 'bg-ink/15'}`}
      >
        <span className={`absolute top-0.5 h-5 w-5 rounded-full border-2 border-ink bg-paper transition-all ${value ? 'start-6' : 'start-1'}`} />
      </button>
    </label>
  );
}

const MODE_ICONS: Record<Mode, string> = { casual: '🎉', competitive: '🏆' };

// the host edits, everyone else sees the same panel read-only.
// changes are sent shortly after the host stops touching them.
export function SettingsPanel({ settings, editable, playerCount, onSave, flushRef }: {
  settings: Settings; editable: boolean; playerCount: number; onSave: (s: Settings) => Promise<unknown>;
  flushRef?: MutableRefObject<(() => Promise<void>) | null>;
}) {
  const { d } = useI18n();
  const [s, setS] = useState(settings);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dirty = useRef(false);
  const pending = useRef<Settings | null>(null);
  const saving = useRef<Promise<unknown> | null>(null);

  // lobby calls this before starting so a change made right before Start isnt lost
  if (flushRef) {
    flushRef.current = async () => {
      if (timer.current) { clearTimeout(timer.current); timer.current = null; }
      if (pending.current) {
        const next = pending.current;
        pending.current = null;
        dirty.current = false;
        saving.current = onSave(next);
      }
      if (saving.current) await saving.current;
    };
  }

  useEffect(() => {
    if (!dirty.current) setS(settings);
  }, [settings]);

  function update(patch: Partial<Settings>) {
    if (!editable) return;
    const next = { ...s, ...patch };
    setS(next);
    dirty.current = true;
    pending.current = next;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = null;
      pending.current = null;
      dirty.current = false;
      saving.current = onSave(next);
    }, 400);
  }

  const allCats = s.categories.length === CATEGORIES.length;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-2">
        {(['casual', 'competitive'] as Mode[]).map((m) => (
          <button
            key={m}
            type="button"
            disabled={!editable}
            onClick={() => update({ mode: m })}
            className={`rounded-2xl border p-3 text-center transition disabled:cursor-default ${
              s.mode === m ? 'border-ink bg-sky-300 pop-shadow-sm' : 'border-ink/30 bg-paper hover:bg-sky-50'
            }`}
          >
            <div className="text-3xl">{MODE_ICONS[m]}</div>
            <div className="font-extrabold">{d.modes[m].name}</div>
            <div className="mt-0.5 text-[11px] leading-tight text-ink/55">{d.modes[m].desc}</div>
          </button>
        ))}
      </div>

      <Segmented
        label={d.rounds} value={s.rounds} disabled={!editable} onChange={(v) => update({ rounds: v })}
        options={ROUND_OPTIONS.map((v) => ({ v, label: v === 0 ? d.unlimited : String(v) }))}
      />
      <Segmented
        label={d.voteTime} value={s.vote_time} disabled={!editable} onChange={(v) => update({ vote_time: v })}
        options={VOTE_TIMES.map((v) => ({ v, label: `${v}${d.sec}` }))}
      />
      <Segmented
        label={`${d.voting} · ${s.anonymous ? d.anonymousHint : d.publicHint}`}
        value={s.anonymous ? 'a' : 'p'} disabled={!editable} onChange={(v) => update({ anonymous: v === 'a' })}
        options={[{ v: 'a', label: `🙈 ${d.anonymousVoting}` }, { v: 'p', label: `👀 ${d.publicVoting}` }]}
      />

      <div>
        <div className="mb-1.5 flex justify-between text-sm">
          <span className="text-ink/70">{d.maxPlayers}</span>
          <span className="font-bold tabular-nums">{s.max_players}</span>
        </div>
        <input
          type="range" min={Math.max(3, playerCount)} max={20} step={1} value={s.max_players} disabled={!editable}
          onChange={(e) => update({ max_players: Number(e.target.value) })}
          className="w-full accent-rose-500 disabled:opacity-60"
          aria-label={d.maxPlayers}
        />
      </div>

      <div className="space-y-2">
        <Toggle label={d.adult} hint={d.adultHint} value={s.adult} disabled={!editable} onChange={(v) => update({ adult: v })} />
        <Toggle label={d.customQuestions} hint={d.customHint} value={s.custom} disabled={!editable} onChange={(v) => update({ custom: v })} />
      </div>

      <div>
        <div className="mb-2 text-sm text-ink/70">{d.categories}</div>
        <div className="flex flex-wrap gap-2">
          <Chip active={allCats} disabled={!editable} onClick={() => update({ categories: [...CATEGORIES] })}>🎲 {d.allCategories}</Chip>
          {CATEGORIES.map((c) => {
            const on = !allCats && s.categories.includes(c);
            return (
              <Chip
                key={c}
                active={on}
                disabled={!editable}
                onClick={() => {
                  // from "all", tapping a category picks just that one
                  const next = allCats ? [c] : on ? s.categories.filter((x) => x !== c) : [...s.categories, c];
                  update({ categories: next.length ? next : [...CATEGORIES] });
                }}
              >
                {d.cats[c]}
              </Chip>
            );
          })}
        </div>
      </div>
    </div>
  );
}
