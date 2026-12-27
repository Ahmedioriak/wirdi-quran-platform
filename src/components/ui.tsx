import React, { useEffect, useId, useRef, useState } from 'react';
import { Check, CircleAlert, Minus, Plus, X } from 'lucide-react';

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

/* ------------------------------ Buttons ------------------------------ */

type ButtonVariant = 'primary' | 'accent' | 'tonal' | 'outline' | 'ghost' | 'danger' | 'glass';

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary: 'bg-primary text-on-primary hover:bg-primary-hover',
  accent: 'bg-accent text-on-accent hover:bg-accent-hover',
  tonal: 'bg-primary-soft text-primary-ink hover:bg-sunken',
  outline: 'border border-line-strong bg-surface text-ink hover:border-primary',
  ghost: 'text-primary-ink hover:bg-primary-soft',
  danger: 'bg-danger-soft text-danger hover:brightness-95',
  glass: 'bg-white/14 text-white hover:bg-white/22',
};

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: 'md' | 'sm' | 'lg';
  icon?: React.ReactNode;
  loading?: boolean;
}

export const Spinner: React.FC<{ className?: string }> = ({ className }) => (
  <span
    aria-hidden="true"
    className={cx('inline-block animate-spin rounded-full border-2 border-current border-t-transparent', className ?? 'size-4')}
  />
);

export const Button: React.FC<ButtonProps> = ({
  variant = 'primary',
  size = 'md',
  icon,
  loading,
  className,
  children,
  disabled,
  ...rest
}) => (
  <button
    type="button"
    disabled={disabled || loading}
    className={cx(
      'relative inline-flex shrink-0 items-center justify-center gap-2 rounded-ctl font-medium whitespace-nowrap disabled:opacity-50',
      size === 'lg' && 'h-13 px-4 text-base',
      size === 'md' && 'h-11 px-4.5 text-sm',
      /* 36px visual, 44px hit area */
      size === 'sm' && 'h-9 px-3 text-[13px] after:absolute after:-inset-y-1 after:inset-x-0',
      BUTTON_VARIANTS[variant],
      className,
    )}
    {...rest}
  >
    {loading ? <Spinner /> : icon}
    {children}
  </button>
);

interface IconButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  active?: boolean;
}

export const IconButton: React.FC<IconButtonProps> = ({ label, active, className, children, ...rest }) => (
  <button
    type="button"
    aria-label={label}
    aria-pressed={active}
    title={label}
    className={cx(
      'inline-flex size-11 shrink-0 items-center justify-center rounded-full disabled:opacity-35',
      active ? 'bg-primary text-on-primary' : 'text-ink hover:bg-sunken',
      className,
    )}
    {...rest}
  >
    {children}
  </button>
);

/* ------------------------------ Inputs ------------------------------ */

interface SegmentedProps<T extends string | number> {
  label: string;
  value: T;
  options: ReadonlyArray<{ value: T; label: React.ReactNode }>;
  onChange: (value: T) => void;
  className?: string;
}

export function Segmented<T extends string | number>({ label, value, options, onChange, className }: SegmentedProps<T>) {
  return (
    <div role="group" aria-label={label} className={cx('flex gap-1 rounded-[14px] bg-sunken p-1', className)}>
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={String(opt.value)}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(opt.value)}
            className={cx(
              'inline-flex h-9 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-[10px] px-2 text-[13px] whitespace-nowrap',
              active ? 'bg-surface font-medium text-primary-ink shadow-card' : 'text-ink-2 hover:text-ink',
            )}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

export const Switch: React.FC<{
  checked: boolean;
  onChange: (checked: boolean) => void;
  'aria-label'?: string;
}> = ({ checked, onChange, ...rest }) => (
  <span className="relative inline-flex h-7 w-12 shrink-0">
    <input
      type="checkbox"
      role="switch"
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
      className="peer absolute -inset-2 z-10 cursor-pointer opacity-0"
      {...rest}
    />
    <span
      aria-hidden="true"
      className="absolute inset-0 rounded-full bg-line-strong transition-colors peer-checked:bg-primary peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-primary"
    />
    <span
      aria-hidden="true"
      className="absolute top-1 right-1 size-5 rounded-full bg-white shadow transition-transform peer-checked:-translate-x-5 dark:peer-checked:bg-on-primary"
    />
  </span>
);

/** A labelled row whose whole area toggles the switch. */
export const SwitchRow: React.FC<{
  title: string;
  hint?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}> = ({ title, hint, checked, onChange }) => (
  <label className="flex min-h-13 cursor-pointer items-center justify-between gap-4 px-4 py-2.5">
    <span className="min-w-0">
      <span className="block text-sm font-medium">{title}</span>
      {hint ? <span className="mt-0.5 block text-xs leading-relaxed text-ink-2">{hint}</span> : null}
    </span>
    <Switch checked={checked} onChange={onChange} />
  </label>
);

export const NumberField: React.FC<{
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  step?: number;
}> = ({ label, value, min, max, onChange, step = 1 }) => {
  const id = useId();
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  const commit = (n: number) => {
    const next = Math.max(min, Math.min(max, Number.isFinite(n) && n ? Math.trunc(n) : min));
    setDraft(String(next));
    if (next !== value) onChange(next);
  };
  return (
    <div className="min-w-0 flex-1">
      <label htmlFor={id} className="mb-1.5 block text-xs text-ink-2">
        {label}
      </label>
      <div className="flex h-11 items-center rounded-ctl border border-line-strong bg-surface focus-within:border-primary">
        <button
          type="button"
          aria-label={`زيادة ${label}`}
          disabled={value >= max}
          onClick={() => commit(value + step)}
          className="flex h-full w-10 shrink-0 items-center justify-center text-ink-2 hover:text-primary disabled:opacity-30"
        >
          <Plus className="size-4" />
        </button>
        <input
          id={id}
          type="number"
          inputMode="numeric"
          min={min}
          max={max}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => commit(Number(draft))}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commit(Number(draft));
          }}
          className="tabular w-full min-w-0 flex-1 bg-transparent text-center text-sm font-medium focus:outline-hidden"
        />
        <button
          type="button"
          aria-label={`إنقاص ${label}`}
          disabled={value <= min}
          onClick={() => commit(value - step)}
          className="flex h-full w-10 shrink-0 items-center justify-center text-ink-2 hover:text-primary disabled:opacity-30"
        >
          <Minus className="size-4" />
        </button>
      </div>
    </div>
  );
};

