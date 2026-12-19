import React, { useEffect, useRef, useState } from 'react';
import type { ExceptionState, Mode, Severity, ShipmentStatus } from '@/kernel/types';
import { dur } from './format';
import { slaDue } from '@/kernel/rules';

export function cx(...a: (string | false | null | undefined)[]) {
  return a.filter(Boolean).join(' ');
}

const sevStyle: Record<Severity, string> = {
  critical: 'bg-red text-white',
  high: 'bg-redbg text-red',
  medium: 'bg-amberbg text-amber',
  low: 'bg-sel text-muted',
};
export function Sev({ s }: { s: Severity }) {
  return (
    <span className={cx('inline-flex h-[18px] items-center rounded-[3px] px-1.5 text-[11px] font-semibold capitalize', sevStyle[s])}>{s}</span>
  );
}

const statusStyle: Partial<Record<ShipmentStatus, string>> = {
  Delivered: 'text-ok',
  'In customs': 'text-amber',
  Planned: 'text-faint',
};
export function Status({ s }: { s: ShipmentStatus }) {
  return <span className={cx('whitespace-nowrap', statusStyle[s] ?? 'text-ink')}>{s}</span>;
}

export function ModeIcon({ m, className = '' }: { m: Mode; className?: string }) {
  const p = { width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, className, 'aria-label': m, role: 'img' };
  switch (m) {
    case 'ocean':
      return (
        <svg {...p}>
          <path d="M2 10h12l-1.6 3H3.6z" />
          <path d="M5 10V6h5v4M7.5 6V3.5" />
          <path d="M1.5 14.5c1 .6 2 .6 3 0s2-.6 3 0 2 .6 3 0 2-.6 3 0" />
        </svg>
      );
    case 'air':
      return (
        <svg {...p}>
          <path d="M14.5 6.5c0-.8-.7-1.2-1.4-1L9.5 6.6 5.2 2.6l-1.4.4 2.5 4.6-2.8.8-1.4-1.2-1 .3 1 2.4 10.9-2.9c.9-.2 1.5-.7 1.5-1.5z" />
          <path d="M2 13.5h12" />
        </svg>
      );
    case 'road':
      return (
        <svg {...p}>
          <path d="M1.5 4.5h8v7h-8zM9.5 7h3l2 2.5v2h-5" />
          <circle cx="4.5" cy="12" r="1.3" />
          <circle cx="12" cy="12" r="1.3" />
        </svg>
      );
    case 'warehouse':
      return (
        <svg {...p}>
          <path d="M1.5 6 8 2.5 14.5 6v7.5h-13z" />
          <path d="M4.5 13.5V9h7v4.5M4.5 11h7" />
        </svg>
      );
  }
}

export function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="mono inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-[3px] border border-line bg-raise px-1 text-[10.5px] text-muted">
      {children}
    </kbd>
  );
}

export function SlaClock({ x, now }: { x: ExceptionState; now: number }) {
  if (x.state === 'resolved') return <span className="text-ok">Resolved</span>;
  if (x.state === 'cleared') return <span className="text-muted">Cleared by data</span>;
  const due = slaDue(x);
  const left = due - now;
  const label = x.state === 'open' ? 'ack' : 'resolve';
  if (left < 0)
    return (
      <span className="font-semibold text-red">
        {label} breached {dur(-left)}
      </span>
    );
  return (
    <span className={left < 3600_000 ? 'font-semibold text-amber' : 'text-muted'}>
      {label} in {dur(left)}
    </span>
  );
}

/** A small turning ring (#469), for a button or a line of text whose words already say what is happening
 *  ("Reading…"). Hidden from screen readers: the words are what they hear. */
export function Spin({ className }: { className?: string }) {
  return <span aria-hidden="true" data-testid="spin" className={cx('wait-ring', className)} />;
}

/** The app waiting for data (#469): a parcel travelling between two stops, with the words beside it. Announced to
 *  screen readers as a status. `slow` appears under the words once the wait passes `slowAfter` (8 s by default), so
 *  a long first load does not look frozen. `size="lg"` is for a whole screen; `inline` sits in a line of text. */
