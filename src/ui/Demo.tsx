import { useEffect, useRef, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import type { Route } from './Shell';
import { Btn } from './bits';
import { demoClear, demoSend } from './demoBus';

const PORT = 'INNSA';
interface Step {
  title: string;
  body: string;
  route: Route;
  enter?: () => void;
  action?: { label: string; run: () => Promise<void> | void; done: boolean; disabled?: boolean };
  status?: string | null;
}

/** A captioned walk through the whole arc. It drives the same apps anyone can use by hand. */
export function Demo({ go, onExit }: { go: (r: Route) => void; onExit: () => void }) {
  const k = useKernel();
  const [i, setI] = useState(0);
  const [busy, setBusy] = useState(false);
  const delivered = k.list.filter((s) => s.actualDelivery).length + k.archived.size;
  const strike = k.overlays.find((o) => o.loc === PORT && o.end > Date.now() && o.kind === 'Port strike');
  const incident = k.radar?.incidents.find((x) => x.locs.includes(PORT) && x.kind !== 'carrier');
  const plan = incident ? k.plans.find((p) => p.incidentId === incident.id && k.now - p.createdAt < 864e5) : undefined;
  const loaded = k.list.length >= 60 && delivered >= 20;

  const steps: Step[] = [
    {
      title: 'Load a network',
      body: 'A 4PL’s book for four clients: about 100 shipments in flight by ocean, air and road between India, Europe, China, the Gulf and the US, plus 60 days of delivered history. All of it is simulated.',
      route: 'tower',
      status: `${k.list.length} shipments tracked, ${delivered} delivered`,
      action: {
        label: 'Load the demo data',
        done: loaded,
        run: async () => {
          if (k.list.filter((s) => !s.actualDelivery).length < 60) await k.simGenerate(100);
          if (delivered < 20) await k.simGenerate(150, undefined, 60);
        },
      },
    },
    {
      title: 'The network, live',
      body: 'Every tracked shipment on its real sea lane, air arc or road leg, coloured by status. The small lights are the wider network: thousands of other journeys through the same ports. Columns show how much delay each place is adding right now. Drag to turn it; click a shipment to open it.',
      route: 'globe',
    },
    {
      title: 'Now break something',
      body: 'Start a five-day port strike at Nhava Sheva in the simulated world. Nothing announces it to the OS. In this demo carriers’ revised schedules arrive in about a minute; normally they take up to fifteen.',
      route: 'globe',
      status: strike ? 'The strike is on. The OS has not been told.' : null,
      action: { label: 'Trigger the strike', done: !!strike, disabled: !k.canWrite, run: () => k.triggerWorldEvent('Port strike', PORT, 5, 110, true) },
    },
    {
      title: 'While the news travels, ask the twin',
      body: 'The digital twin runs 400 futures of every shipment in flight, with and without a strike like this one, and says which deliveries, clients and costs would be hit. It has learned how delays behave from the event log alone.',
      route: 'twin',
      enter: () => demoSend('twin-run', { kind: 'Port strike', loc: PORT, startD: 0, days: 5, sev: 1 }),
    },
    {
      title: 'The radar finds it',
      body: 'The radar compares what every port, customs point and carrier is doing with its own recent normal. It picks this one out of carriers’ revised schedules without knowing the cause, and lists which of our shipments are heading into it and whether their carrier has said anything yet.',
      route: 'radar',
      status: incident ? `Found: ${incident.title}. ${incident.affected.length} of ours in its path, ${incident.unadvised} with no word from the carrier.` : strike ? 'Listening… schedules are still being revised. It usually takes a minute or two.' : 'Trigger the strike first (step 3).',
    },
    {
      title: 'See it on the globe',
      body: 'The incident pulses over the port and the column of delay rises. Shipments heading into it turn amber, and the panel on the right lists them with what each carrier has said so far.',
      route: 'globe',
      enter: () => demoSend('globe-focus', { loc: PORT }),
    },
    {
      title: 'Convene the ops room',
      body: 'Five agents work the incident. The twin prices every move still open; the carrier and customs desks choose among them; finance checks the money; client comms drafts the notices. Read the transcript, then approve the plan yourself. Nothing is ordered until you do.',
      route: 'ops',
      status: plan ? (plan.decided?.rejected ? `Plan ${plan.ref} was rejected: nothing ordered.` : plan.decided ? `Plan ${plan.ref} approved: ${plan.decided.approved.length} moves ordered.` : `Plan ${plan.ref} is waiting for your approval on the right.`) : incident ? null : 'The radar has not raised the incident yet.',
      action: { label: 'Convene the room', done: !!plan, disabled: !incident, run: () => demoSend('ops-convene', { loc: PORT }) },
    },
    {
      title: 'What it costs the planet',
      body: 'Every shipment and leg carries its CO2e, worked out from tonne-km over the actual sailing route. Here it is by mode, client, lane and carrier; the same figures sit beside cost when choosing a carrier and in each client’s report pack.',
      route: 'analytics',
      enter: () => demoSend('analytics-tab', 'co2'),
    },
    {
      title: 'It rewrites its own code',
      body: 'The Evolution engine has Claude write competing versions of the OS’s own ETA predictor and warning rules, tests them in a sandbox on held-out history, ships only what is better with 95% confidence, and rolls back anything that slips.',
      route: 'evolution',
    },
    {
      title: 'That is the arc',
      body: 'A disruption was sensed without being announced, sized before it bit, and answered with a costed plan a person approved. End the strike to return the simulated world to normal.',
      route: 'tower',
      status: strike ? null : 'The simulated world is back to normal.',
      action: { label: 'End the simulated strike', done: !strike, disabled: !k.canWrite, run: async () => void (strike && (await k.endWorldEvent(strike.id))) },
    },
  ];
  const s = steps[i];
  const entered = useRef(-1);
  useEffect(() => {
    if (entered.current === i) return;
    entered.current = i;
    demoClear();
    go(s.route);
    s.enter?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [i]);

  useEffect(() => demoClear, []);

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line bg-aibg px-3 py-2" role="region" aria-label="Guided demo">
      <div className="min-w-0 flex-1 basis-[420px]">
        <div className="flex items-baseline gap-2">
          <span className="tnum shrink-0 text-[11.5px] font-medium text-ai">
            Guided demo · {i + 1} of {steps.length}
          </span>
          <span className="text-[14px] font-semibold">{s.title}</span>
        </div>
        <div className="max-w-[110ch] text-[12.5px] leading-[1.45]">{s.body}</div>
        {s.status && <div className="mt-0.5 text-[12.5px] font-medium text-ai">{s.status}</div>}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {s.action && !s.action.done && (
          <Btn
            kind="solid"
            disabled={busy || s.action.disabled}
            onClick={async () => {
              setBusy(true);
              try {
                await s.action!.run();
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? 'Working…' : s.action.label}
          </Btn>
        )}
        <Btn kind="line" disabled={i === 0} onClick={() => setI(i - 1)}>
          Back
        </Btn>
        {i < steps.length - 1 ? (
          <Btn kind={s.action && !s.action.done ? 'line' : 'solid'} onClick={() => setI(i + 1)}>
            Next
          </Btn>
        ) : (
          <Btn kind="solid" onClick={onExit}>
            Finish
          </Btn>
        )}
        <button className="px-1 text-[12px] text-muted hover:text-ink" onClick={onExit} aria-label="Exit the guided demo">
          Exit
        </button>
      </div>
    </div>
  );
}
