// Orders → Parcels (#698): parcel services from a rate sheet (an admin publishes them), rate shopping for an order or a
// small shipment, 4 × 6 inch labels and the day's manifest per carrier, and the parcel invoice audit whose findings go
// to Freight audit → Recoveries → Findings. Loads when the tab is opened. Booking with a carrier's own system is not
// here (connector framework, #550): tracking numbers are typed or imported from what the carrier gives, never made up.
import { Intro, PageHead, rowOpen } from './bits';
import { Fragment, useMemo, useRef, useState } from "react";
import { useKernel } from "@/kernel/kernel";
import { CLIENT } from "@/kernel/ref";
import { hash } from "@/kernel/ids";
import {
  guessMapping,
  toRecords,
  type Field,
  type SheetMapping,
} from "@/kernel/sheets";
import { parcelOnTime, rateText } from "@/kernel/metrics";
import {
  AUDIT_FLAG_LABEL,
  PARCEL_INVOICE_FIELDS,
  PARCEL_RATE_FIELDS,
  SAMPLE_PARCEL_NOTE,
  auditInvoice,
  deliveredOf,
  filterParcelAuditLines,
  istDay,
  manifests,
  parcelLabels,
  pinError,
  piecesForOrder,
  planBooking,
  practiceHistory,
  projectParcels,
  rateShop,
  readParcelInvoices,
  readParcelSheet,
  sampleInvoiceRows,
  sampleParcelRows,
  serviceName,
  trackingError,
  type Manifest,
  type ParcelAuditQueue,
  type ParcelBook,
  type ParcelInvoice,
  type ParcelLabel,
  type ParcelPiece,
  type ParcelRequest,
  type ParcelState,
} from "@/kernel/parcel";
import { Btn, cx, Empty } from "./bits";
import { abs } from "./format";
import { Qr, printEl } from "./Pieces";
import { useProductMaster } from "./usePacks";
import { readFileRows, rowsToFile } from "./xlsx";

