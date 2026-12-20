import { createContext, useCallback, useContext, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { play } from '../lib/sound';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'dark';

const variants: Record<Variant, string> = {
  primary: 'btn-3d bg-brand text-white [--btn-base:var(--color-brand-dark)] hover:brightness-105',
  secondary: 'btn-3d bg-paper text-ink border border-line [--btn-base:#d9deea] hover:bg-cream',
  ghost: 'bg-transparent text-ink/70 hover:bg-ink/5',
  danger: 'btn-3d bg-rose-500 text-white [--btn-base:#be123c] hover:brightness-105',
  dark: 'btn-3d bg-ink text-white [--btn-base:#070d1f] hover:brightness-110',
};

export function Button({
  variant = 'primary', size = 'md', className = '', loading, children, onClick, disabled, ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md' | 'lg'; loading?: boolean }) {
  const sizes = { sm: 'h-10 px-3.5 text-sm rounded-xl', md: 'h-12 px-5 text-base rounded-2xl', lg: 'h-14 px-6 text-lg rounded-2xl' };
  return (
    <button
      {...rest}
      disabled={disabled || loading}
      onClick={(e) => { play('click'); onClick?.(e); }}
      className={`inline-flex items-center justify-center gap-2 font-bold transition-[transform,box-shadow,filter,background-color] duration-100 disabled:opacity-45 disabled:pointer-events-none select-none ${sizes[size]} ${variants[variant]} ${className}`}
    >
      {loading ? <span className="h-5 w-5 animate-spin rounded-full border-2 border-current/30 border-t-current" /> : children}
    </button>
  );
}

export function Card({ className = '', children }: { className?: string; children: ReactNode }) {
  return <div className={`rounded-3xl border border-line bg-paper shadow-soft ${className}`}>{children}</div>;
}

// small heading used at the top of cards
export function SectionTitle({ icon, children, aside }: { icon?: ReactNode; children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-2">
      <h2 className="flex items-center gap-2 text-base font-extrabold">
        {icon && <span className="grid h-8 w-8 place-items-center rounded-xl bg-cream text-lg">{icon}</span>}
        {children}
      </h2>
      {aside}
    </div>
  );
}

// pill tabs, used for create/join and the lobby sections
export function Tabs<T extends string>({ value, onChange, items }: {
  value: T; onChange: (v: T) => void; items: { v: T; label: ReactNode }[];
}) {
  return (
    <div className="flex rounded-2xl bg-cream p-1" role="tablist">
      {items.map((it) => {
        const on = it.v === value;
        return (
          <button
            key={it.v}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => { play('click'); onChange(it.v); }}
            className={`relative h-10 flex-1 rounded-xl text-sm font-bold transition ${on ? 'text-ink' : 'text-ink/50 hover:text-ink/80'}`}
          >
            {on && <motion.span layoutId={`tab-${items.map((x) => x.v).join('')}`} className="absolute inset-0 rounded-xl bg-paper shadow-soft" transition={{ type: 'spring', damping: 30, stiffness: 400 }} />}
            <span className="relative">{it.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export function Modal({ open, onClose, title, children, wide }: {
  open: boolean; onClose: () => void; title?: ReactNode; children: ReactNode; wide?: boolean;
}) {
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
          onClick={onClose}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            className={`w-full ${wide ? 'sm:max-w-2xl' : 'sm:max-w-md'} max-h-[88vh] overflow-y-auto rounded-t-[28px] bg-paper px-5 pb-6 pt-3 shadow-lift sm:rounded-[28px] sm:pt-5`}
            initial={{ y: 80 }} animate={{ y: 0 }} exit={{ y: 80, opacity: 0 }}
            transition={{ type: 'spring', damping: 28, stiffness: 320 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-line sm:hidden" aria-hidden />
            {title && (
              <div className="mb-4 flex items-center justify-between gap-3">
                <h2 className="text-xl font-extrabold">{title}</h2>
                <button onClick={onClose} className="grid h-9 w-9 place-items-center rounded-full bg-cream text-ink/60 hover:bg-line" aria-label="close">✕</button>
              </div>
            )}
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function ConfirmModal({ open, text, confirmLabel, cancelLabel, onConfirm, onClose, danger }: {
  open: boolean; text: string; confirmLabel: string; cancelLabel: string; onConfirm: () => void; onClose: () => void; danger?: boolean;
}) {
  return (
    <Modal open={open} onClose={onClose}>
      <div className="mb-2 text-center text-4xl">{danger ? '⚠️' : '🤔'}</div>
      <p className="mb-6 text-center text-lg font-bold">{text}</p>
      <div className="flex gap-3">
        <Button variant="secondary" className="flex-1" onClick={onClose}>{cancelLabel}</Button>
        <Button variant={danger ? 'danger' : 'primary'} className="flex-1" onClick={() => { onConfirm(); onClose(); }}>{confirmLabel}</Button>
      </div>
    </Modal>
  );
}

export function Chip({ active, onClick, children, disabled }: { active: boolean; onClick?: () => void; children: ReactNode; disabled?: boolean }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => { play('click'); onClick?.(); }}
      className={`rounded-full border px-3.5 py-2 text-sm font-semibold transition disabled:cursor-default ${
        active ? 'border-ink bg-ink text-white' : 'border-line bg-paper text-ink/70 hover:border-ink/30'
      }`}
    >
      {children}
    </button>
  );
}

// ---------- toasts ----------
interface Toast { id: number; text: string; tone: 'error' | 'info' }
const ToastCtx = createContext<(text: string, tone?: Toast['tone']) => void>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((text: string, tone: Toast['tone'] = 'info') => {
    const id = Date.now() + Math.random();
    if (tone === 'error') play('error');
    setToasts((t) => [...t.filter((x) => x.text !== text), { id, text, tone }].slice(-3));
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3200);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 top-3 z-[60] flex flex-col items-center gap-2 px-4">
        <AnimatePresence>
          {toasts.map((t) => (
            <motion.div
              key={t.id}
              initial={{ y: -20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -20, opacity: 0 }}
              className={`rounded-2xl px-4 py-3 text-sm font-semibold text-white shadow-lift ${t.tone === 'error' ? 'bg-rose-500' : 'bg-ink'}`}
            >
              {t.text}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastCtx.Provider>
  );
}

export const useToast = () => useContext(ToastCtx);
