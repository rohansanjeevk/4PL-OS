// The few things an app's button may propose (#1388). An app only names one of these and a record it was given; the words
// the person confirms are written here, from the log as it stands when they press, never by the app. None of them
// contacts a client or spends money. The write is the OS's own command, so the kernel checks the role as always.
import type { ExceptionState, ShipmentState } from '../types';
import { needsAdmin, type AppDef, type Do, type Propose } from './contract';

/** the part of the kernel a proposal can use */
export interface Hands {
  me: string;
  can: (type: string) => boolean;
  watching: ReadonlySet<string>;
  shipments: ReadonlyMap<string, ShipmentState>;
  exceptions: readonly ExceptionState[];
  ack: (id: string, shipmentId: string) => Promise<void>;
  assign: (id: string, shipmentId: string, who: string) => Promise<void>;
  comment: (id: string, shipmentId: string, text: string) => Promise<void>;
  addNote: (target: { kind: 'shipment'; id: string }, text: string, mentions: string[]) => Promise<string>;
  setWatch: (shipmentId: string, on: boolean) => Promise<void>;
}
export const COMMANDS: Record<Do, { event: string; does: string; yes: string }> = {
  acknowledge: { event: 'EXC_ACK', does: 'Acknowledge an exception', yes: 'Acknowledge' },
  take: { event: 'EXC_ASSIGN', does: 'Take an exception yourself', yes: 'Take it' },
  comment: { event: 'EXC_COMMENT', does: 'Comment on an exception', yes: 'Add comment' },
  note: { event: 'NOTE_ADDED', does: 'Write a note on a shipment, for colleagues only', yes: 'Add note' },
  watch: { event: 'SHIPMENT_WATCH', does: 'Watch a shipment, on your own list', yes: 'Watch it' },
};

export interface Ask {
  title: string;
  /** what the record is */
  about: string;
  /** the words the app wants written, shown in full */
  text?: string;
  /** what happens, in the host's words */
  effect: string;
  yes: string;
  /** why it cannot be done now, if it cannot */
  no?: string;
  run: () => Promise<unknown>;
}

/** What a person is asked to confirm, worked out from the log now. */
export function askOf(p: Propose, k: Hands): Ask {
  const c = COMMANDS[p.do];
  const x = p.exception ? k.exceptions.find((e) => e.id === p.exception) : undefined;
  const s = k.shipments.get(x?.shipmentId ?? p.shipment ?? '');
  const base = { title: c.does, yes: c.yes, text: p.text, about: x ? `${x.title}, on ${s?.plan.ref ?? x.shipmentId}` : (s?.plan.ref ?? 'A shipment'), effect: '', run: async () => undefined as unknown };
  const no = (why: string): Ask => ({ ...base, no: why });
  if (p.exception ? !x : !s) return no('That record is not there any more.');
  if (!k.can(c.event)) return no('Your role cannot do this. Ask a colleague who can write.');
  switch (p.do) {
    case 'acknowledge':
      if (x!.state !== 'open') return no('It has been acknowledged or closed since this screen was drawn.');
      return { ...base, effect: 'It is marked as seen by you, and its deadline to resolve starts to count.', run: () => k.ack(x!.id, x!.shipmentId) };
    case 'take':
      if (x!.state === 'resolved' || x!.state === 'cleared') return no('It has been closed since this screen was drawn.');
      if (x!.assignee === k.me) return no('It is already yours.');
      return { ...base, effect: x!.assignee ? 'It moves from the colleague who has it to you.' : 'It moves to your list.', run: () => k.assign(x!.id, x!.shipmentId, k.me) };
    case 'comment':
      return { ...base, effect: 'The words below are added to the exception in your name. Colleagues can read them; clients cannot.', run: () => k.comment(x!.id, x!.shipmentId, p.text!) };
    case 'note':
      return { ...base, effect: 'The words below are added to the shipment in your name. Colleagues can read them; clients cannot.', run: () => k.addNote({ kind: 'shipment', id: s!.id }, p.text!, []) };
    case 'watch':
      if (k.watching.has(s!.id)) return no('You are watching it already.');
      return { ...base, effect: 'It is added to the shipments you watch, under My work.', run: () => k.setWatch(s!.id, true) };
  }
}
/** Whether this person may open the app at all: cost and margin are for admins. */
export const mayOpen = (d: Pick<AppDef, 'reads'>, role: string) => role === 'admin' || !needsAdmin(d);
