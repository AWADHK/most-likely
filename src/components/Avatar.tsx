import { parseAvatar } from '../lib/avatars';

export function Avatar({ avatar, size = 48, dim, ring }: { avatar: string; size?: number; dim?: boolean; ring?: boolean }) {
  const a = parseAvatar(avatar);
  return (
    <div
      className={`relative grid shrink-0 place-items-center rounded-full shadow-lg transition ${dim ? 'opacity-40 grayscale' : ''} ${ring ? 'ring-4 ring-amber-300 ring-offset-2 ring-offset-[#0b0a1a]' : ''}`}
      style={{ width: size, height: size, background: `linear-gradient(135deg, ${a.from}, ${a.to})` }}
    >
      <span style={{ fontSize: size * 0.55, lineHeight: 1 }} aria-hidden>{a.emoji}</span>
    </div>
  );
}
