// Analytics → ML bench (#935): a person trains a prediction on the team's own history, one step at a time. Each step
// shows one decision with its default made. One file per question: MlRisk.tsx (late shipments), MlVolume.tsx (volume).
import { useState } from 'react';
import type { ShipmentState } from '@/kernel/types';
import type { Question } from './mlbits';
import { MlRisk } from './MlRisk';
import { MlVolume } from './MlVolume';

export function MlBench({ ships }: { ships: Map<string, ShipmentState> }) {
  const [{ question, moved }, set] = useState<{ question: Question; moved: boolean }>({ question: 'risk', moved: false });
  const asked = { question, moved, ask: (q: Question) => set({ question: q, moved: true }) };
  return question === 'risk' ? <MlRisk ships={ships} {...asked} /> : <MlVolume ships={ships} {...asked} />;
}