export function Waiting({
  children,
  slow,
  slowAfter = 8000,
  size = 'md',
  inline,
  tone = 'muted',
  className,
}: {
  children: React.ReactNode;
  /** `ai` when Claude is doing the work. */
  tone?: 'muted' | 'ai';
  slow?: React.ReactNode;
  slowAfter?: number;
  size?: 'md' | 'lg';
  inline?: boolean;
  className?: string;
}) {
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (!slow) return;
    const t = setTimeout(() => setLate(true), slowAfter);
    return () => clearTimeout(t);
  }, [slow, slowAfter]);
  const ink = tone === 'ai' ? 'text-ai' : 'text-muted';
  const route = (
    <span aria-hidden="true" className={cx('wait-route', size === 'lg' && 'wait-lg')}>
      <span className="wait-stop a" />
      <span className="wait-parcel" />
      <span className="wait-stop b" />
    </span>
  );
  if (inline)
    return (
      <span role="status" data-testid="waiting" className={cx('inline-flex items-center gap-2', ink, className)}>
        {route}
        <span>{children}</span>
      </span>
    );
  if (size === 'lg')
    return (
      <div role="status" data-testid="waiting" className={cx('flex h-full min-h-[260px] flex-col items-center justify-center gap-4 px-8 py-10 text-center', className)}>
        {route}
        <div className="text-[14px] font-medium text-ink">{children}</div>
        {late && slow && <div className="max-w-[46ch] text-[12.5px] text-muted">{slow}</div>}
      </div>
    );
  return (
    <div role="status" data-testid="waiting" className={cx('flex items-center gap-3', ink, className)}>
      {route}
      <div>
        <div>{children}</div>
        {late && slow && <div className="mt-0.5 text-[12px] text-faint">{slow}</div>}
      </div>
    </div>
  );
}

export function Btn({
  children,
  onClick,
  kind = 'ghost',
  disabled,
  busy,
  title,
  className,
  type = 'button',
}: {
  children: React.ReactNode;
  onClick?: () => void;
  kind?: 'ghost' | 'solid' | 'line' | 'ai';
  disabled?: boolean;
  /** Work started by this button is under way: shows a turning ring before the words (#469). */
  busy?: boolean;
  title?: string;
  className?: string;
  type?: 'button' | 'submit';
}) {
  const k = {
    ghost: 'hover:bg-hover text-ink',
    solid: 'bg-ink text-bg hover:opacity-90',
    line: 'border border-line bg-raise hover:bg-hover',
    ai: 'bg-aibg text-ai hover:opacity-90',
  }[kind];
  return (
    <button
      type={type}
      title={title}
      disabled={disabled}
      onClick={onClick}
      aria-busy={busy || undefined}
      className={cx('inline-flex h-7 items-center gap-1.5 rounded-[4px] px-2.5 text-[12.5px] font-medium disabled:cursor-not-allowed', busy ? 'disabled:opacity-70' : 'disabled:opacity-40', k, className)}
    >
      {busy && <Spin />}
      {children}
    </button>
  );
}

export function Stat({ label, value, sub, tone }: { label: string; value: React.ReactNode; sub?: React.ReactNode; tone?: 'red' | 'amber' | 'ok' }) {
  const c = tone === 'red' ? 'text-red' : tone === 'amber' ? 'text-amber' : tone === 'ok' ? 'text-ok' : 'text-ink';
  return (
    <div className="border-r border-line px-4 py-3 last:border-r-0">
      <div className="text-[11.5px] text-muted">{label}</div>
      <div className={cx('tnum mt-0.5 text-[26px] font-semibold leading-none', c)}>{value}</div>
      {sub && <div className="mt-1 text-[11.5px] text-muted">{sub}</div>}
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="flex h-full min-h-[240px] flex-col items-start justify-center gap-2 px-8 py-10">
      <div className="text-[15px] font-semibold">{title}</div>
      <div className="max-w-[56ch] text-muted">{children}</div>
    </div>
  );
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

/** Keyboard behaviour for a dialog (#347): put the returned ref on the element with role="dialog" (with tabIndex={-1}).
 *  On open, focus moves inside unless the dialog already focused a field; Tab and Shift+Tab stay inside; Escape closes
 *  it and goes no further, so the drawer behind stays open; on close, focus goes back to the control that opened it. */
export function useDialog<T extends HTMLElement = HTMLDivElement>(onClose: () => void) {
  const ref = useRef<T>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const items = () => [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.getClientRects().length > 0);
    if (!el.contains(document.activeElement)) (items()[0] ?? el).focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close.current();
        return;
      }
      if (e.key !== 'Tab') return;
      const list = items();
      const at = document.activeElement;
      if (!list.length) {
        e.preventDefault();
        el.focus();
      } else if (e.shiftKey && (at === list[0] || at === el)) {
        e.preventDefault();
        list[list.length - 1].focus();
      } else if (!e.shiftKey && at === list[list.length - 1]) {
        e.preventDefault();
        list[0].focus();
      }
    };
    // anything Tab reaches that the list above misses (a radio group, say) is pulled back in, unless it is in another dialog
    const onFocusIn = (e: FocusEvent) => {
      const t = e.target;
      if (t instanceof Node && !el.contains(t) && !(t instanceof Element && t.closest('[aria-modal="true"]'))) (items()[0] ?? el).focus();
    };
    el.addEventListener('keydown', onKey);
    document.addEventListener('focusin', onFocusIn);
    return () => {
      el.removeEventListener('keydown', onKey);
      document.removeEventListener('focusin', onFocusIn);
      if (opener && opener !== document.body && opener.isConnected) opener.focus();
    };
  }, []);
  return ref;
}
