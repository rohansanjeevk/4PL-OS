// The top of the welcome (#1624), in the first file: somebody new reads what this is at once, in the place it stays, while the
// doors below it are still on their way.
import type { ReactNode } from 'react';

export function WelcomeHead({ line = 'Pick one. Each opens on made-up data, so there is nothing to set up and nothing to break.', children }: { line?: string; children?: ReactNode }) {
  return (
    <div className="scroll-y h-full">
      <div className="mx-auto max-w-[1120px] px-4 pb-8 pt-8 sm:px-10 sm:pt-[9vh]">
        <h1 className="max-w-[26ch] text-figure font-semibold tracking-tight sm:text-display">Find what carriers overcharged, and what is running late.</h1>
        <p className="mt-2 max-w-[62ch] text-section text-muted">{line}</p>
        {children}
      </div>
    </div>
  );
}
/** The same page before its doors have come. */
export const WelcomeSoon = () => (
  <WelcomeHead>
    <p className="mt-6 text-body text-muted" role="status">
      Opening the four things you can do…
    </p>
  </WelcomeHead>
);
