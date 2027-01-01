// Notes with @mentions (#379), shown under an exception, on a shipment and on a claim. Internal: a client never
// sees them (kernel/notes.ts says why). Plain text up to 2,000 characters; an edit keeps the earlier versions.
import { useMemo, useState } from 'react';
import { editDraft, useDraft } from './drafts';
import { useKernel } from '@/kernel/kernel';
import { filterNotes, NOTE_MAX, notesFor, type Note, type NoteQueue, type NoteTarget } from '@/kernel/notes';
import { Btn, cx } from './bits';
import { abs, rel } from './format';

const field = 'w-full rounded-[4px] border border-line bg-raise p-2 text-[16px] leading-[1.45] sm:text-[12.5px]';

/** Pick people to mention from the team list; with nobody else known, says mentions are off. */
function MentionPicker({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const k = useKernel();
  const left = k.mentionCandidates.filter((p) => !value.includes(p.id));
  if (!k.mentionCandidates.length)
    return (
      <p className="text-[11.5px] text-muted">
        Mentions are off: nobody else on the team is known here yet. In the standalone app with sign-in, anyone on the team who can work in the app can be mentioned.
      </p>
    );
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {value.map((id) => (
        <span key={id} className="inline-flex items-center gap-1 rounded-[4px] bg-aibg px-1.5 py-0.5 text-[12px] text-ai">
          @{k.nameOf(id)}
          <button type="button" className="hover:underline" aria-label={`Remove ${k.nameOf(id)}`} onClick={() => onChange(value.filter((x) => x !== id))}>
            ×
          </button>
        </span>
      ))}
      {left.length > 0 && (
        <select
          aria-label="Mention someone"
          className="h-7 rounded-[4px] border border-line bg-raise px-1.5 text-[12.5px]"
          value=""
          onChange={(e) => e.target.value && onChange([...value, e.target.value])}
        >
          <option value="">Mention someone…</option>
          {left.map((p) => (
            <option key={p.id} value={p.id}>
              {k.nameOf(p.id)}
            </option>
          ))}
        </select>
      )}
      {k.peopleFrom === 'log' && <span className="text-[11.5px] text-muted">people who have worked in this copy of the app</span>}
    </div>
  );
}

interface NoteDraft {
  text: string;
  mentions: string[];
}

/** The text lives in the draft, which belongs to the record the note is about (#1164). */
function Editor({ draft, label, onSave }: { draft: ReturnType<typeof useDraft<NoteDraft>>; label: string; onSave: (text: string, mentions: string[]) => Promise<unknown> }) {
  const { text, mentions } = draft.value ?? { text: '', mentions: [] };
  const busy = draft.saving;
  const [err, setErr] = useState<string | null>(null);
  const n = text.trim().length;
  const over = n > NOTE_MAX;
  return (
    <form
      className="space-y-1.5"
      onSubmit={async (e) => {
        e.preventDefault();
        setErr(null);
        try {
          await draft.save(() => onSave(text, mentions));
        } catch (x) {
          setErr(x instanceof Error ? x.message : String(x));
        }
      }}
    >
      <textarea className={cx(field, 'h-20')} value={text} readOnly={busy} onChange={(e) => draft.set({ text: e.target.value, mentions })} aria-label={label} placeholder="Write a note for the team. Clients never see notes." aria-invalid={over} />
      <MentionPicker value={mentions} onChange={(m) => draft.set({ text, mentions: m })} />
      <div className="flex flex-wrap items-center gap-2">
        <Btn busy={!!busy} kind="solid" type="submit" disabled={busy || !n || over}>
          {busy ? 'Saving…' : label}
        </Btn>
        <Btn kind="line" disabled={busy} onClick={() => draft.set(null)}>
          Cancel
        </Btn>
        <span className={cx('tnum text-[11.5px]', over ? 'text-red' : 'text-muted')}>
          {n.toLocaleString('en-GB')} of {NOTE_MAX.toLocaleString('en-GB')} characters
        </span>
      </div>
      {err && (
        <p role="alert" className="text-[12px] text-red">
          {err}
        </p>
      )}
    </form>
  );
}

