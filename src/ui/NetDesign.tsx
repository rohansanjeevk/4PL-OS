// Twin → Network design (#181): the layout of gateways and DCs, and the route each flow takes, with the lowest
// yearly cost within service and carbon limits, beside today's. Reads kernel/netdesign.ts; writes nothing and
// changes nothing in the live network. Cost is internal.
import { useMemo, useState } from "react";
import { useKernel } from "@/kernel/kernel";
import { OTHER_DEFINITIONS } from "@/kernel/metrics";
import {
  buildProblem,
  FIXED_INR,
  search,
  type Layout,
} from "@/kernel/netdesign";
import { Def } from "./Explore";
import { cx, Empty } from "./bits";

const inr = (v: number) =>
  Math.abs(v) >= 1e7
    ? `₹${(v / 1e7).toFixed(2)} cr`
    : Math.abs(v) >= 1e5
      ? `₹${(v / 1e5).toFixed(1)} lakh`
      : `₹${Math.round(v).toLocaleString("en-IN")}`;
const pct = (v: number) => `${Math.round(v * 100)}%`;
const tonnes = (kg: number) =>
  `${(kg / 1000).toLocaleString("en-IN", { maximumFractionDigits: 0 })} t`;
const sel =
  "h-7 rounded-[4px] border border-line bg-raise px-1.5 text-[12.5px] text-ink";

