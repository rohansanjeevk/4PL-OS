// While the artifact waits for the team's store (#1623): after a moment, somebody new can start in a copy of their own instead.
// Only the person decides that here: a slow line must never put a team member in an empty copy, which would look like lost work.
import { useEffect, useState } from 'react';
import { useKernelData } from '@/kernel/kernel';
import { knowsTeam, openOwnCopy } from '@/kernel/store';
import { Btn } from './bits';

export function ConnectWait() {
  const { status } = useKernelData();
  const waiting = status === 'connecting' && !!window.claude?.use;
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!waiting) return;
    const t = setTimeout(() => setSlow(true), 2500);
    return () => clearTimeout(t);
  }, [waiting]);
  if (!waiting || !slow) return null;
  const team = knowsTeam();
  return (
    <div className="fixed inset-x-0 bottom-0 z-50 flex justify-center p-4" role="status">
      <div className="w-[min(520px,100%)] rounded-card border border-line bg-raise p-4 text-body shadow-float">
        <p className="font-medium">{team ? 'Your team’s store has not answered yet' : 'New here? You can start now'}</p>
        <p className="mt-1 text-muted">
          {team
            ? 'Your work is not lost: this page is still trying to reach it. You can go on waiting, or look around in a separate practice copy kept in this browser.'
            : 'Open a practice copy of your own, kept in this browser only. If you work here with a team, keep waiting: its store is still being reached.'}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Btn kind={team ? 'line' : 'solid'} onClick={openOwnCopy}>
            Open a practice copy
          </Btn>
          {team && (
            <Btn kind="line" onClick={() => location.reload()}>
              Try again
            </Btn>
          )}
        </div>
      </div>
    </div>
  );
}
