import { useState } from 'react';
import { motion } from 'framer-motion';
import { Avatar } from '../components/Avatar';
import { Button, Card, Modal, Tabs, useToast } from '../components/ui';
import { TopControls } from '../components/TopControls';
import { useI18n } from '../lib/i18n';
import { AVATAR_EMOJIS, AVATAR_GRADIENTS, makeAvatar, parseAvatar, randomAvatar } from '../lib/avatars';
import { isValidCode, normalizeCode } from '../lib/game';
import { api, GameError } from '../lib/api';
import { store } from '../lib/storage';
import { play } from '../lib/sound';

export interface Profile { name: string; avatar: string }

export function Home({ initialCode, onEnter }: { initialCode: string; onEnter: (p: Profile, code: string) => void }) {
  const { d, t } = useI18n();
  const toast = useToast();
  const saved = store.get<Profile | null>('profile', null);
  const [name, setName] = useState(saved?.name ?? '');
  const [avatar, setAvatar] = useState(saved?.avatar ?? randomAvatar());
  const [code, setCode] = useState(normalizeCode(initialCode));
  const [busy, setBusy] = useState<'create' | 'join' | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [tab, setTab] = useState<'create' | 'join'>(initialCode ? 'join' : 'create');

  const cleanName = name.trim().replace(/\s+/g, ' ');
  const nameOk = cleanName.length >= 1 && cleanName.length <= 20;
  const lastRoom = store.get<string | null>('lastRoom', null);

  async function create() {
    if (!nameOk) return toast(d.errors.INVALID_NAME, 'error');
    setBusy('create');
    try {
      const r = await api.createRoom(cleanName, avatar);
      play('join');
      onEnter({ name: cleanName, avatar }, r.code);
    } catch (e) {
      toast(d.errors[e instanceof GameError ? e.code : 'UNKNOWN'], 'error');
    } finally {
      setBusy(null);
    }
  }

  function join(c = code) {
    if (!nameOk) return toast(d.errors.INVALID_NAME, 'error');
    if (!isValidCode(c)) return toast(d.errors.ROOM_NOT_FOUND, 'error');
    setBusy('join');
    play('join');
    onEnter({ name: cleanName, avatar }, c);
  }

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col px-4 pb-10">
      <div className="flex items-center justify-between py-3">
        <div className="flex items-center gap-2 font-extrabold">
          <span className="hero-grad grid h-9 w-9 place-items-center rounded-xl text-lg shadow-soft">👑</span>
          <span className="text-sm">{d.appShort}</span>
        </div>
        <TopControls />
      </div>

      {/* hero */}
      <motion.section
        initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }}
        className="hero-grad relative overflow-hidden rounded-[32px] px-6 pb-16 pt-7 text-white shadow-lift"
      >
        <div className="pointer-events-none absolute -end-12 -top-12 h-44 w-44 rounded-full bg-white/10" aria-hidden />
        <div className="pointer-events-none absolute -bottom-20 -start-10 h-48 w-48 rounded-full bg-white/10" aria-hidden />
        <div className="relative flex -space-x-3 rtl:space-x-reverse">
          {['🦊|2', '🐼|1', '🦄|0', '🐸|3'].map((a, i) => (
            <motion.div
              key={a}
              animate={{ y: [0, i % 2 ? -6 : -3, 0] }}
              transition={{ repeat: Infinity, duration: 2.4, delay: i * 0.25, ease: 'easeInOut' }}
              className="rounded-full border-[3px] border-white/90"
            >
              <Avatar avatar={a} size={52} />
            </motion.div>
          ))}
          <span className="grid h-[58px] w-[58px] place-items-center rounded-full border-[3px] border-white/90 bg-white/20 text-sm font-black" dir="ltr">+16</span>
        </div>
        <h1 className="relative mt-5 font-display text-[2.6rem] leading-[1.1]">{d.appName}</h1>
        <p className="relative mt-2 max-w-[18rem] text-white/85">{d.tagline}</p>
      </motion.section>

      {/* the form, overlapping the hero */}
      <Card className="relative z-10 -mt-10 mx-2 p-5">
        <div className="mb-4 flex items-center gap-3">
          <button type="button" onClick={() => setPickerOpen(true)} className="relative shrink-0" aria-label={d.chooseAvatar}>
            <Avatar avatar={avatar} size={64} />
            <span className="absolute -bottom-0.5 -end-0.5 grid h-6 w-6 place-items-center rounded-full bg-ink text-[11px] text-white ring-2 ring-paper">✎</span>
          </button>
          <label className="min-w-0 flex-1">
            <span className="mb-1 block text-xs font-semibold text-ink/50">{d.yourName}</span>
            <input
              value={name}
              onChange={(e) => setName(e.target.value.slice(0, 20))}
              placeholder={d.namePlaceholder}
              dir="auto"
              maxLength={20}
              className="h-12 w-full rounded-2xl border border-line bg-cream px-4 text-lg font-bold outline-none transition focus:border-brand focus:bg-paper"
            />
          </label>
        </div>

        <Tabs
          value={tab}
          onChange={setTab}
          items={[{ v: 'create', label: d.createRoom }, { v: 'join', label: d.joinRoom }]}
        />

        <div className="mt-4">
          {tab === 'create' ? (
            <Button size="lg" className="w-full" onClick={create} loading={busy === 'create'} disabled={!nameOk}>
              ✨ {d.createRoom}
            </Button>
          ) : (
            <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); join(); }}>
              <input
                value={code}
                onChange={(e) => setCode(normalizeCode(e.target.value))}
                placeholder="ABC123"
                aria-label={d.roomCode}
                dir="ltr"
                autoCapitalize="characters"
                autoComplete="off"
                className="h-14 w-full rounded-2xl border border-line bg-cream px-4 text-center font-mono text-2xl font-black tracking-[0.45em] outline-none transition placeholder:text-ink/20 focus:border-brand focus:bg-paper"
              />
              <Button type="submit" size="lg" variant="dark" className="w-full" disabled={!isValidCode(code) || !nameOk} loading={busy === 'join'}>
                🚪 {d.joinRoom}
              </Button>
            </form>
          )}
        </div>

        {lastRoom && !initialCode && (
          <button type="button" onClick={() => join(lastRoom)} className="mt-4 w-full rounded-xl bg-sea-soft py-2.5 text-center text-sm font-bold text-sea">
            ↩ {t(d.rejoin, { code: lastRoom })}
          </button>
        )}
      </Card>

      {/* how to play */}
      <section className="mt-6 px-1">
        <h2 className="mb-3 text-sm font-extrabold text-ink/60">{d.howToPlay}</h2>
        <div className="no-scrollbar -mx-5 flex snap-x gap-3 overflow-x-auto px-5 pb-2">
          {d.howSteps.map((s, i) => (
            <div key={i} className="w-60 shrink-0 snap-start rounded-3xl border border-line bg-paper p-4 shadow-soft">
              <div className="mb-2 flex items-center gap-2">
                <span className="grid h-8 w-8 place-items-center rounded-xl bg-brand-soft text-lg">{STEP_ICONS[i] ?? '✨'}</span>
                <span className="text-xs font-black text-brand">{i + 1}</span>
              </div>
              <p className="text-sm leading-relaxed text-ink/70">{s}</p>
            </div>
          ))}
        </div>
      </section>

      <AvatarPicker open={pickerOpen} value={avatar} onClose={() => setPickerOpen(false)} onChange={setAvatar} />
    </div>
  );
}

