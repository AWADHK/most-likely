import { motion } from 'framer-motion';
import { useI18n } from '../lib/i18n';
import { questionEnd } from '../lib/game';
import type { RoundInfo, Bilingual } from '../lib/types';

// the "Who's most likely to … ?" card, coral with white text
export function QuestionCard({ question, custom, author, category, big }: {
  question: Bilingual; custom?: boolean; author?: string | null; category?: RoundInfo['category']; big?: boolean;
}) {
  const { d, lang } = useI18n();
  const end = questionEnd(question, lang);
  // a player's own question is shown with the prefix of the language it was written in
  const arabic = custom ? /[\u0600-\u06FF]/.test(end) : lang === 'ar';
  const prefix = arabic ? 'من الأكثر احتمالاً أن' : "Who's most likely to";
  return (
    <motion.div
      initial={{ y: 24, opacity: 0, scale: 0.96 }}
      animate={{ y: 0, opacity: 1, scale: 1 }}
      transition={{ type: 'spring', damping: 18, stiffness: 180 }}
      className={`hero-grad relative overflow-hidden text-white shadow-lift ${big ? 'rounded-[32px] px-6 pb-10 pt-6' : 'rounded-3xl px-5 pb-5 pt-4'}`}
    >
      {/* soft shapes in the background */}
      <div className="pointer-events-none absolute -end-10 -top-10 h-40 w-40 rounded-full bg-white/10" aria-hidden />
      <div className="pointer-events-none absolute -bottom-14 -start-8 h-36 w-36 rounded-full bg-white/10" aria-hidden />
      <div className={`pointer-events-none absolute end-4 font-black text-white/15 ${big ? 'bottom-0 text-[9rem] leading-none' : 'bottom-0 text-7xl leading-none'}`} aria-hidden>?</div>

      <div className="relative">
        <div className="mb-3 flex flex-wrap items-center gap-2 text-xs font-bold">
          {custom ? (
            <span className="rounded-full bg-white/20 px-3 py-1">✍️ {author ? d.playerQuestion.replace('{name}', author) : d.playerQuestionAnon}</span>
          ) : category ? (
            <span className="rounded-full bg-white/20 px-3 py-1">{d.cats[category]}</span>
          ) : null}
        </div>
        <div className={`font-semibold text-white/85 ${big ? 'text-lg' : 'text-sm'}`} dir={arabic ? 'rtl' : 'ltr'}>{prefix}…</div>
        <div className={`font-display leading-tight ${big ? 'mt-2 text-[2.1rem] sm:text-5xl' : 'mt-1 text-xl sm:text-2xl'}`} dir={arabic ? 'rtl' : 'ltr'}>
          {end}{arabic ? '؟' : '?'}
        </div>
      </div>
    </motion.div>
  );
}