export function NetDesign() {
  const k = useKernel();
  const [windowD, setWindowD] = useState(56);
  const [minOnTime, setMinOnTime] = useState(0.85);
  const [allow, setAllow] = useState<number | null>(0.05);
  const ships = useMemo(
    () =>
      k.archived.size
        ? [...k.archived.values(), ...k.shipments.values()]
        : [...k.shipments.values()],
    [k.archived, k.shipments],
  );
  const built = useMemo(
    () =>
      buildProblem(ships, Date.now(), {
        windowD,
        minOnTime,
        co2Allowance: allow,
      }),
    [ships, windowD, minOnTime, allow],
  );
  const res = useMemo(() => search(built.problem, 3), [built]);
  const [pick, setPick] = useState(0);
  const p = built.problem;
  const dc = OTHER_DEFINITIONS.designCost;
  const dt = OTHER_DEFINITIONS.designOnTime;
  const dco = OTHER_DEFINITIONS.designCo2;
  const cols: { name: string; l: Layout }[] = [
    { name: "Today", l: res.current },
    ...res.best
      .filter((l) => !(l.key === res.current.key && l.moved.length === 0))
      .map((l, i) => ({ name: `Option ${i + 1}`, l })),
  ];
  const chosen = cols[Math.min(pick, cols.length - 1)];
  const fac = (id: string) => p.facilities.find((f) => f.id === id)?.name ?? id;
  const closed = (l: Layout) =>
    res.current.open.filter((x) => !l.open.includes(x));
  const opened = (l: Layout) =>
    l.open.filter((x) => !res.current.open.includes(x));
  return (
    <div
      className="space-y-3 px-4 py-3 text-[12.5px]"
      aria-label="Network design"
      data-testid="netdesign"
    >
      {k.workspace === "sandbox" && (
        <div className="text-amber">
          Practice data: the flows and transit times behind these figures are
          simulated.
        </div>
      )}
      <p className="max-w-[120ch] text-muted">
        The layout of gateways and DCs, and the route each flow takes, with the
        lowest yearly cost within the service and carbon limits. Costs are
        estimates from the sample rate catalogue and sample fixed costs, for
        internal use only. Nothing here changes the live network: a person
        compares and decides.
      </p>
      <div className="flex flex-wrap items-center gap-3 text-muted">
        <label className="flex items-center gap-1.5">
          Flows from
          <select
            className={sel}
            aria-label="Window"
            value={windowD}
            onChange={(e) => setWindowD(Number(e.target.value))}
          >
            {[28, 56, 91, 182].map((d) => (
              <option key={d} value={d}>
                last {d} days
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1.5">
          Each flow on time at least
          <select
            className={sel}
            aria-label="Service limit"
            value={minOnTime}
            onChange={(e) => setMinOnTime(Number(e.target.value))}
          >
            {[0.8, 0.85, 0.9, 0.95].map((v) => (
              <option key={v} value={v}>
                {pct(v)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1.5">
          Carbon
          <select
            className={sel}
            aria-label="Carbon limit"
            value={allow == null ? "none" : String(allow)}
            onChange={(e) =>
              setAllow(
                e.target.value === "none" ? null : Number(e.target.value),
              )
            }
          >
            <option value="0">no more than today</option>
            <option value="0.05">up to 5% over today</option>
            <option value="0.1">up to 10% over today</option>
            <option value="none">no limit</option>
          </select>
        </label>
      </div>
      {!p.flows.length ? (
        <Empty title="No shipments in this window">
          Network design works from the flows shipped in the window. Widen the
          window, or let the simulator run.
        </Empty>
      ) : (
        <>
          <p
            className={cx(res.better ? "text-ok" : "text-muted")}
            data-testid="netdesign-verdict"
          >
            {res.better
              ? `A cheaper layout exists: ${inr(res.current.costInr - res.best[0].costInr)} a year less than today, within the limits.`
              : res.current.feasible
                ? "Today’s layout is the cheapest found within these limits."
                : res.best.length
                  ? "Today’s layout breaks the carbon limit; the options below keep to it."
                  : "No layout keeps to these limits."}{" "}
            {res.evaluated} layouts tried.
          </p>
          <div className="overflow-x-auto">
            <table
              className="border-collapse"
              aria-label="Layouts side by side"
            >
              <thead className="text-left text-[11.5px] text-muted">
                <tr className="border-b border-line">
                  <th className="py-1 pr-6 font-normal" />
                  {cols.map((c, i) => (
                    <th key={c.name} className="pr-6 text-right font-normal">
                      <button
                        className={cx(
                          "underline-offset-2",
                          i === pick
                            ? "font-medium text-ink underline"
                            : "hover:underline",
                        )}
                        aria-pressed={i === pick}
                        onClick={() => setPick(i)}
                      >
                        {c.name}
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <Row
                  label={
                    <span className="flex items-center gap-1">
                      Yearly cost (internal){" "}
                      <Def name={dc.name} text={dc.definition} />
                    </span>
                  }
                  cells={cols.map(
                    (c) =>
                      `${inr(c.l.costInr)} (${inr(c.l.costLo)} to ${inr(c.l.costHi)})`,
                  )}
                />
                <Row
                  label="Fixed, facilities (sample)"
                  cells={cols.map((c) => inr(c.l.fixedInr))}
                  muted
                />
                <Row
                  label="Freight"
                  cells={cols.map((c) => inr(c.l.transportInr))}
                  muted
                />
                <Row
                  label={
                    <span className="flex items-center gap-1">
                      On time, estimate{" "}
                      <Def name={dt.name} text={dt.definition} />
                    </span>
                  }
                  cells={cols.map((c) => pct(c.l.onTime))}
                />
                <Row
                  label={
                    <span className="flex items-center gap-1">
                      CO2e a year, estimate{" "}
                      <Def name={dco.name} text={dco.definition} />
                    </span>
                  }
                  cells={cols.map((c) => tonnes(c.l.co2Kg))}
                />
                <Row
                  label="Closed against today"
                  cells={cols.map(
                    (c) => closed(c.l).map(fac).join(", ") || "—",
                  )}
                  muted
                />
                <Row
                  label="Opened against today"
                  cells={cols.map(
                    (c) => opened(c.l).map(fac).join(", ") || "—",
                  )}
                  muted
                />
                <Row
                  label="Flows on a new route"
                  cells={cols.map((c) => String(c.l.moved.length))}
                  muted
                />
              </tbody>
            </table>
          </div>
          <section aria-label="Routes in the chosen layout">
            <h3 className="mb-1 font-medium">
              {chosen.name}: route of each flow
            </h3>
            <div className="overflow-x-auto">
              <table
                className="w-full max-w-[1200px] border-collapse"
                aria-label="Flows and routes"
              >
                <thead className="text-left text-[11.5px] text-muted">
                  <tr className="border-b border-line">
                    <th className="py-1 pr-4 font-normal">Flow</th>
                    <th className="pr-4 text-right font-normal">
                      Shipments a year
                    </th>
                    <th className="pr-4 font-normal">Route</th>
                    <th className="pr-4 text-right font-normal">
                      Cost a shipment
                    </th>
                    <th className="pr-4 text-right font-normal">
                      Transit, median (10th–90th)
                    </th>
                    <th className="pr-4 text-right font-normal">Target</th>
                  </tr>
                </thead>
                <tbody>
                  {p.flows.map((f) => {
                    const r = f.routes.find(
                      (x) => x.id === chosen.l.choice[f.id],
                    );
                    const moved = r && r.id !== f.current;
                    return (
                      <tr
                        key={f.id}
                        className="border-b border-line2 align-top"
                      >
                        <td className="py-1 pr-4">{f.label}</td>
                        <td className="tnum pr-4 text-right">
                          {Math.round(f.perYear)}{" "}
                          <span className="text-muted">
                            ({Math.round(f.perYearLo)}–{Math.round(f.perYearHi)}
                            )
                          </span>
                        </td>
                        <td className={cx("pr-4", moved && "font-medium")}>
                          {r ? r.label : "—"}
                          {moved && (
                            <span className="ml-1.5 rounded-[3px] bg-amberbg px-1 text-[11px]">
                              new route
                            </span>
                          )}
                          {r?.legs.some((l) => l.basis === "planned") && (
                            <span className="block text-[11.5px] text-muted">
                              A leg with no delivered history: transit planned
                              from distance
                            </span>
                          )}
                        </td>
                        <td className="tnum pr-4 text-right">
                          {r ? inr(r.costInr) : "—"}
                        </td>
                        <td className="tnum pr-4 text-right">
                          {r
                            ? `${r.p50.toFixed(1)} d (${r.p10.toFixed(1)}–${r.p90.toFixed(1)})`
                            : "—"}
                        </td>
                        <td className="tnum pr-4 text-right">
                          {f.targetDays.toFixed(1)} d
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
          <ul
            className="list-disc pl-4 text-[12px] text-muted"
            aria-label="Assumptions"
          >
            <li>
              Candidates are India’s sea ports, airports and DCs on file. Fixed
              cost of keeping one open a year (sample figures): port{" "}
              {inr(FIXED_INR.port)}, airport {inr(FIXED_INR.airport)}, DC{" "}
              {inr(FIXED_INR.dc)}.
            </li>
            <li>
              Shipments a year are the window’s count scaled to a year; the
              range is the 10th to 90th percentile of its weeks.
            </li>
            <li>
              Each leg is priced at the cheapest carrier in the sample rate
              catalogue for a typical shipment of the flow, at 250 kg a cbm
              where no volume is on file.
            </li>
            <li>
              Transit comes from delivered legs, the same evidence the twin
              learns from. A route adds its legs’ percentiles and half a day per
              handover, which widens the range on purpose.
            </li>
            <li>
              A flow’s target is today’s route’s 90th percentile transit, so
              today’s route is on time 90% of the time by definition.
            </li>
            {built.notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function Row({
  label,
  cells,
  muted,
}: {
  label: React.ReactNode;
  cells: string[];
  muted?: boolean;
}) {
  return (
    <tr className="border-b border-line2 align-top">
      <td className={cx("py-1 pr-6", muted && "text-muted")}>{label}</td>
      {cells.map((c, i) => (
        <td
          key={i}
          className={cx(
            "tnum max-w-[240px] pr-6 text-right",
            muted && "text-muted",
          )}
        >
          {c}
        </td>
      ))}
    </tr>
  );
}