const STEP_ICONS = ['🔑', '🤔', '🗳️', '📊', '🏆'];

function AvatarPicker({ open, value, onClose, onChange }: {
  open: boolean; value: string; onClose: () => void; onChange: (a: string) => void;
}) {
  const { d } = useI18n();
  const [emoji, grad] = value.split('|');
  const g = Number(grad) || 0;
  return (
    <Modal open={open} onClose={onClose} title={d.chooseAvatar}>
      <div className="mb-4 flex items-center justify-center gap-4">
        <Avatar avatar={value} size={84} />
        <Button variant="secondary" size="sm" onClick={() => onChange(randomAvatar())}>🎲 {d.shuffle}</Button>
      </div>
      <div className="mb-4 flex flex-wrap justify-center gap-2">
        {AVATAR_GRADIENTS.map((c, i) => (
          <button
            key={i}
            type="button"
            onClick={() => onChange(makeAvatar(emoji, i))}
            className={`h-8 w-8 rounded-full ${i === g ? 'ring-2 ring-ink ring-offset-2 ring-offset-paper scale-110' : ''}`}
            style={{ background: `linear-gradient(135deg, ${c[0]}, ${c[1]})` }}
            aria-label={`color ${i + 1}`}
          />
        ))}
      </div>
      <div className="grid grid-cols-8 gap-1.5">
        {AVATAR_EMOJIS.map((e) => (
          <button
            key={e}
            type="button"
            onClick={() => onChange(makeAvatar(e, g))}
            className={`grid aspect-square place-items-center rounded-xl text-2xl transition hover:bg-cream ${parseAvatar(value).emoji === e ? 'bg-brand-soft ring-2 ring-brand' : ''}`}
          >
            {e}
          </button>
        ))}
      </div>
      <Button className="mt-4 w-full" onClick={onClose}>✓</Button>
    </Modal>
  );
}
