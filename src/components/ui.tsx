import { createContext, useCallback, useContext, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { play } from '../lib/sound';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';

const variants: Record<Variant, string> = {
  primary:
    'bg-amber-300 text-ink border-[3px] border-ink pop-shadow hover:bg-amber-200',
  secondary: 'bg-paper text-ink border-[3px] border-ink pop-shadow-sm hover:bg-sky-100',
  ghost: 'bg-transparent text-ink/80 hover:bg-ink/10',
  danger: 'bg-rose-400 text-ink border-[3px] border-ink pop-shadow hover:bg-rose-300',
};

export function Button({
  variant = 'primary', size = 'md', className = '', loading, children, onClick, disabled, ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md' | 'lg'; loading?: boolean }) {
  const sizes = { sm: 'h-9 px-3 text-sm rounded-lg', md: 'h-12 px-5 text-base rounded-xl', lg: 'h-14 px-6 text-lg rounded-xl' };
  return (
    <button
      {...rest}
      disabled={disabled || loading}
      onClick={(e) => { play('click'); onClick?.(e); }}
      className={`inline-flex items-center justify-center gap-2 font-bold transition active:translate-x-[3px] active:translate-y-[3px] active:shadow-none disabled:opacity-50 disabled:pointer-events-none select-none ${sizes[size]} ${variants[variant]} ${className}`}
    >
      {loading ? <span className="h-5 w-5 animate-spin rounded-full border-2 border-ink/40 border-t-ink" /> : children}
    </button>
  );
}

export function Card({ className = '', children }: { className?: string; children: ReactNode }) {
  return <div className={`rounded-2xl border-[3px] border-ink bg-paper pop-shadow ${className}`}>{children}</div>;
}

export function Modal({ open, onClose, title, children, wide }: {
  open: boolean; onClose: () => void; title?: ReactNode; children: ReactNode; wide?: boolean;
}) {
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-ink/50 p-0 sm:p-4"
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
          onClick={onClose}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            className={`w-full ${wide ? 'sm:max-w-2xl' : 'sm:max-w-md'} max-h-[88vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl border-[3px] border-ink bg-paper p-5 pop-shadow-lg`}
            initial={{ y: 60, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 60, opacity: 0 }}
            transition={{ type: 'spring', damping: 26, stiffness: 300 }}
            onClick={(e) => e.stopPropagation()}
          >
            {title && (
              <div className="mb-4 flex items-center justify-between gap-3">
                <h2 className="text-xl font-extrabold">{title}</h2>
                <button onClick={onClose} className="grid h-9 w-9 place-items-center rounded-full border-2 border-ink bg-rose-300 text-lg font-black hover:bg-rose-400" aria-label="close">✕</button>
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
      <p className="mb-5 text-lg font-semibold">{text}</p>
      <div className="flex gap-3">
        <Button variant={danger ? 'danger' : 'primary'} className="flex-1" onClick={() => { onConfirm(); onClose(); }}>{confirmLabel}</Button>
        <Button variant="secondary" className="flex-1" onClick={onClose}>{cancelLabel}</Button>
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
      className={`rounded-full border-2 px-3 py-1.5 text-sm font-bold transition disabled:cursor-default ${
        active ? 'border-ink bg-sky-300 text-ink' : 'border-ink/30 bg-paper text-ink/60 hover:text-ink'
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
              className={`rounded-xl border-[3px] border-ink px-4 py-2.5 text-sm font-bold pop-shadow-sm ${t.tone === 'error' ? 'bg-rose-400 text-ink' : 'bg-amber-200 text-ink'}`}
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
