import { useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import type { PhaseProps } from '../screens/Room';
import { useI18n } from '../lib/i18n';
import { api } from '../lib/api';
import { inviteLink, MIN_PLAYERS } from '../lib/game';
import { Button, Card, ConfirmModal, Tabs, useToast } from '../components/ui';
import { Avatar } from '../components/Avatar';
import { SettingsPanel } from '../components/SettingsPanel';
import { SuggestBox } from '../components/SuggestBox';

type Section = 'players' | 'settings' | 'questions';

export function Lobby({ data, roomId, me, isOwner, run, isOnline }: PhaseProps) {
  const { d, t } = useI18n();
  const toast = useToast();
  const [kickTarget, setKickTarget] = useState<{ id: string; name: string } | null>(null);
  const [starting, setStarting] = useState(false);
  const [section, setSection] = useState<Section>('players');
  const flushSettings = useRef<(() => Promise<void>) | null>(null);
  const { room, players } = data.state!;
  const enough = players.length >= MIN_PLAYERS;
  const link = inviteLink(room.code);
  const missing = Math.max(0, MIN_PLAYERS - players.length);

  async function copy(text: string) {
    try { await navigator.clipboard.writeText(text); toast(d.copied); } catch { /* no clipboard */ }
  }

  return (
    <div className="space-y-4">
      {/* invite card */}
      <Card className="p-5 text-center">
        <div className="text-xs font-bold text-ink/50">{d.shareCode}</div>
        <button type="button" onClick={() => copy(room.code)} className="mx-auto my-3 flex justify-center gap-1.5" dir="ltr" aria-label={d.copyCode}>
          {room.code.split('').map((ch, i) => (
            <motion.span
              key={i}
              initial={{ y: 10, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: i * 0.05 }}
              className="grid h-14 w-11 place-items-center rounded-2xl border border-line bg-cream font-mono text-3xl font-black text-ink shadow-[inset_0_-3px_0_#e4e7f0]"
            >
              {ch}
            </motion.span>
          ))}
        </button>
        <div className="flex gap-2">
          <Button size="sm" variant="secondary" className="flex-1" onClick={() => copy(room.code)}>📋 {d.copyCode}</Button>
          {typeof navigator.share === 'function' ? (
            <Button
              size="sm" className="flex-1"
              onClick={() => navigator.share({ title: d.appName, text: t(d.shareText, { code: room.code }), url: link }).catch(() => {})}
            >
              📤 {d.share}
            </Button>
          ) : (
            <Button size="sm" className="flex-1" onClick={() => copy(link)}>🔗 {d.copyLink}</Button>
          )}
        </div>
      </Card>

      <Tabs
        value={section}
        onChange={setSection}
        items={[
          { v: 'players', label: `${d.players} · ${players.length}` },
          { v: 'settings', label: d.settings },
          { v: 'questions', label: d.questions },
        ]}
      />

      {/* all sections stay mounted so a settings change isnt dropped when switching tabs */}
      <div className={section === 'players' ? '' : 'hidden'}>
        <Card className="p-2">
          <AnimatePresence initial={false}>
            {players.map((p) => {
              const online = isOnline(p);
              return (
                <motion.div
                  key={p.user_id}
                  layout
                  initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}
                  className="flex items-center gap-3 rounded-2xl px-2.5 py-2"
                >
                  <div className="relative">
                    <Avatar avatar={p.avatar} size={46} dim={!online} />
                    <span className={`absolute bottom-0 end-0 h-3.5 w-3.5 rounded-full ring-2 ring-paper ${online ? 'bg-mint' : 'bg-ink/25'}`} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 font-bold">
                      <span className="truncate" dir="auto">{p.name}</span>
                      {p.user_id === me && <span className="shrink-0 text-xs font-semibold text-ink/40">({d.you})</span>}
                    </div>
                    {!online && <div className="text-xs text-ink/45">{d.offline}</div>}
                  </div>
                  {p.user_id === room.owner_id && <span className="rounded-full bg-sun/20 px-2.5 py-1 text-[11px] font-black text-amber-700">👑 {d.host}</span>}
                  {isOwner && p.user_id !== me && (
                    <button
                      type="button"
                      onClick={() => setKickTarget({ id: p.user_id, name: p.name })}
                      className="grid h-8 w-8 place-items-center rounded-full bg-cream text-xs text-ink/50 hover:bg-rose-100 hover:text-rose-600"
                      aria-label={d.kick} title={d.kick}
                    >
                      ✕
                    </button>
                  )}
                </motion.div>
              );
            })}
          </AnimatePresence>
          {missing > 0 && Array.from({ length: missing }).map((_, i) => (
            <div key={`empty-${i}`} className="flex items-center gap-3 rounded-2xl px-2.5 py-2 text-ink/35">
              <div className="grid h-[46px] w-[46px] place-items-center rounded-full border-2 border-dashed border-line">?</div>
              {i === 0 && <span className="text-sm font-semibold">{t(d.needPlayers, { n: MIN_PLAYERS })}</span>}
            </div>
          ))}
        </Card>
      </div>

      <div className={section === 'settings' ? '' : 'hidden'}>
        <Card className="p-4">
          <SettingsPanel
            settings={room.settings}
            editable={isOwner}
            playerCount={players.length}
            onSave={(s) => run(() => api.updateSettings(roomId, s))}
            flushRef={flushSettings}
          />
        </Card>
      </div>

      <div className={section === 'questions' ? '' : 'hidden'}>
        <Card className="p-4">
          <h2 className="mb-3 text-base font-extrabold">✍️ {d.suggestTitle}</h2>
          <SuggestBox roomId={roomId} isOwner={isOwner} enabled={room.settings.custom} />
        </Card>
      </div>

      {/* bottom action bar */}
      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-paper/95 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur-md">
        <div className="mx-auto max-w-xl">
          {isOwner ? (
            <Button
              size="lg" className="w-full" disabled={!enough} loading={starting}
              onClick={async () => {
                setStarting(true);
                await flushSettings.current?.();
                await run(() => api.startGame(roomId));
                setStarting(false);
              }}
            >
              {enough ? `🚀 ${d.startGame}` : t(d.needPlayers, { n: MIN_PLAYERS })}
            </Button>
          ) : (
            <div className="flex h-14 items-center justify-center gap-2 rounded-2xl bg-cream font-bold text-ink/60">
              <span className="inline-block animate-bounce">⏳</span>{enough ? d.waitingHost : t(d.needPlayers, { n: MIN_PLAYERS })}
            </div>
          )}
        </div>
      </div>

      <ConfirmModal
        open={!!kickTarget}
        text={kickTarget ? t(d.kickConfirm, { name: kickTarget.name }) : ''}
        confirmLabel={d.kick}
        cancelLabel={d.cancel}
        danger
        onConfirm={() => kickTarget && void run(() => api.kick(roomId, kickTarget.id))}
        onClose={() => setKickTarget(null)}
      />
    </div>
  );
}