const inr = (v: number) =>
  `₹${(Math.round(v * 100) / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const field =
  "h-7 rounded-[4px] border border-line bg-raise px-2 text-[16px] sm:text-[12.5px]";
type Sub = "shop" | "labels" | "invoices" | "services";

function useBook() {
  const k = useKernel();
  const book = useMemo(
    () => projectParcels(k.events as never, { live: k.workspace === "live" }),
    [k.events, k.workspace],
  );
  return { k, book };
}

export function ParcelsView() {
  const { k, book } = useBook();
  const [sub, setSub] = useState<Sub>(book.services.size ? "shop" : "services");
  const [note, setNote] = useState("");
  const tabs: [Sub, string][] = [
    ["shop", "Rate shop"],
    [
      "labels",
      `Labels and manifests${book.parcels.size ? ` (${[...book.parcels.values()].filter((p) => !p.practice).length})` : ""}`,
    ],
    [
      "invoices",
      `Invoice audit${book.invoices.length ? ` (${book.invoices.length})` : ""}`,
    ],
    ["services", `Parcel services (${book.services.size})`],
  ];
  return (
    <div
      className="h-full overflow-y-auto text-body"
      data-testid="parcels"
    >
      <PageHead
        title="Parcels"
        sub={
          <>
            <Intro className="" more={<>Small shipments by courier: compare every published parcel service on price, promised days and its on-time record, print 4 × 6 inch labels and the day’s manifest per carrier, and check parcel invoices against the published sheet. Prices exclude GST.</>}>
              Small shipments by courier: compare services, print labels and check parcel invoices. Booking in a carrier’s own system is not done from here; tracking numbers are entered as the carrier gives them.
            </Intro>
            {k.canSimulate && <div className="text-small text-amber">This is the sandbox: sample sheets, practice parcels and sample invoices are made up.</div>}
          </>
        }
      />
      <div className="px-5 pb-6 pt-3">
      <div className="flex flex-wrap gap-1">
        {tabs.map(([t, l]) => (
          <button
            key={t}
            aria-pressed={sub === t}
            onClick={() => {
              setSub(t);
              setNote("");
            }}
            className={cx(
              "h-[26px] rounded-[4px] px-2.5 text-[12px]",
              sub === t ? "bg-ink text-bg" : "hover:bg-hover",
            )}
          >
            {l}
          </button>
        ))}
      </div>
      <div className="mt-3">
        {note && (
          <div className="mb-2" role="status">
            {note}
          </div>
        )}
        {sub === "shop" && (
          <Shop
            onBooked={(m) => {
              setNote(m);
              setSub("labels");
            }}
          />
        )}
        {sub === "labels" && <Labels />}
        {sub === "invoices" && <Invoices />}
        {sub === "services" && <Services />}
      </div>
      </div>
    </div>
  );
}

// ---------- spreadsheet import, shared by the rate sheet and the invoice ----------
function useSheet(fields: Field[]) {
  const [file, setFile] = useState<{
    name: string;
    rows: string[][];
    sample: boolean;
  } | null>(null);
  const [map, setMap] = useState<SheetMapping>({});
  const [err, setErr] = useState("");
  const load = async (f: File, sample = false) => {
    setErr("");
    try {
      const rows = await readFileRows(f, true);
      setFile({ name: f.name, rows, sample });
      setMap(guessMapping(toRecords(rows).headers, fields));
    } catch {
      setErr("That file couldn’t be read. Use Excel (.xlsx) or CSV.");
    }
  };
  const headers = file ? toRecords(file.rows).headers.filter(Boolean) : [];
  return { file, setFile, map, setMap, err, setErr, load, headers };
}
function Mapping({
  fields,
  headers,
  map,
  setMap,
}: {
  fields: Field[];
  headers: string[];
  map: SheetMapping;
  setMap: (m: SheetMapping) => void;
}) {
  return (
    <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 sm:grid-cols-4">
      {fields.map((f) => (
        <label
          key={f.key}
          className="flex flex-col text-[11.5px] text-muted"
          title={f.hint}
        >
          {f.label}
          {f.required ? " *" : ""}
          <select
            className={field}
            value={map[f.key] ?? ""}
            onChange={(e) => setMap({ ...map, [f.key]: e.target.value })}
          >
            <option value="">Not in the file</option>
            {headers.map((h) => (
              <option key={h} value={h}>
                {h}
              </option>
            ))}
          </select>
        </label>
      ))}
    </div>
  );
}
function RowErrors({ errors }: { errors: { row: number; msg: string }[] }) {
  if (!errors.length) return null;
  return (
    <ul
      className="mt-2 max-h-[160px] overflow-y-auto rounded-[4px] border border-line p-2 text-[12px] text-red-700"
      data-testid="parcel-sheet-errors"
    >
      {errors.slice(0, 50).map((e, i) => (
        <li key={i}>
          Row {e.row}: {e.msg}
        </li>
      ))}
      {errors.length > 50 && <li>…and {errors.length - 50} more</li>}
    </ul>
  );
}

// ---------- services ----------
function Services() {
  const { k, book } = useBook();
  const s = useSheet(PARCEL_RATE_FIELDS);
  const [msg, setMsg] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const read = useMemo(
    () =>
      s.file
        ? readParcelSheet(s.file.rows, s.map, book.services, {
            source: `Spreadsheet: ${s.file.name}`,
            sample: s.file.sample && k.canSimulate,
          })
        : null,
    [s.file, s.map, book.services, k.canSimulate],
  );
  const publish = async () => {
    if (!read || !s.file) return;
    for (const sv of read.services)
      await k.record(
        { type: "PARCEL_SERVICE_PUBLISHED", service: sv },
        "parcel",
        `${sv.id}:v${sv.version}`,
      );
    setMsg(
      `${read.services.length} parcel service${read.services.length === 1 ? "" : "s"} published from ${s.file.name}.`,
    );
    s.setFile(null);
  };
  const practice = async () => {
    try {
      const ps = practiceHistory(book, {
        canSimulate: k.canSimulate,
        now: Date.now(),
      });
      if (!ps.length)
        return setMsg(
          "Publish the sample sheet first: practice parcels go on sample services only.",
        );
      await k.record(
        { type: "PARCEL_PRACTICE_SET", parcels: ps, sample: true },
        "parcel",
        `practice:${hash(ps.map((p) => p.id).join(","))}`,
      );
      setMsg(
        `${ps.length} practice parcels with deliveries written, for the on-time records. Made up, sandbox only.`,
      );
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  const list = [...book.services.values()].sort((a, b) =>
    serviceName(a).localeCompare(serviceName(b)),
  );
  return (
    <div className="space-y-3">
      {list.length ? (
        <table
          className="w-full max-w-[980px] text-left"
          data-testid="parcel-services"
        >
          <thead className="text-[11.5px] text-muted">
            <tr>
              <th className="py-1">Service</th>
              <th>Version</th>
              <th>Zones</th>
              <th>Volumetric divisor</th>
              <th>Fuel</th>
              <th>COD</th>
              <th>On time</th>
              <th>Source</th>
            </tr>
          </thead>
          <tbody>
            {list.map((sv) => (
              <Fragment key={sv.id}>
                <tr
                  className="cursor-pointer border-t border-line hover:bg-hover"
                  {...rowOpen(() => setOpen(open === sv.id ? null : sv.id))}
                >
                  <td className="py-1 font-medium">
                    {serviceName(sv)}
                    {sv.sample && (
                      <span className="ml-1 rounded-[3px] bg-hover px-1 text-[10.5px] text-muted">
                        Sample
                      </span>
                    )}
                  </td>
                  <td className="tnum">{sv.version}</td>
                  <td className="tnum">{sv.rates.length}</td>
                  <td className="tnum">
                    {sv.divisor.toLocaleString("en-IN")} cm³/kg
                  </td>
                  <td className="tnum">{sv.fuelPct}%</td>
                  <td className="tnum">
                    {sv.codPct}%, min {inr(sv.codMin)}
                  </td>
                  <td className="text-[11.5px]">
                    {(() => {
                      const r = parcelOnTime(deliveredOf(book, sv.id));
                      return rateText(r.k, r.n);
                    })()}
                  </td>
                  <td className="text-[11.5px] text-muted">{sv.source}</td>
                </tr>
                {open === sv.id && (
                  <tr>
                    <td colSpan={8} className="bg-hover/40 p-2 text-[12px]">
                      {sv.rates.map((r) => (
                        <div key={r.zone}>
                          Zone {r.zone} (
                          {sv.zones
                            .filter((z) => z.zone === r.zone)
                            .map(
                              (z) =>
                                `${z.to === "*" ? "any" : z.to}${z.from ? ` from ${z.from}` : ""}`,
                            )
                            .join(", ")}
                          ):{" "}
                          {r.slabs
                            .map((x) => `up to ${x.upToKg} kg ${inr(x.price)}`)
                            .join(", ")}
                          {r.extra
                            ? `, then ${inr(r.extra.price)} per ${r.extra.stepKg} kg`
                            : ""}
                          ; {r.days} day{r.days === 1 ? "" : "s"}
                        </div>
                      ))}
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      ) : (
        <Empty title="No parcel services yet">
          Import a carrier’s rate sheet below; an admin publishes it, like a
          rate card.
        </Empty>
      )}
      <div className="max-w-[980px] rounded-[4px] border border-line p-3">
        <div className="font-semibold">Import a rate sheet</div>
        <p className="text-muted">
          One row per carrier, service, zone and weight slab, with the pincode
          prefixes and promised days of each zone and the service’s divisor,
          rounding, fuel and COD charges. Each publish is the next version;
          parcels keep the version they were booked on.
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <input
            type="file"
            accept=".xlsx,.xls,.csv,.ods"
            aria-label="Rate sheet file"
            onChange={(e) => e.target.files?.[0] && s.load(e.target.files[0])}
            className="text-[12px]"
          />
          {k.canSimulate && (
            <Btn
              kind="line"
              onClick={async () =>
                s.load(
                  await rowsToFile(
                    sampleParcelRows(),
                    "sample-parcel-rate-sheet.xlsx",
                  ),
                  true,
                )
              }
            >
              Try the sample sheet
            </Btn>
          )}
          {k.canSimulate && (
            <Btn
              kind="line"
              onClick={practice}
              disabled={
                !k.canWrite ||
                ![...book.services.values()].some((x) => x.sample)
              }
            >
              Add practice history
            </Btn>
          )}
        </div>
        {s.err && <div className="mt-1 text-red-700">{s.err}</div>}
        {s.file && (
          <>
            {s.file.sample && (
              <div className="mt-1 text-muted">{SAMPLE_PARCEL_NOTE}</div>
            )}
            <Mapping
              fields={PARCEL_RATE_FIELDS}
              headers={s.headers}
              map={s.map}
              setMap={s.setMap}
            />
            {read && (
              <>
                <div className="mt-2">
                  {read.rows} rows read: {read.services.length} service
                  {read.services.length === 1 ? "" : "s"} ready (
                  {read.services
                    .map((x) => `${serviceName(x)} version ${x.version}`)
                    .join(", ") || "none"}
                  ).
                </div>
                <RowErrors errors={read.errors} />
                <div className="mt-2 flex items-center gap-2">
                  <Btn
                    kind="solid"
                    disabled={
                      !read.services.length ||
                      !k.can("PARCEL_SERVICE_PUBLISHED")
                    }
                    onClick={publish}
                  >
                    Publish {read.services.length} service
                    {read.services.length === 1 ? "" : "s"}
                  </Btn>
                  {!k.can("PARCEL_SERVICE_PUBLISHED") && (
                    <span className="text-muted">
                      Only an admin publishes a rate sheet.
                    </span>
                  )}
                </div>
              </>
            )}
          </>
        )}
        {msg && (
          <div className="mt-2" role="status">
            {msg}
          </div>
        )}
      </div>
    </div>
  );
}

// ---------- rate shopping ----------
type PieceRow = { n: string; kg: string; l: string; w: string; h: string };
const num = (s: string) => Number(s.replace(/,/g, ""));
function Shop({ onBooked }: { onBooked: (msg: string) => void }) {
  const { k, book } = useBook();
  const master = useProductMaster();
  const orders = useMemo(
    () =>
      [...k.orders.values()]
        .filter((o) => o.status === "Open")
        .sort((a, b) => a.ref.localeCompare(b.ref)),
    [k.orders],
  );
  const [orderId, setOrderId] = useState("");
  const [fromPin, setFrom] = useState("400001");
  const [toPin, setTo] = useState("560034");
  const [cod, setCod] = useState("");
  const [rows, setRows] = useState<PieceRow[]>([
    { n: "1", kg: "1.2", l: "30", w: "25", h: "20" },
  ]);
  const [pick, setPick] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState("");
  const order = orders.find((o) => o.id === orderId);
  const pieces: ParcelPiece[] = useMemo(() => {
    if (order) return piecesForOrder(order.lines, master);
    const out: ParcelPiece[] = [];
    for (const r of rows) {
      const n = Math.min(50, Math.max(0, Math.floor(num(r.n))));
      const kg = num(r.kg),
        l = num(r.l),
        w = num(r.w),
        h = num(r.h);
      if (!(kg > 0)) continue;
      const sized = l > 0 && w > 0 && h > 0;
      for (let i = 0; i < n; i++)
        out.push({
          kg,
          ...(sized ? { l, w, h } : {}),
          cm3: sized ? Math.round(l * w * h) : 0,
          basis: "typed",
        });
    }
    return out;
  }, [order, rows, master]);
  const req: ParcelRequest = {
    fromPin,
    toPin,
    pieces,
    ...(num(cod) > 0 ? { cod: num(cod) } : {}),
    ...(order
      ? { orderId: order.id, orderRef: order.ref, clientId: order.clientId }
      : {}),
  };
  const pinErr = pinError(fromPin) ?? pinError(toPin);
  const shop = useMemo(
    () =>
      pinErr || !pieces.length
        ? []
        : rateShop(req, book.services.values(), (id) =>
            parcelOnTime(deliveredOf(book, id)),
          ),
    [JSON.stringify(req), book, pinErr],
  ); // eslint-disable-line react-hooks/exhaustive-deps
  const chosen = shop.find((r) => r.service.id === pick && r.priced.ok);
  const book1 = async () => {
    if (!chosen) return;
    const n = [...book.parcels.values()].filter((p) => !p.practice).length;
    const r = planBooking(req, chosen.service, reason, shop, {
      key: `${chosen.service.id}:${JSON.stringify(req)}:${n}:${Date.now()}`,
      sample: k.canSimulate && !!chosen.service.sample,
    });
    if (!r.ok) return setMsg(r.why);
    await k.record(
      { type: "PARCEL_BOOKED", parcel: r.parcel },
      "parcel",
      r.parcel.id,
    );
    onBooked(
      `Booked ${r.parcel.ref} with ${serviceName(chosen.service)}, ${inr(r.parcel.quote.total)}, for this reason: ${r.parcel.reason}. Book it in the carrier’s system too, then enter the tracking number it gives below.`,
    );
  };
  if (!book.services.size)
    return (
      <Empty title="No parcel services published">
        Publish a rate sheet under Parcel services first
        {k.canSimulate ? "; the sandbox has a sample sheet" : ""}.
      </Empty>
    );
  return (
    <div className="max-w-[1100px] space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col text-[11.5px] text-muted">
          What goes
          <select
            className={field}
            value={orderId}
            onChange={(e) => setOrderId(e.target.value)}
            aria-label="Order"
          >
            <option value="">A small shipment, typed below</option>
            {orders.map((o) => (
              <option key={o.id} value={o.id}>
                Order {o.ref}, {CLIENT[o.clientId]?.short ?? o.clientId},{" "}
                {o.weightKg.toLocaleString("en-IN")} kg
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col text-[11.5px] text-muted">
          From pincode
          <input
            className={cx(field, "w-[110px]")}
            value={fromPin}
            onChange={(e) => setFrom(e.target.value)}
            aria-label="From pincode"
          />
        </label>
        <label className="flex flex-col text-[11.5px] text-muted">
          To pincode
          <input
            className={cx(field, "w-[110px]")}
            value={toPin}
            onChange={(e) => setTo(e.target.value)}
            aria-label="To pincode"
          />
        </label>
        <label className="flex flex-col text-[11.5px] text-muted">
          Cash on delivery, ₹
          <input
            className={cx(field, "w-[110px]")}
            value={cod}
            onChange={(e) => setCod(e.target.value)}
            aria-label="Cash on delivery"
            placeholder="none"
          />
        </label>
      </div>
      {pinErr && <div className="text-red-700">{pinErr}</div>}
      {order ? (
        <div className="text-muted">
          {pieces.length} piece{pieces.length === 1 ? "" : "s"} from the order:{" "}
          {pieces.filter((p) => p.basis === "product master").length} sized from
          the product master,{" "}
          {pieces.filter((p) => p.basis === "order line").length} from the order
          line’s weight and volume.
        </div>
      ) : (
        <div className="space-y-1">
          {rows.map((r, i) => (
            <div
              key={i}
              className="flex flex-wrap items-center gap-1 text-[12px]"
            >
              <input
                className={cx(field, "w-[52px]")}
                value={r.n}
                aria-label="Pieces"
                onChange={(e) =>
                  setRows(
                    rows.map((x, j) =>
                      j === i ? { ...x, n: e.target.value } : x,
                    ),
                  )
                }
              />
              pieces of
              <input
                className={cx(field, "w-[64px]")}
                value={r.kg}
                aria-label="Kg per piece"
                onChange={(e) =>
                  setRows(
                    rows.map((x, j) =>
                      j === i ? { ...x, kg: e.target.value } : x,
                    ),
                  )
                }
              />
              kg,
              {(["l", "w", "h"] as const).map((d) => (
                <input
                  key={d}
                  className={cx(field, "w-[56px]")}
                  value={r[d]}
                  aria-label={`${d === "l" ? "Length" : d === "w" ? "Width" : "Height"} cm`}
                  onChange={(e) =>
                    setRows(
                      rows.map((x, j) =>
                        j === i ? { ...x, [d]: e.target.value } : x,
                      ),
                    )
                  }
                />
              ))}
              cm
              {rows.length > 1 && (
                <Btn
                  kind="ghost"
                  onClick={() => setRows(rows.filter((_, j) => j !== i))}
                >
                  Remove
                </Btn>
              )}
            </div>
          ))}
          <Btn
            kind="ghost"
            onClick={() =>
              setRows([...rows, { n: "1", kg: "1", l: "", w: "", h: "" }])
            }
          >
            Add pieces
          </Btn>
        </div>
      )}
      {!!shop.length && (
        <table className="w-full text-left" data-testid="parcel-shop">
          <thead className="text-[11.5px] text-muted">
            <tr>
              <th />
              <th className="py-1">Service</th>
              <th>Zone</th>
              <th>Actual</th>
              <th>Volumetric</th>
              <th>Chargeable</th>
              <th>Freight</th>
              <th>Fuel</th>
              <th>COD</th>
              <th>Total</th>
              <th>Promised</th>
              <th>On time, our parcels</th>
            </tr>
          </thead>
          <tbody>
            {shop.map((r) => (
              <tr
                key={r.service.id}
                className={cx(
                  "border-t border-line",
                  !r.priced.ok && "text-muted",
                )}
                data-testid="parcel-shop-row"
              >
                <td>
                  <input
                    type="radio"
                    name="parcel-pick"
                    aria-label={`Choose ${serviceName(r.service)}`}
                    disabled={!r.priced.ok}
                    checked={pick === r.service.id}
                    onChange={() => setPick(r.service.id)}
                  />
                </td>
                <td className="py-1 font-medium">
                  {serviceName(r.service)}
                  {r.service.sample && (
                    <span className="ml-1 rounded-[3px] bg-hover px-1 text-[10.5px] text-muted">
                      Sample
                    </span>
                  )}
                </td>
                {r.priced.ok ? (
                  <>
                    <td>{r.priced.quote.zone}</td>
                    <td className="tnum">{r.priced.quote.actualKg} kg</td>
                    <td className="tnum">{r.priced.quote.volumetricKg} kg</td>
                    <td className="tnum font-medium">
                      {r.priced.quote.chargeableKg} kg
                    </td>
                    <td className="tnum">
                      {inr(r.priced.quote.freight)}{" "}
                      <span className="text-muted">
                        ({r.priced.quote.slab})
                      </span>
                    </td>
                    <td className="tnum">{inr(r.priced.quote.fuel)}</td>
                    <td className="tnum">{inr(r.priced.quote.cod)}</td>
                    <td className="tnum font-semibold">
                      {inr(r.priced.quote.total)}
                    </td>
                    <td className="tnum">
                      {r.priced.quote.days} day
                      {r.priced.quote.days === 1 ? "" : "s"}
                    </td>
                  </>
                ) : (
                  <td colSpan={9}>Cannot carry it: {r.priced.why}</td>
                )}
                <td className="text-[11.5px]">
                  {r.onTime ? rateText(r.onTime.k, r.onTime.n) : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="text-[11.5px] text-muted">
        Cheapest first, then fewer promised days. Chargeable weight is the
        larger of actual and volumetric weight per piece, rounded up to the
        service’s step. On time counts our own delivered parcels on the service;
        promised days are calendar days.
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <input
          className={cx(field, "w-[360px]")}
          placeholder="Why this service (recorded with the booking)"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          aria-label="Reason for the choice"
        />
        <Btn
          kind="solid"
          disabled={!chosen || !reason.trim() || !k.can("PARCEL_BOOKED")}
          onClick={book1}
        >
          {chosen
            ? `Book with ${serviceName(chosen.service)}`
            : "Choose a service"}
        </Btn>
      </div>
      {msg && <div role="status">{msg}</div>}
    </div>
  );
}

// ---------- labels and manifests ----------
function Label4x6({ l }: { l: ParcelLabel }) {
  return (
    <div
      className="piece-label flex h-[150mm] w-[100mm] break-inside-avoid flex-col gap-2 overflow-hidden border border-black bg-white p-[6mm] text-[13px] text-black"
      data-testid="parcel-label"
    >
      <div className="flex items-start justify-between">
        <div>
          <div className="text-[20px] font-bold leading-tight">{l.carrier}</div>
          <div>{l.service}</div>
        </div>
        <div className="text-[24px] font-bold">
          {l.n} of {l.of}
        </div>
      </div>
      <div className="flex gap-3">
        <Qr text={l.code} size={150} />
        <div className="min-w-0 leading-snug">
          <div className="text-[11px]">Our reference</div>
          <div className="font-mono text-[18px] font-semibold">{l.ref}</div>
          {l.orderRef && <div>Order {l.orderRef}</div>}
          <div className="mt-1">{l.kg} kg</div>
          {l.cod > 0 && <div className="font-bold">Collect {inr(l.cod)}</div>}
        </div>
      </div>
      <div className="border-t border-black pt-1">
        <div className="text-[11px]">Carrier tracking number</div>
        <div
          className="h-[9mm] font-mono text-[18px]"
          data-testid="parcel-label-tracking"
        >
          {l.tracking ?? (
            <span className="text-[11px] text-black/60">
              Not entered yet: write it here or reprint once entered
            </span>
          )}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 border-t border-black pt-1">
        <div>
          <div className="text-[11px]">From pincode</div>
          <div className="text-[18px] font-semibold">{l.fromPin}</div>
        </div>
        <div>
          <div className="text-[11px]">To pincode</div>
          <div className="text-[26px] font-bold">{l.toPin}</div>
        </div>
      </div>
      {l.sample && (
        <div className="mt-auto text-[10px] text-black/70">
          Practice label from a sample sheet, not for real goods
        </div>
      )}
    </div>
  );
}
function ManifestSheet({ m }: { m: Manifest }) {
  return (
    <div
      className="bg-white p-3 text-[12px] text-black"
      data-testid="parcel-manifest"
    >
      <div className="text-[15px] font-bold">
        Manifest: {m.carrier}, {m.day}
      </div>
      <div>
        {m.parcels.length} parcel{m.parcels.length === 1 ? "" : "s"}, {m.pieces}{" "}
        piece{m.pieces === 1 ? "" : "s"}, {m.kg} kg chargeable
        {m.cod ? `, ${inr(m.cod)} to collect` : ""}
        {m.noTracking
          ? `; ${m.noTracking} without a tracking number entered`
          : ""}
      </div>
      {m.parcels.some((p) => p.sample) && (
        <div className="text-black/70">
          Includes parcels on a sample sheet: practice, not real goods.
        </div>
      )}
      <table className="mt-2 w-full text-left">
        <thead>
          <tr className="border-b border-black">
            <th>Our reference</th>
            <th>Tracking number</th>
            <th>Service</th>
            <th>To</th>
            <th>Pieces</th>
            <th>Kg</th>
            <th>COD</th>
          </tr>
        </thead>
        <tbody>
          {m.parcels.map((p) => (
            <tr key={p.id} className="border-b border-black/30">
              <td className="font-mono">{p.ref}</td>
              <td className="font-mono">
                {p.tracking?.number ?? "not entered"}
              </td>
              <td>{p.service}</td>
              <td>{p.toPin}</td>
              <td>{p.pieces.length}</td>
              <td>{p.quote.chargeableKg}</td>
              <td>{p.cod ? inr(p.cod) : ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-6 grid grid-cols-2 gap-6">
        <div className="border-t border-black pt-1">Handed over by, time</div>
        <div className="border-t border-black pt-1">
          Received by (carrier), time
        </div>
      </div>
    </div>
  );
}
function ParcelRow({
  p,
  onPrint,
}: {
  p: ParcelState;
  onPrint: (p: ParcelState) => void;
}) {
  const k = useKernel();
  const [t, setT] = useState("");
  const [d, setD] = useState("");
  const [err, setErr] = useState("");
  const saveTracking = async () => {
    const e = trackingError(t);
    if (e) return setErr(e);
    setErr("");
    await k.record(
      {
        type: "PARCEL_TRACKING_SET",
        parcelId: p.id,
        tracking: t.trim(),
        via: "typed",
      },
      "parcel",
      `${p.id}:tracking:${t.trim()}`,
    );
    setT("");
  };
  const saveDelivered = async () => {
    const at = Date.parse(d);
    if (!Number.isFinite(at) || at < p.bookedAt || at > Date.now() + 6e4)
      return setErr(
        "Give the delivery time from the carrier: after booking and not in the future.",
      );
    setErr("");
    await k.record(
      { type: "PARCEL_DELIVERED", parcelId: p.id, at, via: "typed" },
      "parcel",
      `${p.id}:delivered`,
    );
  };
  return (
    <tr className="border-t border-line align-top" data-testid="parcel-row">
      <td className="py-1 font-mono">{p.ref}</td>
      <td>
        {serviceName(p)}
        {p.sample && (
          <span className="ml-1 rounded-[3px] bg-hover px-1 text-[10.5px] text-muted">
            Sample
          </span>
        )}
      </td>
      <td>
        {p.fromPin} to {p.toPin}
      </td>
      <td className="tnum">
        {p.pieces.length}, {p.quote.chargeableKg} kg
      </td>
      <td className="tnum">{inr(p.quote.total)}</td>
      <td>
        {p.tracking ? (
          <span className="font-mono">{p.tracking.number}</span>
        ) : (
          <span className="flex gap-1">
            <input
              className={cx(field, "w-[150px]")}
              value={t}
              onChange={(e) => setT(e.target.value)}
              placeholder="From the carrier"
              aria-label={`Tracking number for ${p.ref}`}
            />
            <Btn
              kind="line"
              disabled={!t.trim() || !k.can("PARCEL_TRACKING_SET")}
              onClick={saveTracking}
            >
              Save
            </Btn>
          </span>
        )}
      </td>
      <td>
        {p.deliveredAt != null ? (
          <span className={p.deliveredAt <= p.dueBy ? "" : "text-red-700"}>
            {abs(p.deliveredAt)}
            {p.deliveredAt <= p.dueBy ? "" : ", late"}
          </span>
        ) : (
          <span className="flex gap-1">
            <input
              type="datetime-local"
              className={field}
              value={d}
              onChange={(e) => setD(e.target.value)}
              aria-label={`Delivered at for ${p.ref}`}
            />
            <Btn
              kind="line"
              disabled={!d || !k.can("PARCEL_DELIVERED")}
              onClick={saveDelivered}
            >
              Save
            </Btn>
          </span>
        )}
        <div className="text-[11px] text-muted">Due {abs(p.dueBy)}</div>
      </td>
      <td>
        <Btn kind="line" onClick={() => onPrint(p)}>
          Print labels
        </Btn>
        {err && <div className="text-[11.5px] text-red-700">{err}</div>}
      </td>
    </tr>
  );
}
function Labels() {
  const { book } = useBook();
  const days = useMemo(
    () =>
      [
        ...new Set(
          [...book.parcels.values()]
            .filter((p) => !p.practice)
            .map((p) => istDay(p.bookedAt)),
        ),
      ]
        .sort()
        .reverse(),
    [book],
  );
  const [day, setDay] = useState("");
  const dsel = day || days[0] || istDay(Date.now());
  const list = [...book.parcels.values()]
    .filter((p) => !p.practice && istDay(p.bookedAt) === dsel)
    .sort((a, b) => b.bookedAt - a.bookedAt);
  const ms = manifests(
    {
      ...book,
      parcels: new Map([...book.parcels].filter(([, p]) => !p.practice)),
    },
    dsel,
  );
  const [printing, setPrinting] = useState<
    | { kind: "labels"; p: ParcelState }
    | { kind: "manifest"; m: Manifest }
    | null
  >(null);
  const sheet = useRef<HTMLDivElement>(null);
  const print = (x: NonNullable<typeof printing>) => {
    setPrinting(x);
    requestAnimationFrame(() =>
      printEl(sheet.current, x.kind === "labels" ? "label" : "a4"),
    );
  };
  if (!days.length)
    return (
      <Empty title="No parcels booked yet">
        Rate-shop a parcel and book it; its labels and the day’s manifest appear
        here.
      </Empty>
    );
  return (
    <div className="space-y-3">
      <label className="flex items-center gap-2 text-muted">
        Day
        <select
          className={field}
          value={dsel}
          onChange={(e) => setDay(e.target.value)}
          aria-label="Day"
        >
          {days.map((d) => (
            <option key={d}>{d}</option>
          ))}
        </select>
      </label>
      <table className="w-full max-w-[1150px] text-left">
        <thead className="text-[11.5px] text-muted">
          <tr>
            <th className="py-1">Our reference</th>
            <th>Service</th>
            <th>Route</th>
            <th>Pieces</th>
            <th>Quoted</th>
            <th>Tracking number</th>
            <th>Delivered</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {list.map((p) => (
            <ParcelRow
              key={p.id}
              p={p}
              onPrint={(x) => print({ kind: "labels", p: x })}
            />
          ))}
        </tbody>
      </table>
      <div className="font-semibold">Manifests for {dsel}</div>
      <div className="flex flex-wrap gap-3">
        {ms.map((m) => (
          <div
            key={m.carrier}
            className="w-full max-w-[640px] rounded-[4px] border border-line"
          >
            <ManifestSheet m={m} />
            <div className="border-t border-line p-2">
              <Btn kind="line" onClick={() => print({ kind: "manifest", m })}>
                Print manifest for {m.carrier}
              </Btn>
            </div>
          </div>
        ))}
      </div>
      {printing && (
        <div>
          <div className="mb-1 flex items-center gap-2 text-muted">
            {printing.kind === "labels"
              ? `Labels for ${printing.p.ref}, 100 × 150 mm`
              : `Manifest for ${printing.m.carrier}`}
            <Btn kind="ghost" onClick={() => setPrinting(null)}>
              Close
            </Btn>
          </div>
          <div
            ref={sheet}
            className="flex max-h-[520px] flex-wrap gap-2 overflow-auto rounded-[4px] bg-hover p-2 print:block print:max-h-none print:overflow-visible print:bg-transparent print:p-0"
            data-testid="parcel-print"
          >
            {printing.kind === "labels" ? (
              parcelLabels(printing.p).map((l) => (
                <Label4x6 key={l.code} l={l} />
              ))
            ) : (
              <ManifestSheet m={printing.m} />
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ---------- invoices ----------
function Invoices() {
  const { k, book } = useBook();
  const s = useSheet(PARCEL_INVOICE_FIELDS);
  const [msg, setMsg] = useState("");
  const read = useMemo(
    () =>
      s.file
        ? readParcelInvoices(s.file.rows, s.map, {
            via: `Spreadsheet: ${s.file.name}`,
            sample: s.file.sample && k.canSimulate,
            now: Date.now(),
          })
        : null,
    [s.file, s.map, k.canSimulate],
  );
  const sampleCarriers = [
    ...new Set(
      [...book.parcels.values()]
        .filter((p) => p.sample && !p.practice)
        .map((p) => p.carrier),
    ),
  ].sort();
  const save = async () => {
    if (!read || !s.file) return;
    for (const inv of read.invoices)
      await k.record(
        { type: "PARCEL_INVOICE_IMPORTED", invoice: inv },
        "parcel",
        `${inv.id}:${hash(JSON.stringify(inv.lines))}`,
      );
    setMsg(
      `${read.invoices.length} invoice${read.invoices.length === 1 ? "" : "s"} saved from ${s.file.name}. Lines billed above the sheet are listed below and under Freight audit, Recoveries, Findings.`,
    );
    s.setFile(null);
  };
  return (
    <div className="max-w-[1150px] space-y-3">
      <div className="rounded-[4px] border border-line p-3">
        <div className="font-semibold">Import a parcel invoice</div>
        <p className="text-muted">
          The carrier’s invoice sheet, one row per parcel with our reference or
          the tracking number, the billed weight and zone, freight, fuel and COD
          charge. Each line is checked against the sheet version the parcel was
          booked on.
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <input
            type="file"
            accept=".xlsx,.xls,.csv,.ods"
            aria-label="Invoice file"
            onChange={(e) => e.target.files?.[0] && s.load(e.target.files[0])}
            className="text-[12px]"
          />
          {k.canSimulate &&
            sampleCarriers.map((c) => (
              <Btn
                key={c}
                kind="line"
                onClick={async () =>
                  s.load(
                    await rowsToFile(
                      sampleInvoiceRows(book, c, {
                        canSimulate: k.canSimulate,
                        now: Date.now(),
                      }),
                      "sample-parcel-invoice.xlsx",
                    ),
                    true,
                  )
                }
              >
                Try a sample invoice from {c}
              </Btn>
            ))}
        </div>
        {s.err && <div className="mt-1 text-red-700">{s.err}</div>}
        {s.file && (
          <>
            {s.file.sample && (
              <div className="mt-1 text-muted">
                Sample invoice: made up from practice parcels, not a real bill.
              </div>
            )}
            <Mapping
              fields={PARCEL_INVOICE_FIELDS}
              headers={s.headers}
              map={s.map}
              setMap={s.setMap}
            />
            {read && (
              <>
                <div className="mt-2">
                  {read.rows} rows read:{" "}
                  {read.invoices.reduce((a, i) => a + i.lines.length, 0)} lines
                  on {read.invoices.length} invoice
                  {read.invoices.length === 1 ? "" : "s"}.
                </div>
                <RowErrors errors={read.errors} />
                <Btn
                  kind="solid"
                  className="mt-2"
                  disabled={
                    !read.invoices.length || !k.can("PARCEL_INVOICE_IMPORTED")
                  }
                  onClick={save}
                >
                  Save {read.invoices.length} invoice
                  {read.invoices.length === 1 ? "" : "s"}
                </Btn>
              </>
            )}
          </>
        )}
        {msg && (
          <div className="mt-2" role="status">
            {msg}
          </div>
        )}
      </div>
      {!book.invoices.length && (
        <Empty title="No parcel invoices yet">Import one above.</Empty>
      )}
      {book.invoices.map((inv) => (
        <InvoiceAuditCard key={inv.id} inv={inv} book={book} />
      ))}
    </div>
  );
}

function InvoiceAuditCard({ inv, book }: { inv: ParcelInvoice; book: ParcelBook }) {
  const [queue, setQueue] = useState<ParcelAuditQueue>("all");
  const lines = auditInvoice(inv, book);
  const shown = filterParcelAuditLines(lines, queue);
  const over = lines.reduce(
    (a, l) =>
      a +
      (l.flag === "zone" || l.flag === "weight" || l.flag === "rate"
        ? l.over
        : 0),
    0,
  );
  return (
    <div className="rounded-[4px] border border-line p-3">
      <div className="font-semibold">
        {inv.carrier}, invoice {inv.number}
        {inv.sample && (
          <span className="ml-1 rounded-[3px] bg-hover px-1 text-[10.5px] font-normal text-muted">
            Sample
          </span>
        )}
      </div>
      <div className="text-muted">
        {lines.length} line{lines.length === 1 ? "" : "s"};{" "}
        {lines.filter((l) => l.over > 1 && l.flag !== "ok").length} billed
        above the sheet by {inr(over)} in all
        {lines.some((l) => l.flag === "unmatched")
          ? `; ${lines.filter((l) => l.flag === "unmatched").length} not matched to a parcel of ours`
          : ""}
        .
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1">
        {(
          [
            ["attention", "Needs attention", "Queue: parcel invoice lines needing a look"],
            ["above", "Billed above the sheet", "Queue: parcel invoice lines billed above the sheet"],
            ["unmatched", "No parcel of ours", "Queue: parcel invoice lines with no parcel of ours"],
            ["no-sheet", "Sheet not on record", "Queue: parcel invoice lines whose sheet version is not on record"],
            ["ok", "As the sheet", "Queue: parcel invoice lines as the sheet gives"],
            ["all", "All lines", "Queue: every parcel invoice line"],
          ] as const
        ).map(([v, label, aria]) => (
          <button
            key={v}
            type="button"
            aria-label={aria}
            aria-pressed={queue === v}
            onClick={() => setQueue(v)}
            className={cx(
              "min-h-[36px] rounded-[4px] px-2.5 text-[12px] sm:min-h-[26px]",
              queue === v ? "bg-ink text-bg" : "hover:bg-hover",
            )}
          >
            {label}
          </button>
        ))}
        <span className="ml-auto text-[12px] text-muted" data-testid="parcel-audit-queue-count">
          {shown.length} of {lines.length} shown
        </span>
      </div>
      {!shown.length && (
        <p className="mt-2 text-muted">No lines in this queue.</p>
      )}
      <div className="overflow-x-auto">
        <table className="mt-2 w-full min-w-[720px] text-left">
          <thead className="text-[11.5px] text-muted">
            <tr>
              <th className="py-1">Line</th>
              <th>Parcel</th>
              <th>Check</th>
              <th>Billed</th>
              <th>Sheet</th>
              <th>Above</th>
              <th>Evidence</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((l) => (
              <tr
                key={l.line.n}
                className="border-t border-line align-top"
                data-testid="parcel-audit-line"
                data-flag={l.flag}
              >
                <td className="py-1">{l.line.n}</td>
                <td className="font-mono">
                  {l.parcel?.ref ?? l.line.ref ?? l.line.tracking}
                </td>
                <td
                  className={cx(
                    l.flag !== "ok" && "font-medium text-red-700",
                  )}
                >
                  {AUDIT_FLAG_LABEL[l.flag]}
                </td>
                <td className="tnum">{inr(l.billed)}</td>
                <td className="tnum">
                  {l.expected == null ? "—" : inr(l.expected)}
                </td>
                <td className="tnum">{l.over > 0 ? inr(l.over) : ""}</td>
                <td className="text-[11.5px] text-muted">
                  {l.evidence.slice(1).join(" ")}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
