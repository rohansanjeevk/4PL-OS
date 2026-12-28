// A plain stand-in for the playable opening (#1621), which the design builder owns and replaces.
export default function Opening({ onSample, onOwn }: { onSample: () => void; onOwn: () => void }) {
  return (
    <header className="border-b border-line bg-panel px-5 py-10">
      <div className="mx-auto max-w-[1000px]">
        <h1 className="text-page font-semibold">Is your carrier billing what you agreed?</h1>
        <p className="mt-2 max-w-[60ch] text-body text-muted">Check freight invoices against your agreed rates, line by line, in this browser.</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" onClick={onSample} className="min-h-11 rounded-control bg-ink px-4 text-body font-medium text-bg">
            See it on a made-up company
          </button>
          <button type="button" onClick={onOwn} className="min-h-11 rounded-control border border-line bg-raise px-4 text-body font-medium hover:bg-hover">
            Check my own invoices
          </button>
        </div>
      </div>
    </header>
  );
}
