// The bell in the header (#378): the signed-in person's unread alerts. Shown only in the standalone app signed in
// to Supabase (where `k.alerts` exists), and not to viewers, who are never sent plans to decide. The list itself
// loads on demand (screens.tsx). Notes that mention the person and they have not opened are items too (#408).
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { fromWebhookPauses } from '@/kernel/webhooks';
import { CLIENT } from '@/kernel/ref';
import { bellText, fromAlerts, fromMentions, fromPortalQuestions, inboxItems, INBOX_LIMIT, INBOX_POLL_MS, loadRead, markRead, saveRead, splitRead, unreadCount, type InboxItem } from '@/kernel/inbox';
import { cx } from './bits';
import { Inbox, Later } from './screens';
import { useUi } from './Shell';
import { noteOn, openNoteTarget } from './noteopen';

export function InboxBell({ onOpenPlan }: { onOpenPlan: (planId: string) => void }) {
  const k = useKernel();
  const alerts = k.alerts;
  const shown = !!alerts && k.actualRole !== 'viewer';
  const ui = useUi();
  const [alertItems, setItems] = useState<InboxItem[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [read, setRead] = useState<Set<string>>(() => loadRead(k.me));
  const [open, setOpen] = useState(false);

  useEffect(() => setRead(loadRead(k.me)), [k.me]);

  const fetch = useCallback(async () => {
    if (!alerts) return;
    try {
      setItems(fromAlerts(await alerts.myAlerts(INBOX_LIMIT)));
      setErr(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  }, [alerts]);

  // the notifications table is not in the realtime feed, so ask every minute while the tab is in view, and when it
  // comes back: a hidden tab asks nothing (each ask is a database read on the free plan's egress)
  useEffect(() => {
    if (!shown) return;
    void fetch();
    const t = setInterval(() => document.visibilityState === 'visible' && void fetch(), INBOX_POLL_MS);
    const onFocus = () => document.visibilityState === 'visible' && void fetch();
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [shown, fetch]);

  // a mention is in the list until its note is opened (NOTE_OPENED), so it is always unread while it is here
  const mentions = useMemo(() => fromMentions(k.myMentions, k.nameOf, (n) => noteOn(k, n)), [k.myMentions, k.nameOf, k.shipments, k.archived, k.exceptions, k.claims]); // eslint-disable-line react-hooks/exhaustive-deps
  // a webhook the worker paused (#383), for admins: it is read like an alert
  const pauses = useMemo(() => (k.isAdmin && k.workspace === 'live' ? fromWebhookPauses(k.events, (id) => CLIENT[id]?.name ?? id) : []), [k.isAdmin, k.workspace, k.events]);
  // questions client users passed on from the portal assistant (#417), for contributors and admins
  const questions = useMemo(() => (k.workspace === 'live' ? fromPortalQuestions(k.events, (id) => CLIENT[id]?.name ?? id) : []), [k.workspace, k.events]);
  const items = useMemo(() => inboxItems(alertItems ?? (err ? [] : null), [...mentions, ...pauses, ...questions]), [alertItems, err, mentions, pauses, questions]);

  if (!shown) return null;
  const n = items ? unreadCount(items, read) : 0;
  const mark = (keys: string[]) => {
    if (!items) return;
    const { browser, notes } = splitRead(keys);
    const next = markRead(read, browser, items);
    setRead(next);
    saveRead(k.me, next);
    if (k.canWrite) for (const id of notes) void k.openNote(id).catch(() => {});
  };

  return (
    <div className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-label={n ? `Alerts, ${n} unread` : 'Alerts'}
        aria-expanded={open}
        title="Alerts sent to you"
        className={cx('relative flex h-7 w-7 items-center justify-center rounded-[4px] hover:bg-hover', open ? 'text-ink' : 'text-muted')}
      >
        <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
          <path d="M4 11V7a4 4 0 0 1 8 0v4l1.2 1.5H2.8L4 11ZM6.5 14a1.6 1.6 0 0 0 3 0" />
        </svg>
        {n > 0 && <span className="tnum absolute -right-1 -top-0.5 min-w-[15px] rounded-full bg-red px-1 text-center text-[10px] font-semibold leading-[15px] text-white">{bellText(n)}</span>}
      </button>
      {open && (
        <Later>
          <Inbox
            items={items}
            error={err}
            read={read}
            onClose={() => setOpen(false)}
            onMarkAll={() => mark(items?.map((x) => x.key) ?? [])}
            onOpen={(x: InboxItem) => {
              setOpen(false);
              if (x.kind === 'plan') {
                mark([x.key]);
                onOpenPlan(x.ref);
              } else if (x.kind === 'radar') {
                mark([x.key]);
                ui.go('radar');
              } else if (x.kind === 'webhook' || x.kind === 'question') {
                mark([x.key]);
              } else {
                const note = k.notes.get(x.ref);
                if (note) void openNoteTarget(k, ui, note).catch(() => {});
              }
            }}
          />
        </Later>
      )}
    </div>
  );
}
