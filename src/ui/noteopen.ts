// Opening a note from where it is listed (#379, #408): My work and the alerts inbox. Small on purpose, so the bell in
// the header can use it without pulling the notes panel or the claims screen into the first file.
import type { KernelApi } from '@/kernel/kernel';
import { KIND_LABEL } from '@/kernel/claims';
import type { Note, NoteTarget } from '@/kernel/notes';
import type { useUi } from './Shell';

type Ui = ReturnType<typeof useUi>;

// Which claim to show when the Claims tab opens from a mention. Claims keeps its selection in its own state.
let wanted: NoteTarget | null = null;
export const wantFocus = (t: NoteTarget) => {
  wanted = t;
};
export const peekFocus = (kind: NoteTarget['kind']) => (wanted?.kind === kind ? wanted.id : null);
export const takeFocus = (kind: NoteTarget['kind']) => {
  const id = peekFocus(kind);
  if (id) wanted = null;
  return id;
};

/** What a note is on, in words. */
export function noteOn(k: Pick<KernelApi, 'shipments' | 'archived' | 'exceptions' | 'claims'>, n: Note): string {
  const t = n.target;
  if (t.kind === 'shipment') return `shipment ${(k.shipments.get(t.id) ?? k.archived.get(t.id))?.plan.ref ?? t.id}`;
  if (t.kind === 'exception') {
    const x = k.exceptions.find((e) => e.id === t.id);
    return x ? `exception: ${x.title} (${k.shipments.get(x.shipmentId)?.plan.ref ?? x.shipmentId})` : 'an exception';
  }
  const c = k.claims.find((e) => e.id === t.id);
  return c ? `${KIND_LABEL[c.kind].toLowerCase()} claim on ${c.ref}` : 'a claim';
}

/** Record that I opened a note that mentions me, then go to it. */
export async function openNoteTarget(k: KernelApi, ui: Ui, n: Note): Promise<void> {
  if (k.canWrite && n.mentions.includes(k.me) && !n.openedBy.has(k.me)) await k.openNote(n.id);
  const t = n.target;
  if (t.kind === 'shipment') ui.select(t.id);
  else if (t.kind === 'exception') {
    // the Exceptions page lists open ones; a closed one is shown with its shipment, which lists them all
    const x = k.exceptions.find((e) => e.id === t.id);
    if (x && (x.state === 'open' || x.state === 'acknowledged')) {
      ui.setExcSel(t.id);
      ui.go('exceptions');
    } else if (x) ui.select(x.shipmentId);
  } else {
    wantFocus(t);
    ui.go('audit');
  }
}
