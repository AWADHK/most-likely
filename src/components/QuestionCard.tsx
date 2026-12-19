import { motion } from 'framer-motion';
import { useI18n } from '../lib/i18n';
import { questionEnd } from '../lib/game';
import type { RoundInfo, Bilingual } from '../lib/types';

// big "Who's most likely to … ?" card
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
      initial={{ rotateX: 70, opacity: 0, y: 20 }}
      animate={{ rotateX: 0, opacity: 1, y: 0 }}
      transition={{ type: 'spring', damping: 15, stiffness: 120 }}
      style={{ transformPerspective: 900 }}
      className="relative overflow-hidden rounded-[2rem] bg-gradient-to-br from-cyan-400 via-violet-500 to-rose-500 p-[2px] shadow-2xl shadow-violet-500/25"
    >
      <div className={`relative overflow-hidden rounded-[calc(2rem-2px)] bg-[#14112a]/95 text-center ${big ? 'px-6 py-9 sm:py-12' : 'px-5 py-5'}`}>
        <div className="shimmer pointer-events-none absolute inset-0" aria-hidden />
        <div className="relative">
          <div className="mb-3 flex flex-wrap items-center justify-center gap-2 text-xs font-bold">
            {custom ? (
              <span className="rounded-full bg-amber-400/20 px-3 py-1 text-amber-200">✍️ {author ? d.playerQuestion.replace('{name}', author) : d.playerQuestionAnon}</span>
            ) : category ? (
              <span className="rounded-full bg-white/10 px-3 py-1 text-white/70">{d.cats[category]}</span>
            ) : null}
          </div>
          <div className={`font-bold text-cyan-200/90 ${big ? 'text-lg sm:text-xl' : 'text-sm'}`} dir={arabic ? 'rtl' : 'ltr'}>{prefix}…</div>
          <div className={`font-display leading-tight ${big ? 'mt-2 text-4xl sm:text-5xl' : 'mt-1 text-2xl sm:text-3xl'}`} dir={arabic ? 'rtl' : 'ltr'}>
            {end}{arabic ? '؟' : '?'}
          </div>
        </div>
      </div>
    </motion.div>
  );
}
