'use client';

import { useEffect, useRef } from 'react';
import type {
  ButtonHTMLAttributes,
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from 'react';

type ButtonVariant = 'primary' | 'flash' | 'outline' | 'ghost' | 'danger' | 'warning';

export function Button({
  variant = 'primary',
  size = 'md',
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: 'sm' | 'md' | 'lg';
}) {
  const base =
    'inline-flex items-center justify-center gap-1.5 font-bold tracking-wide transition-all disabled:cursor-not-allowed disabled:opacity-40 active:scale-[0.98]';
  const sizes = {
    sm: 'px-3 py-1.5 text-xs clip-corner-sm',
    md: 'px-4 py-2 text-sm clip-corner',
    lg: 'px-6 py-3 text-base clip-corner',
  };
  const variants: Record<ButtonVariant, string> = {
    primary: 'bg-volt text-volt-ink hover:brightness-110 shadow-[0_0_18px_rgba(214,255,63,0.22)]',
    flash: 'bg-flash text-black hover:brightness-110 shadow-[0_0_18px_rgba(60,220,255,0.22)]',
    outline: 'border border-edge bg-white/[0.03] text-slate-200 hover:border-volt/70 hover:text-volt',
    ghost: 'text-slate-400 hover:bg-white/5 hover:text-slate-200',
    danger: 'bg-heat text-white hover:brightness-110',
    warning: 'bg-amber-400 text-black hover:brightness-110',
  };
  return <button className={`${base} ${sizes[size]} ${variants[variant]} ${className}`} {...props} />;
}

const fieldBase =
  'w-full rounded-[4px] border border-edge bg-black/30 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-volt focus:outline-none focus:ring-1 focus:ring-volt/50 disabled:bg-white/5 disabled:text-slate-500';

export function Input({ className = '', ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={`${fieldBase} ${className}`} {...props} />;
}

export function Select({ className = '', ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={`${fieldBase} ${className}`} {...props} />;
}

export function Textarea({ className = '', ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={`${fieldBase} ${className}`} {...props} />;
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-semibold text-slate-300">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
    </label>
  );
}

export function Card({ className = '', children }: { className?: string; children: ReactNode }) {
  return (
    <div className={`clip-corner border border-edge bg-panel p-5 ${className}`}>{children}</div>
  );
}

const badgeColors: Record<string, string> = {
  gray: 'bg-white/10 text-slate-300',
  green: 'bg-volt/15 text-volt',
  amber: 'bg-amber-400/15 text-amber-300',
  blue: 'bg-flash/15 text-flash',
  red: 'bg-heat/15 text-heat',
};

export function Badge({ color = 'gray', children }: { color?: keyof typeof badgeColors; children: ReactNode }) {
  return (
    <span className={`inline-block rounded-sm px-2 py-0.5 text-xs font-semibold ${badgeColors[color]}`}>
      {children}
    </span>
  );
}

/** 双语栏目标题：斜切英文小标 + 中文大标 */
export function SectionHeader({ en, zh, right }: { en: string; zh: string; right?: ReactNode }) {
  return (
    <div className="mb-4 flex items-center gap-3">
      <span className="clip-corner-sm bg-volt px-2.5 py-1 text-[10px] font-black uppercase tracking-[0.25em] text-volt-ink">
        {en}
      </span>
      <h2 className="text-lg font-black text-white">{zh}</h2>
      {right && <div className="ml-auto">{right}</div>}
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const lastFocusedRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    if (!open) return;
    // 记录打开前的焦点，关闭后归还
    lastFocusedRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const node = dialogRef.current;
    node?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCloseRef.current();
        return;
      }
      if (e.key !== 'Tab' || !node) return;
      // 简单焦点陷阱：Tab / Shift+Tab 在弹窗内循环
      const focusables = Array.from(
        node.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => el.offsetParent !== null || el === document.activeElement);
      if (focusables.length === 0) {
        e.preventDefault();
        node.focus();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || active === node)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      lastFocusedRef.current?.focus();
    };
  }, [open]);

  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      onClick={() => onCloseRef.current()}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className="clip-corner w-full max-w-md border border-edge bg-panel p-5 shadow-2xl focus:outline-none"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between">
          <h3 className="font-black text-white">{title}</h3>
          <button onClick={onClose} className="text-slate-500 hover:text-volt" aria-label="关闭">
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return (
    <p className="border border-dashed border-edge px-4 py-10 text-center text-sm text-slate-500">
      {children}
    </p>
  );
}
