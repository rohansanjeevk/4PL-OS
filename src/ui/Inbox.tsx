// The alerts inbox (#378), opened from the bell in the header (InboxBell.tsx): the person's own alerts, newest
// first, each with when it came, how it went out, and a button that opens the plan in the ops room. Read and
// unread are kept in this browser. Notes that mention the person (#408) stay unread until the note is opened.
import { useState } from 'react';
import { filterInbox, INBOX_KIND_LABEL, unreadCount, type InboxItem, type InboxQueue } from '@/kernel/inbox';
import { Btn, cx, useDialog, Waiting } from './bits';
import { rel } from './format';

export function Inbox({
  items,
  error,
  read,
  onClose,
  onMarkAll,
  onOpen,
}: {
  items: InboxItem[] | null;
  error: string | null;
  read: ReadonlySet<string>;
  onClose: () => void;
  onMarkAll: () => void;
  onOpen: (x: InboxItem) => void;
}) {
  const ref = useDialog(onClose);
  const now = Date.now();
  const unread = items ? unreadCount(items, read) : 0;
  const [queue, setQueue] = useState<InboxQueue>('all');
  const shown = items ? filterInbox(items, read, queue) : null;
  return (
    <div
      ref={ref}
      role="dialog"
      aria-label="Alerts"
      tabIndex={-1}
      className="absolute right-0 top-9 z-40 w-[380px] max-w-[92vw] rounded-[6px] border border-line bg-panel shadow-lg"
    >
      <div className="flex items-center gap-2 border-b border-line px-3 py-2">
        <div className="text-[13px] font-semibold">Alerts</div>
        <div className="tnum text-[12px] text-muted">{items ? `${unread} unread` : ''}</div>
        <div className="ml-auto flex items-center gap-1">
          {unread > 0 && <Btn onClick={onMarkAll}>Mark all read</Btn>}
          <Btn onClick={onClose}>Close</Btn>
        </div>
      </div>
      {!!items?.length && (
        <div className="flex flex-wrap items-center gap-1 border-b border-line2 px-3 py-1.5">
          {(
            [
              ['unread', 'Unread'],
              ['read', 'Read'],
              ['all', 'All alerts'],
            ] as const
          ).map(([val, label]) => (
            <button key={val} aria-pressed={queue === val} onClick={() => setQueue(val)} className={cx('min-h-[36px] rounded-[4px] px-2.5 text-[12px] sm:min-h-[26px]', queue === val ? 'bg-ink text-bg' : 'hover:bg-hover')}>
              {label}
            </button>
          ))}
          <span className="ml-auto text-[12px] text-muted" data-testid="inbox-queue-count">
            {shown?.length ?? 0} of {items.length} shown
          </span>
        </div>
      )}
      <div className="max-h-[420px] overflow-y-auto">
        {error && <p className="px-3 py-2 text-[12px] text-red">Could not read your alerts: {error}</p>}
        {!items && !error && <Waiting className="px-3 py-3 text-[12px]">Reading your alerts…</Waiting>}
        {items && items.length === 0 && (
          <p className="px-3 py-3 text-[12px] text-muted">Nothing yet. When the scheduled worker drafts an ops plan for you to decide, raises a radar warning, or a colleague mentions you in a note, it shows here.</p>
        )}
        {!!items?.length && !shown?.length && <p className="px-3 py-3 text-[12px] text-muted">No alerts in this queue.</p>}
        {shown?.map((x) => {
          const isNew = !read.has(x.key);
          return (
            <div key={x.key} className={cx('border-b border-line2 px-3 py-2', isNew && 'bg-sel')} aria-label={`${isNew ? 'Unread: ' : ''}${x.subject}`} role="article">
              <div className="flex items-start gap-2">
                <i className={cx('mt-[6px] inline-block h-1.5 w-1.5 shrink-0 rounded-full', isNew ? 'bg-ai' : 'bg-transparent')} aria-hidden />
                <div className="min-w-0 flex-1">
                  <div className={cx('text-[12.5px] leading-snug', isNew && 'font-medium')}>{x.subject}</div>
                  <div className="text-[11.5px] text-muted">
                    {INBOX_KIND_LABEL[x.kind]} · {rel(x.at, now)}
                    {x.status ? ` · ${x.status}` : ''}
                  </div>
                </div>
                {x.kind === 'plan' && (
                  <Btn kind="ai" onClick={() => onOpen(x)}>
                    Open the plan
                  </Btn>
                )}
                {x.kind === 'radar' && (
                  <Btn kind="ai" onClick={() => onOpen(x)}>
                    Open the radar
                  </Btn>
                )}
                {x.kind === 'mention' && (
                  <Btn kind="ai" onClick={() => onOpen(x)}>
                    Open the note
                  </Btn>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
