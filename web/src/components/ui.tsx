'use client';

import { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './icons';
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
  const sizes = { sm: 'ui-button-sm', md: '', lg: 'ui-button-lg' };
  const variants: Record<ButtonVariant, string> = {
    primary: 'button-primary',
    flash: 'bg-flash text-on-brand hover:bg-flash/90',
    outline: 'button-secondary',
    ghost: 'text-subtle hover:bg-surface-muted hover:text-volt',
    danger: 'bg-heat text-on-brand hover:bg-heat/90',
    warning: 'bg-amber-400/15 text-amber-300 hover:bg-amber-400/25',
  };
  return <button className={`ui-button ${sizes[size]} ${variants[variant]} ${className}`} {...props} />;
}

const fieldBase = 'ui-field';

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
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

export function Card({ className = '', children }: { className?: string; children: ReactNode }) {
  return (
    <div className={`ui-card ${className}`}>{children}</div>
  );
}

const badgeColors: Record<string, string> = {
  gray: 'bg-surface-muted text-subtle',
  green: 'bg-volt/15 text-volt',
  amber: 'bg-amber-400/15 text-amber-300',
  blue: 'bg-flash/15 text-flash',
  red: 'bg-heat/15 text-heat',
};

export function Badge({ color = 'gray', children }: { color?: keyof typeof badgeColors; children: ReactNode }) {
  return (
    <span className={`ui-badge ${badgeColors[color] ?? badgeColors.gray}`}>
      {children}
    </span>
  );
}

export function SectionHeader({ zh, right }: { en: string; zh: string; right?: ReactNode }) {
  return (
    <div className="section-header">
      <h2>{zh}</h2>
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
  const titleId = useId();
  const lastFocusedRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  // 按下时是否落在遮罩本身上（click 的目标可能是按下点与松开点的共同祖先）
  const pressedOnBackdropRef = useRef(false);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    if (!open) return;
    // 记录打开前的焦点，关闭后归还
    lastFocusedRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const node = dialogRef.current;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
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
      document.body.style.overflow = previousOverflow;
      lastFocusedRef.current?.focus();
    };
  }, [open]);

  if (!open) return null;
  return createPortal(
    <div
      className="modal-backdrop"
      onPointerDown={(e) => {
        pressedOnBackdropRef.current = e.target === e.currentTarget;
      }}
      onClick={() => {
        // 只有按下和松开都落在遮罩上才关闭：在弹窗里拖选文字、松开时鼠标移到遮罩上，
        // click 也会派发到遮罩，不能因此丢掉用户填了一半的内容
        if (!pressedOnBackdropRef.current) return;
        pressedOnBackdropRef.current = false;
        onCloseRef.current();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="modal-dialog focus:outline-none"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-heading">
          <h3 id={titleId}>{title}</h3>
          <button type="button" onClick={onClose} className="icon-button" aria-label="关闭弹窗">
            <Icon name="close" size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>, document.body
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="empty-state"><Icon name="inbox" size={30} /><div>{children}</div></div>
  );
}
