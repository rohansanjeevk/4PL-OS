// Analytics → ML bench (#935): a person trains a prediction on the team's own history, one step at a time. Each step
// shows one decision with its default made. One file per question: MlRisk.tsx (late shipments), MlVolume.tsx (volume),
// MlInvoice.tsx (unusual invoices), MlRate.tsx (rates), MlCarrier.tsx (carrier outlook). Questions kept running are MlWatches.tsx.
import { useState } from 'react';
import type { ShipmentState } from '@/kernel/types';
import type { WatchRecipe } from '@/kernel/mlwatch';
import type { Question } from './mlbits';
import { MlCarrier } from './MlCarrier';
import { MlInvoice } from './MlInvoice';
import { MlRate } from './MlRate';
import { MlRisk } from './MlRisk';
import { MlVolume } from './MlVolume';
import { useWatches, Watches } from './MlWatches';

export function MlBench({ ships }: { ships: Map<string, ShipmentState> }) {
  const [at, set] = useState<{ question: Question; moved: boolean; start?: WatchRecipe; n: number }>({ question: 'risk', moved: false, n: 0 });
  const go = (question: Question, start?: WatchRecipe) => set((a) => ({ question, start, moved: true, n: a.n + 1 }));
  const w = useWatches(ships);
  const Asked = { risk: MlRisk, volume: MlVolume, invoice: MlInvoice, rate: MlRate, carrier: MlCarrier }[at.question];
  return <Asked key={at.n} ships={ships} question={at.question} moved={at.moved} start={at.start} ask={(q) => go(q)} watches={<Watches w={w} open={(r) => go(r.q, r)} />} />;
}
