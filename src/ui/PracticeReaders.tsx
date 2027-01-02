import { useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { PRACTICE_READERS, runPracticeReader, type PracticeReaderRun } from '@/kernel/practicereaders';
import { Btn, Intro } from './bits';
import { PracticeOndcBatch } from './PracticeOndcBatch';
import { PracticeUlipDuplicate } from './PracticeUlipDuplicate';

/** Sim & data → Practice readers (#1287): the offline sample readers behind kernel/sources.ts,
 *  run on their built-in simulated samples. Sandbox only, lazy-loaded with this file, and
 *  nothing is written: candidates are shown for review, never posted to the log. */
export function PracticeReaders() {
  const k = useKernel();
  const [runs, setRuns] = useState<Record<string, PracticeReaderRun>>({});
  return (
    <section className="border-t border-line bg-bg p-5" data-testid="practice-readers">
      <h2 className="text-section font-semibold">Practice readers (simulated)</h2>
      <Intro className="mt-1 max-w-[90ch] text-muted" more="Each reader is offline: no connection, key or transport, and the sample is made up. Running one writes nothing to the log; the candidates it would make are shown here for review only, beside what it refuses and why. A real connection for any of these systems is separate work behind the same seam in kernel/sources.ts.">
        Offline readers for other systems’ files and messages, each with a built-in simulated sample. Load a sample to see the candidates it would make and the records it refuses.
      </Intro>
      {!k.canSimulate && (
        <p className="mt-2 max-w-[62ch] rounded-[4px] bg-okbg px-3 py-2 text-ok">
          Practice readers run in the sandbox only. Nothing here reads or writes live shipments. Switch to Sandbox at the top right to use them.
        </p>
      )}
      <PracticeOndcBatch />
      <PracticeUlipDuplicate />
      <div className="scroll-x mt-3">
        <table className="w-full min-w-[720px] text-[12.5px]">
          <thead>
            <tr className="text-left text-[11.5px] text-muted">
              <th className="py-1 pr-3 font-medium">Reader</th>
              <th className="py-1 pr-3 font-medium">What it reads</th>
              <th className="py-1 pr-3 font-medium">Sample</th>
              <th className="py-1 font-medium" />
            </tr>
          </thead>
          <tbody>
            {PRACTICE_READERS.map((reader) => {
              const run = runs[reader.id];
              return (
                <tr key={reader.id} className="border-t border-line2 align-top">
                  <td className="py-2 pr-3 font-medium">{reader.name}</td>
                  <td className="py-2 pr-3">{reader.reads}</td>
                  <td className="py-2 pr-3">
                    <span className="rounded-[3px] bg-amberbg px-1.5 py-0.5 text-[11px] font-medium text-amber">Simulated</span>
                  </td>
                  <td className="py-2">
                    <Btn
                      kind="line"
                      disabled={!k.canSimulate}
                      onClick={() => void runPracticeReader(reader.id, 'sandbox').then((run) => setRuns((prev) => ({ ...prev, [reader.id]: run })))}
                    >
                      Load {reader.name} sample
                    </Btn>
                    {run && (
                      <div className="mt-2 space-y-2" data-testid={`practice-reader-${reader.id}`}>
                        <div>
                          <div className="font-medium">Candidates it would make</div>
                          {run.candidates.length ? (
                            <ul className="list-disc pl-5">
                              {run.candidates.map((c) => <li key={c}>{c}</li>)}
                            </ul>
                          ) : (
                            <p className="text-muted">None.</p>
                          )}
                        </div>
                        <div>
                          <div className="font-medium">Refused from the sample</div>
                          {run.refused.length ? (
                            <ul className="list-disc pl-5">
                              {run.refused.map((r) => <li key={r}>{r}</li>)}
                            </ul>
                          ) : (
                            <p className="text-muted">Nothing refused.</p>
                          )}
                        </div>
                        <div>
                          <div className="font-medium">Refused with one reference broken on purpose</div>
                          {run.brokenRefused.length ? (
                            <ul className="list-disc pl-5">
                              {run.brokenRefused.map((r) => <li key={r}>{r}</li>)}
                            </ul>
                          ) : (
                            <p className="text-muted">Nothing refused.</p>
                          )}
                        </div>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
