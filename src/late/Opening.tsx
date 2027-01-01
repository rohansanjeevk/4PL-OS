// The opening of the public delivery check (#2160): a made-up list as it is read. Each shipment has a line of days; the promised day is
// an open mark, the day it came a solid one, and red ink runs between them where it came later.
import { COMPANY, FIRST, LAST, late, LIST, type Delivery } from './practice';

const days = (n: number) => `${n} day${n === 1 ? '' : 's'}`;
const said = (x: Delivery) => (x.delivered == null ? 'No delivery date' : late(x) ? `${days(late(x))} late` : x.delivered < x.promised ? `${days(x.promised - x.delivered)} early` : 'On the day');

export default function Opening({ onSample, onOwn }: { onSample: () => void; onOwn: () => void }) {
  const came = LIST.filter((x) => x.delivered != null).length;
  const open = LIST.length - came;
  return (
    <section className="ck lt" aria-label="What this does, on a made-up list">
      <div className="ck-side">
        <p className="ck-name">Deliveries against the promised day</p>
        <h1>Which shipments came late?</h1>
        <p className="ck-lead">Choose a list with the day each shipment was promised and the day it came. See which came after the promised day, and whether one carrier does it more than the others. No sign-in, and the file stays with you.</p>
      </div>
      <div className="ck-sheet">
        <div className="ck-head">
          <div>
            <b>{COMPANY}</b>
            <span>Deliveries, November 2026</span>
          </div>
        </div>
        <p className="ck-made">Made up. No real companies.</p>
        <p className="lt-key" aria-hidden="true"><i className="lt-p" /> promised <i className="lt-d" /> delivered</p>
        <ol className="ck-lines" role="list">
          {LIST.map((x) => (
            <li key={x.ref} className="lt-row" data-late={late(x) ? '' : undefined}>
              <span className="lt-what">
                {x.ref}
                <small>{x.from} to {x.to}</small>
              </span>
              <Days x={x} />
              <span className="lt-said">{said(x)}</span>
            </li>
          ))}
        </ol>
        <p className="lt-sum">
          <b>{LIST.filter(late).length} of {came} came after the promised day.</b> {open} has no delivery date, so it is asked about and not counted as late.
        </p>
      </div>
      <div className="ck-acts">
        <button type="button" className="ck-btn main" onClick={onSample}>See a full made-up report</button>
        <button type="button" className="ck-btn" onClick={onOwn}>Check your own list</button>
      </div>
    </section>
  );
}

function Days({ x }: { x: Delivery }) {
  const at = (d: number) => ((d - FIRST) / (LAST - FIRST)) * 100;
  const label = `Promised ${x.promised} November, ${x.delivered == null ? 'no delivery date' : `delivered ${x.delivered} November`}`;
  return (
    <span className="lt-days" role="img" aria-label={label}>
      {late(x) > 0 && <i className="lt-ink" style={{ left: `${at(x.promised)}%`, width: `${at(x.delivered!) - at(x.promised)}%` }} />}
      <i className="lt-p" style={{ left: `${at(x.promised)}%` }} />
      {x.delivered != null && <i className="lt-d" style={{ left: `${at(x.delivered)}%` }} />}
      <em style={{ left: `${at(x.promised)}%` }}>{x.promised}</em>
      {x.delivered != null && x.delivered !== x.promised && <em style={{ left: `${at(x.delivered)}%` }}>{x.delivered}</em>}
    </span>
  );
}
