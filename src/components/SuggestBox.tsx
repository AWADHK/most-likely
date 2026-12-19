import { useCallback, useEffect, useState } from 'react';
import { useI18n } from '../lib/i18n';
import { api, GameError } from '../lib/api';
import { Button, useToast } from './ui';
import type { Suggestions } from '../lib/types';

// players add their own "most likely to …" questions
export function SuggestBox({ roomId, isOwner, enabled }: { roomId: string; isOwner: boolean; enabled: boolean }) {
  const { d, t } = useI18n();
  const toast = useToast();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [list, setList] = useState<Suggestions | null>(null);

  const load = useCallback(() => { api.suggestions(roomId).then(setList).catch(() => {}); }, [roomId]);
  useEffect(() => {
    load();
    const iv = setInterval(load, 8000);
    return () => clearInterval(iv);
  }, [load]);

  if (!enabled) return <p className="text-sm text-white/50">{d.suggestOff}</p>;

  async function add() {
    const body = text.trim();
    if (!body || busy) return;
    setBusy(true);
    try {
      await api.suggest(roomId, body);
      setText('');
      toast(d.suggestAdded);
      load();
    } catch (e) {
      toast(d.errors[e instanceof GameError ? e.code : 'UNKNOWN'], 'error');
    } finally {
      setBusy(false);
    }
  }

  const items = list?.items ?? [];
  return (
    <div>
      <form className="flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); void add(); }}>
        <div className="flex items-center gap-2 rounded-2xl border border-white/10 bg-black/25 ps-3 focus-within:border-violet-400">
          <span className="shrink-0 text-sm font-bold text-cyan-200/80">{d.prefix}</span>
          <input
            value={text}
            onChange={(e) => setText(e.target.value.slice(0, 120))}
            placeholder={d.suggestPlaceholder}
            dir="auto"
            maxLength={120}
            className="h-12 min-w-0 flex-1 bg-transparent pe-3 font-bold outline-none"
            aria-label={d.suggestTitle}
          />
        </div>
        <Button type="submit" variant="secondary" size="sm" loading={busy} disabled={text.trim().length < 3}>➕ {d.suggestAdd}</Button>
      </form>
      {list && list.waiting > 0 && <p className="mt-2 text-xs text-white/50">{t(d.suggestWaiting, { n: list.waiting })}</p>}
      {items.length > 0 && (
        <div className="mt-3">
          <div className="mb-1.5 text-xs font-bold text-white/60">{isOwner ? d.suggestAll : d.suggestMine}</div>
          <ul className="space-y-1.5">
            {items.map((s) => (
              <li key={s.id} className={`flex items-center gap-2 rounded-xl bg-white/5 px-3 py-2 text-sm ${s.used ? 'opacity-50' : ''}`}>
                <span className="min-w-0 flex-1" dir="auto">
                  <span className="font-bold">{s.body}</span>
                  {isOwner && !s.mine && <span className="text-white/50"> · {t(d.suggestBy, { name: s.author })}</span>}
                </span>
                {s.used ? (
                  <span className="text-xs text-white/50">{d.suggestUsed}</span>
                ) : (
                  <button
                    type="button"
                    className="rounded-lg px-2 py-1 text-xs text-white/60 hover:bg-rose-500/80 hover:text-white"
                    onClick={() => api.deleteSuggestion(roomId, s.id).then(load).catch(() => toast(d.errors.UNKNOWN, 'error'))}
                  >
                    {d.remove}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