function NoteItem({ n }: { n: Note }) {
  const k = useKernel();
  const draft = useDraft<NoteDraft>(k, n.target, `edit:${n.id}`);
  const [history, setHistory] = useState(false);
  const mine = n.by === k.me;
  const forMe = n.mentions.includes(k.me) && !n.openedBy.has(k.me);
  if (draft.value) return <Editor draft={draft} label="Save edit" onSave={(t, m) => k.editNote(n.id, t, m)} />;
  return (
    <li className={cx('rounded-[4px] border border-line px-2.5 py-2', forMe && 'bg-amberbg')}>
      <div className="flex flex-wrap items-baseline justify-between gap-2 text-[12px] text-muted">
        <span>
          <span className="font-medium text-ink">{k.nameOf(n.by)}</span> · <span title={abs(n.at)}>{rel(n.at, k.now)}</span>
          {n.editedAt && (
            <>
              {' '}
              ·{' '}
              <button className="hover:underline" onClick={() => setHistory((v) => !v)}>
                edited {rel(n.editedAt, k.now)}
              </button>
            </>
          )}
        </span>
        <span className="flex gap-2">
          {forMe && k.canWrite && (
            <button className="text-ai hover:underline" onClick={() => k.openNote(n.id)}>
              Mark as seen
            </button>
          )}
          {mine && k.can('NOTE_EDITED') && (
            <button className="text-ai hover:underline" onClick={() => draft.set({ text: n.text, mentions: n.mentions })}>
              Edit
            </button>
          )}
        </span>
      </div>
      <p className="mt-0.5 whitespace-pre-wrap break-words text-[12.5px] leading-[1.5]">{n.text}</p>
      {n.mentions.length > 0 && <div className="mt-0.5 text-[12px] text-ai">{n.mentions.map((m) => `@${k.nameOf(m)}`).join(' ')}</div>}
      {history && (
        <ol className="mt-1.5 space-y-1 border-t border-line pt-1.5 text-[12px] text-muted">
          {n.history.slice(0, -1).map((v, i) => (
            <li key={i}>
              <span className="text-faint">{abs(v.at)}:</span> <span className="whitespace-pre-wrap">{v.text}</span>
            </li>
          ))}
        </ol>
      )}
    </li>
  );
}

/** The notes on one shipment, exception or claim, with a box to add one. */
export function NotesPanel({ target, className }: { target: NoteTarget; className?: string }) {
  const k = useKernel();
  const list = useMemo(() => notesFor(k.notes, target), [k.notes, target.kind, target.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const draft = useDraft<NoteDraft>(k, target, 'note');
  const canAdd = k.can('NOTE_ADDED');
  const [queue, setQueue] = useState<NoteQueue>('all');
  const shown = filterNotes(list, queue, k.me);
  return (
    <div className={cx('space-y-1.5', className)} data-notes={`${target.kind}:${target.id}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-[12.5px] font-semibold">
          Team notes{list.length ? ` (${list.length})` : ''} <span className="font-normal text-muted">· internal, never shown to clients</span>
        </span>
        {canAdd && !draft.value && (
          <button className="text-[12px] text-ai hover:underline" onClick={() => draft.set({ text: '', mentions: [] })}>
            Add a note
          </button>
        )}
      </div>
      {list.length > 0 && (
        <div className="flex flex-wrap items-center gap-1">
          {(
            [
              ['attention', 'Needs attention', 'Queue: notes mentioning me, not seen yet'],
              ['mentions', 'Mentions someone', 'Queue: notes mentioning a colleague'],
              ['edited', 'Edited', 'Queue: notes with an earlier version'],
              ['all', 'All notes', 'Queue: every team note'],
            ] as const
          ).map(([v, label, aria]) => (
            <button key={v} aria-label={aria} aria-pressed={queue === v} onClick={() => setQueue(v)} className={cx('min-h-[36px] rounded-[4px] px-2.5 text-[12px] sm:min-h-[26px]', queue === v ? 'bg-ink text-bg' : 'hover:bg-hover')}>
              {label}
            </button>
          ))}
          <span className="ml-auto text-[12px] text-muted">
            {shown.length} of {list.length} shown
          </span>
        </div>
      )}
      {list.length > 0 && shown.length === 0 && <p className="text-[12.5px] text-muted">No notes in this queue.</p>}
      {shown.length > 0 && (
        <ul className="space-y-1.5">
          {shown.map((n) => (
            <NoteItem key={n.id} n={n} />
          ))}
        </ul>
      )}
      {draft.value && <Editor draft={draft} label="Save note" onSave={(t, m) => k.addNote(target, t, m)} />}
    </div>
  );
}

/** Text typed into a form that closed under the person, because the record cleared or was closed first (#1164): it is
 *  shown, not lost, and can become a team note on the same record. */
export function Unsaved({ target, what, text, onDone }: { target: NoteTarget; what: string; text: string; onDone: () => void }) {
  const k = useKernel();
  return (
    <div role="status" className="space-y-1.5 rounded-[4px] border border-line bg-amberbg p-2 text-[12.5px]">
      <p className="text-amber">{what}</p>
      <p className="whitespace-pre-wrap break-words">{text}</p>
      <div className="flex flex-wrap gap-1.5">
        {k.can('NOTE_ADDED') && (
          <Btn
            kind="line"
            onClick={() => {
              editDraft<NoteDraft>(k, target, 'note', (d) => ({ text: [d?.text.trim(), text].filter(Boolean).join('\n'), mentions: d?.mentions ?? [] }));
              onDone();
            }}
          >
            Move it to a team note
          </Btn>
        )}
        <Btn onClick={onDone}>Discard</Btn>
      </div>
    </div>
  );
}