/* ------------------------------ Layout ------------------------------ */

export const Section: React.FC<{
  title: string;
  hint?: string;
  action?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}> = ({ title, hint, action, className, children }) => (
  <section className={className}>
    <div className="mb-2.5 flex min-h-9 items-center justify-between gap-3 px-1">
      <div className="min-w-0">
        <h2 className="text-base font-semibold">{title}</h2>
        {hint ? <p className="mt-0.5 text-[13px] leading-relaxed text-ink-2">{hint}</p> : null}
      </div>
      {action}
    </div>
    {children}
  </section>
);

export const Progress: React.FC<{ value: number; label: string }> = ({ value, label }) => {
  const pct = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuenow={pct}
      aria-valuemin={0}
      aria-valuemax={100}
      className="h-2 w-full overflow-hidden rounded-full bg-sunken"
    >
      <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
    </div>
  );
};

export const Empty: React.FC<{ icon: React.ReactNode; children: React.ReactNode; action?: React.ReactNode }> = ({
  icon,
  children,
  action,
}) => (
  <div className="card flex flex-col items-center gap-3 px-6 py-8 text-center">
    <span className="text-primary" aria-hidden="true">
      {icon}
    </span>
    <p className="max-w-sm text-sm leading-relaxed text-ink-2">{children}</p>
    {action}
  </div>
);

export const Notice: React.FC<{ tone?: 'ok' | 'warn' | 'error'; children: React.ReactNode }> = ({
  tone = 'ok',
  children,
}) => (
  <div
    role={tone === 'error' ? 'alert' : 'status'}
    className={cx(
      'flex items-start gap-2.5 rounded-2xl px-4 py-3 text-[13px] leading-relaxed',
      tone === 'ok' && 'bg-primary-soft text-primary-ink',
      tone === 'warn' && 'bg-accent-soft text-accent-ink',
      tone === 'error' && 'bg-danger-soft text-danger',
    )}
  >
    {tone === 'ok' ? <Check className="mt-0.5 size-4 shrink-0" /> : <CircleAlert className="mt-0.5 size-4 shrink-0" />}
    <div className="min-w-0">{children}</div>
  </div>
);

/* ------------------------------ Sheet ------------------------------ */

export const Sheet: React.FC<{
  open: boolean;
  onClose: () => void;
  title: string;
  hideTitle?: boolean;
  header?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}> = ({ open, onClose, title, hideTitle, header, className, children }) => {
  const ref = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className={cx('sheet', className)}
      aria-label={title}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {open ? (
        <>
          <div className="flex shrink-0 items-center gap-2 py-2 ps-5 pe-2">
            <div className="min-w-0 flex-1">
              {header ?? (
                <h2 className={hideTitle ? 'sr-only' : 'text-base font-semibold'}>{title}</h2>
              )}
            </div>
            <IconButton label="إغلاق" onClick={onClose}>
              <X className="size-5" />
            </IconButton>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-[calc(env(safe-area-inset-bottom)+1.25rem)] sm:px-5">
            {children}
          </div>
        </>
      ) : null}
    </dialog>
  );
};

/* ------------------------------ Toasts ------------------------------ */

type ToastListener = (msg: string) => void;
let toastListener: ToastListener | null = null;

export function toast(message: string): void {
  toastListener?.(message);
}

export const Toaster: React.FC = () => {
  const [msg, setMsg] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    toastListener = (m) => {
      setMsg(m);
      const el = ref.current;
      try {
        /* Popover puts the toast in the top layer, above any open sheet */
        if (el?.matches(':popover-open')) el.hidePopover();
        el?.showPopover();
      } catch {
        /* Older browsers: still announced to screen readers */
      }
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        try {
          ref.current?.hidePopover();
        } catch {
          /* ignore */
        }
        setMsg(null);
      }, 3600);
    };
    return () => {
      toastListener = null;
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  return (
    <div
      ref={ref}
      popover="manual"
      role="status"
      aria-live="polite"
      className="fixed inset-x-0 top-[calc(env(safe-area-inset-top)+0.75rem)] bottom-auto m-0 mx-auto w-fit max-w-[min(26rem,calc(100vw-2rem))] rounded-2xl bg-ground px-4 py-3 text-center text-[13px] leading-relaxed font-medium text-white shadow-float"
    >
      {msg}
    </div>
  );
};
