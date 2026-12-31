// Security and privacy (#487), under the team settings in Sim & data: the security pack a client's reviewer asks for
// (data map, sub-processors, retention, AI and residency, the certification plan), generated from the code
// (kernel/securitypack.ts) and downloadable as one document; and the admin's switch that turns AI off for one client
// or every client (kernel/aipolicy.ts), after which every call to Claude carrying that client's data uses the rules.
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { CLIENT } from '@/kernel/ref';
import { ALL_CLIENTS, aiOffFor, clientAiErrors, filterAiClients, projectAiSettings, type AiClientQueue, type ClientAiEvent } from '@/kernel/aipolicy';
import { docReaderErrors, projectReaderChoice, READER_LABEL, type DocReaderEvent, type ReaderId } from '@/kernel/readersetting';
import { CERT_PLAN, CONTROLS, FAMILIES, eventRows, packMarkdown, PROCESSORS, TABLES, type FamilyId } from '@/kernel/securitypack';
import { Btn, cx } from './bits';
import { abs } from './format';
import { saveFile } from './savefile';

const STATUS_TONE: Record<string, string> = {
  'in place': 'text-ok',
  partial: 'text-amber',
  planned: 'text-muted',
  gap: 'text-red',
};

export function SecurityPrivacy() {
  const k = useKernel();
  const settings = useMemo(() => projectAiSettings(k.events), [k.events]);
  const reader = useMemo(() => projectReaderChoice(k.events), [k.events]);
  const rows = useMemo(() => eventRows(), []);
  const canEdit = k.can('CLIENT_AI_SET') && k.canWrite;
  const [busy, setBusy] = useState(false);
  const [queue, setQueue] = useState<AiClientQueue>('all');
  const [msg, setMsg] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const clients = Object.values(CLIENT).sort((a, b) => a.name.localeCompare(b.name));
  const shown = filterAiClients(clients, settings, queue);
  const simulated = k.workspace !== 'live';
  const name = (id: string) => (id === ALL_CLIENTS ? 'every client' : (CLIENT[id]?.name ?? id));
  const families = useMemo(() => {
    const m = new Map<FamilyId, number>();
    for (const r of rows) m.set(r.family, (m.get(r.family) ?? 0) + 1);
    return [...m];
  }, [rows]);

  const write = async (clientId: string, ai: boolean) => {
    const e: ClientAiEvent = {
      type: 'CLIENT_AI_SET',
      clientId,
      ai,
      ...(note.trim() ? { note: note.trim() } : {}),
    };
    const errs = clientAiErrors(e);
    if (errs.length) return setMsg(errs.join(' '));
    setBusy(true);
    setMsg(null);
    try {
      await k.record(e, 'ai', `${clientId}:${ai ? 'on' : 'off'}:${Date.now()}`);
      setNote('');
      setMsg(`Saved. AI is ${ai ? 'on' : 'off'} for ${name(clientId)} from now; the change is in the log below.`);
    } catch (x) {
      setMsg(`That didn't work: ${(x as { message?: string })?.message ?? String(x)}`);
    } finally {
      setBusy(false);
    }
  };

  const writeReader = async (next: ReaderId) => {
    const e: DocReaderEvent = { type: 'DOC_READER_SET', reader: next };
    const errs = docReaderErrors(e);
    if (errs.length) return setMsg(errs.join(' '));
    setBusy(true);
    setMsg(null);
    try {
      await k.record(e, 'ai', `reader:${next}:${Date.now()}`);
      setMsg(`Saved. Documents are read ${next === 'claude' ? 'With Claude, after the page asks before a file first leaves the browser' : 'Private, in the browser only'} from now.`);
    } catch (x) {
      setMsg(`That didn't work: ${(x as { message?: string })?.message ?? String(x)}`);
    } finally {
      setBusy(false);
    }
  };

  const download = async () => {
    const off = settings.allOff ? ['every client'] : [...settings.off.keys()].map(name);
    const stamp = [
      `Exported ${abs(Date.now())} from the ${simulated ? 'sandbox (practice data; the settings below are the sandbox’s)' : 'live workspace'}.`,
      `AI switched off for: ${off.length ? off.join(', ') : 'no client'}.`,
    ];
    setMsg(await saveFile('4pl-os-security-pack.md', packMarkdown({ stamp }), 'text/markdown'));
  };

  const h3 = 'mt-4 text-[13px] font-semibold';
  return (
    <section className="border-t border-line bg-bg p-5" data-testid="security-privacy">
      <h2 className="text-[14px] font-semibold">Security and privacy</h2>
      <p className="mt-1 max-w-[80ch] text-muted">
        The pack a client’s security review asks for: what is stored where and who can read it, the sub-processors, retention, AI and data residency, and the plan to certification. It is generated
        from the code, so it lists every kind of record the OS keeps.
      </p>
      <p className="mt-2 max-w-[80ch] rounded-[4px] bg-raise px-3 py-2" data-testid="security-status">
        <b>Status:</b> prototype. No certification is held, and no audit or penetration test has taken place. The plan below names what each step needs.
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Btn kind="line" onClick={download}>
          Download the security pack
        </Btn>
        <span className="text-[12px] text-muted">One Markdown document. The data processing terms in it are a draft for a lawyer’s review.</span>
      </div>

      <h3 className={h3}>AI for each client</h3>
      <p className="mt-1 max-w-[80ch] text-[12.5px] text-muted">
        AI features call Claude, which processes data outside India. Switch AI off for a client whose data must stay in India: every AI call that carries that client’s name, GSTIN or shipment
        references is then held back and the rule-based answer is used. Image reading stops while any client has AI off, because an image cannot be checked for a name. A document that names no client
        is covered only by switching AI off for every client.
      </p>
      <p className="mt-1 max-w-[80ch] text-[12.5px] text-muted">
        Built: the guard in this app. Still to come: the same rule in the Claude proxy and the scheduled worker on the server (#487).
        {simulated ? ' This is the sandbox: a setting made here holds for the sandbox only.' : ''}
      </p>
      {!canEdit && <p className="mt-1 text-[12.5px] text-muted">Only an admin can change these settings.</p>}
      <div className="mt-2 flex flex-wrap items-center gap-1" role="group" aria-label="AI per client queue">
        {(
          [
            ['off', 'AI off', 'Queue: clients with AI switched off'],
            ['own', 'Own switch off', 'Queue: clients whose own switch is off'],
            ['on', 'AI on', 'Queue: clients with AI still on'],
            ['all', 'All clients', 'Queue: every client in the AI list'],
          ] as [AiClientQueue, string, string][]
        ).map(([val, label, aria]) => (
          <button key={val} aria-label={aria} aria-pressed={queue === val} onClick={() => setQueue(val)} className={cx('min-h-[36px] rounded-[4px] px-2.5 text-[12px] sm:min-h-[26px]', queue === val ? 'bg-ink text-bg' : 'hover:bg-hover')}>
            {label}
          </button>
        ))}
        <span className="ml-2 text-[12px] text-muted" data-testid="ai-queue-count">
          {shown.length} of {clients.length} shown
        </span>
      </div>
      <div className="mt-2 max-w-[80ch]" data-testid="ai-switches">
        <label className="flex items-center gap-2 border-b border-line2 py-1.5 font-semibold">
          <input
            type="checkbox"
            className="h-4 w-4 accent-[var(--ink)]"
            aria-label="AI for every client"
            checked={!settings.allOff}
            disabled={!canEdit || busy}
            onChange={(e) => write(ALL_CLIENTS, e.target.checked)}
          />
          Every client
          <span data-testid="ai-state-all" className={cx('ml-auto text-[11.5px] font-normal', settings.allOff ? 'text-red' : 'text-muted')}>
            {settings.allOff ? 'AI off' : 'AI on'}
          </span>
        </label>
        {shown.length === 0 && <p className="border-b border-line2 py-1.5 text-[12px] text-muted">No clients in this queue.</p>}
        {shown.map((c) => {
          const off = aiOffFor(settings, c.id);
          return (
            <label key={c.id} className="flex items-center gap-2 border-b border-line2 py-1.5">
              <input
                type="checkbox"
                className="h-4 w-4 accent-[var(--ink)]"
                aria-label={`AI for ${c.name}`}
                checked={!settings.off.has(c.id)}
                disabled={!canEdit || busy || settings.allOff}
                onChange={(e) => write(c.id, e.target.checked)}
              />
              {c.name}
              <span data-testid={`ai-state-${c.id}`} className={cx('ml-auto text-[11.5px]', off ? 'text-red' : 'text-muted')}>
                {off ? (settings.allOff && !settings.off.has(c.id) ? 'AI off (every client)' : 'AI off') : 'AI on'}
              </span>
            </label>
          );
        })}
        {canEdit && (
          <input
            value={note}
            onChange={(e) => setNote(e.target.value.slice(0, 300))}
            placeholder="Reason for the next change (optional), for example the client’s data residency clause"
            className="mt-2 h-7 w-full rounded-[4px] border border-line bg-raise px-2 text-[12.5px]"
            aria-label="Reason for the change"
          />
        )}
      </div>
      {msg && (
        <p className="mt-2 text-[12.5px]" data-testid="security-msg">
          {msg}
        </p>
      )}
      {settings.log.length > 0 && (
        <table className="mt-2 w-full max-w-[80ch] text-[12px]" data-testid="ai-history">
          <tbody>
            {settings.log.slice(0, 20).map((s, i) => (
              <tr key={i} className="border-t border-line2">
                <td className="tnum py-1 pr-2 text-muted">{abs(s.at)}</td>
                <td className="py-1 pr-2">
                  AI {s.ai ? 'on' : 'off'} for {name(s.clientId)}
                </td>
                <td className="py-1 pr-2 text-muted">{k.nameOf(s.by)}</td>
                <td className="py-1 text-muted">{s.note ?? ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {settings.refused.length > 0 && (
        <p className="mt-1 text-[12px] text-amber">
          {settings.refused.length} attempt
          {settings.refused.length === 1 ? '' : 's'} to switch AI back on by someone not an admin on record {settings.refused.length === 1 ? 'was' : 'were'} not honoured.
        </p>
      )}

      <h3 className={h3}>Document reader</h3>
      <p className="mt-1 max-w-[80ch] text-[12.5px] text-muted">
        Private reads documents with rules and OCR in the browser; nothing leaves it. With Claude runs Private first, then sends the page words and rows to Claude Haiku for corrections and missing
        rows, after the page asks before a file first leaves the browser. Private stays the fallback when Claude is unavailable or the day’s budget is spent, and a person confirms every row.
      </p>
      <div className="mt-2 flex flex-wrap gap-2" data-testid="doc-reader">
        {(Object.keys(READER_LABEL) as ReaderId[]).map((r) => (
          <Btn key={r} kind={reader === r ? 'solid' : 'line'} disabled={!k.can('DOC_READER_SET') || !k.canWrite || busy || reader === r} onClick={() => writeReader(r)}>
            {READER_LABEL[r]}
          </Btn>
        ))}
        <span className="text-[12px] text-muted">Now: {READER_LABEL[reader]}{k.can('DOC_READER_SET') ? '' : ' · only an admin can change this'}</span>
      </div>

      <h3 className={h3}>What is stored</h3>
      <p className="mt-1 max-w-[80ch] text-[12.5px] text-muted">
        {rows.length} kinds of record in {families.length} groups, {Object.keys(TABLES).length} database tables and two private file stores. {rows.filter((r) => r.portal).length} kinds of record reach
        the client portal, as a copy without costs, rates, margin, notes or people.
      </p>
      <table className="mt-1 w-full max-w-[90ch] text-[12px]" data-testid="security-families">
        <thead>
          <tr className="text-left text-[11.5px] text-muted">
            <th className="py-1 pr-2 font-medium">Group</th>
            <th className="py-1 pr-2 font-medium">Personal data</th>
            <th className="py-1 text-right font-medium">Kinds</th>
          </tr>
        </thead>
        <tbody>
          {families.map(([f, n]) => (
            <tr key={f} className="border-t border-line2">
              <td className="py-1 pr-2">{FAMILIES[f].label}</td>
              <td className="py-1 pr-2 text-muted">{FAMILIES[f].personal.join('; ') || 'None by design'}</td>
              <td className="tnum py-1 text-right">{n}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h3 className={h3}>Who processes it</h3>
      <ul className="mt-1 max-w-[80ch] list-disc pl-5 text-[12.5px]">
        {PROCESSORS.filter((p) => p.role === 'sub-processor').map((p) => (
          <li key={p.name}>
            <b>{p.name}</b>: {p.purpose.toLowerCase()}. {p.location}.
          </li>
        ))}
      </ul>

      <h3 className={h3}>Plan to certification</h3>
      <table className="mt-1 w-full max-w-[90ch] text-[12px]" data-testid="security-cert-plan">
        <tbody>
          {CERT_PLAN.map((c) => (
            <tr key={c.step} className="border-t border-line2">
              <td className="py-1 pr-2">{c.step}</td>
              <td className="py-1 pr-2 text-muted">{c.status}</td>
              <td className="py-1 text-muted">{c.needs}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-[12.5px] text-muted">
        Controls mapped to SOC 2 and ISO 27001:{' '}
        {(['in place', 'partial', 'planned', 'gap'] as const).map((s, i) => (
          <span key={s} className={STATUS_TONE[s]}>
            {i ? ', ' : ''}
            {CONTROLS.filter((c) => c.status === s).length} {s}
          </span>
        ))}
        . The full mapping is in the download.
      </p>
    </section>
  );
}
