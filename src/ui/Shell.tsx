import { RolePreviewChip } from "./RolePanel";
import { ActingAloneBanner, ActingAloneChip } from "./ActingAlone";
import React, {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { useKernel } from "@/kernel/kernel";
import { getSample } from "@/kernel/ai";
import { useEvolution } from "@/kernel/evolution";
import { cx, Kbd, useDialog } from "./bits";
import { Overview } from "./Overview";
import { Shipments } from "./Shipments";
import {
  Exceptions,
  Globe,
  Radar,
  Twin,
  MyWork,
  Ops,
  Evolution,
  ClientView,
  Analytics,
  Audit,
  Orders,
  Intake,
  Network,
  SimData,
  Future,
  MeaningSearch,
  Detail,
  Demo,
  Academy,
  LessonBar,
  Ask,
  NewShipment,
  Loading,
  Later,
} from "./screens";
import { Palette } from "./Palette";
import { InboxBell } from "./InboxBell";
import { requestPlan } from "@/kernel/inbox";
import { isBreached } from "@/kernel/rules";
import { shown } from "@/kernel/teamkind";
import { groupedCount } from "@/kernel/excgroups";

export type Route =
  | "tower"
  | "shipments"
  | "exceptions"
  | "intake"
  | "network"
  | "data"
  | "orders"
  | "audit"
  | "analytics"
  | "evolution"
  | "globe"
  | "radar"
  | "twin"
  | "ops"
  | "mywork"
  | "clients"
  | "academy";
const ROUTES: Route[] = [
  "tower",
  "shipments",
  "exceptions",
  "intake",
  "network",
  "data",
  "orders",
  "audit",
  "analytics",
  "evolution",
  "globe",
  "radar",
  "twin",
  "ops",
  "mywork",
  "clients",
  "academy",
];

interface UiApi {
  route: Route;
  go: (r: Route) => void;
  selected: string | null;
  select: (id: string | null) => void;
  openPalette: () => void;
  shipFilter: Partial<
    Record<
      "client" | "mode" | "status" | "risk" | "q" | "ids" | "idsLabel",
      string
    >
  >;
  setShipFilter: (f: UiApi["shipFilter"]) => void;
  excSel: string | null;
  setExcSel: (id: string | null) => void;
  /** the radar incident to show when the Radar screen opens (#510) */
  radarSel: string | null;
  setRadarSel: (id: string | null) => void;
  newShipment: () => void;
  /** the Academy lesson open in the lesson bar (#542), kept in this browser */
  lesson: string | null;
  openLesson: (id: string | null) => void;
  /** open the guided demo at one tour (#544) */
  openTour: (id: string) => void;
}
const UiCtx = createContext<UiApi | null>(null);
export const useUi = () => useContext(UiCtx)!;

const NAV: {
  r: Route;
  label: string;
  key: string;
  icon: React.ReactNode;
  slice?: number;
}[] = [
  {
    r: "tower",
    label: "Tower",
    key: "t",
    icon: <path d="M3 13h10M5 13V7h6v6M8 7V3m-3 1 3-1 3 1" />,
  },
  {
    r: "mywork",
    label: "My work",
    key: "m",
    icon: (
      <>
        <circle cx="8" cy="5.2" r="2.4" />
        <path d="M3.2 13.2c.6-2.6 2.4-3.9 4.8-3.9s4.2 1.3 4.8 3.9" />
      </>
    ),
  },
  {
    r: "globe",
    label: "Globe",
    key: "w",
    icon: (
      <>
        <circle cx="8" cy="8" r="5.5" />
        <path d="M2.5 8h11M8 2.5c2 1.6 2 9.4 0 11M8 2.5c-2 1.6-2 9.4 0 11" />
      </>
    ),
  },
  {
    r: "radar",
    label: "Radar",
    key: "r",
    icon: (
      <>
        <circle cx="8" cy="8" r="5.5" />
        <circle cx="8" cy="8" r="2.2" />
        <path d="M8 8l4-4" />
      </>
    ),
  },
  {
    r: "twin",
    label: "Twin",
    key: "f",
    icon: (
      <path d="M2.5 8h3.5c2 0 2-4 4-4h3.5M6 8c2 0 2 4 4 4h3.5M12 2.5 13.5 4 12 5.5M12 10.5l1.5 1.5-1.5 1.5" />
    ),
  },
  {
    r: "ops",
    label: "Ops room",
    key: "p",
    icon: (
      <>
        <circle cx="5" cy="5.5" r="1.8" />
        <circle cx="11" cy="5.5" r="1.8" />
        <path d="M2 13c0-2 1.3-3.2 3-3.2S8 11 8 13M8 13c0-2 1.3-3.2 3-3.2s3 1.200 3 3.200" />
      </>
    ),
  },
  {
    r: "shipments",
    label: "Shipments",
    key: "s",
    icon: <path d="M2.5 4h11M2.5 8h11M2.5 12h11" />,
  },
  {
    r: "exceptions",
    label: "Exceptions",
    key: "e",
    icon: <path d="M8 2.5 14 13H2zM8 6.5v3M8 11.2v.3" />,
  },
  {
    r: "intake",
    label: "Intake",
    key: "i",
    icon: (
      <path d="M2.5 9.5 4 3.5h8l1.5 6M2.5 9.5v3.5h11V9.5M2.5 9.5H6l.8 1.5h2.4l.8-1.5h3.5" />
    ),
  },
  {
    r: "network",
    label: "Network",
    key: "n",
    icon: (
      <>
        <circle cx="4" cy="5" r="1.6" />
        <circle cx="12" cy="4" r="1.6" />
        <circle cx="9" cy="12" r="1.6" />
        <path d="M5.5 5 10.4 4.2M4.8 6.4l3.4 4.2M11.4 5.6 9.6 10.4" />
      </>
    ),
  },
  {
    r: "data",
    label: "Sim & data",
    key: "d",
    icon: (
      <>
        <ellipse cx="8" cy="4" rx="5" ry="1.8" />
        <path d="M3 4v8c0 1 2.2 1.8 5 1.8s5-.8 5-1.8V4M3 8c0 1 2.2 1.8 5 1.8S13 9 13 8" />
      </>
    ),
  },
  {
    r: "orders",
    label: "Orders",
    key: "o",
    icon: <path d="M3.5 2.5h9v11h-9zM6 5.5h4M6 8h4M6 10.5h2.5" />,
  },
  {
    r: "audit",
    label: "Audit",
    key: "a",
    icon: (
      <path d="M3.5 2.5h9v11l-1.5-1-1.5 1-1.5-1-1.5 1-1.5-1-1.5 1zM6 6h4M6 8.5h4" />
    ),
  },
  {
    r: "clients",
    label: "Client updates",
    key: "u",
    icon: (
      <>
        <path d="M2.5 4h11v7h-6l-3 2.5V11h-2z" />
        <path d="M5 6.5h6M5 8.5h4" />
      </>
    ),
  },
  {
    r: "analytics",
    label: "Analytics",
    key: "y",
    icon: <path d="M3 13V8M6.5 13V4M10 13V9.5M13.5 13V6" />,
  },
  {
    r: "evolution",
    label: "Evolution",
    key: "v",
    icon: (
      <path d="M5 2.5c0 3 6 3 6 5.5S5 10.5 5 13.5M11 2.5c0 3-6 3-6 5.5s6 2.5 6 5.5M6 4.5h4M6 11.5h4" />
    ),
  },
];

const LESSON_KEY = "fourpl-academy-lesson";

const fromHash = (): Route => {
  const h = location.hash.slice(1) as Route;
  return ROUTES.includes(h) ? h : "tower";
};

export function Shell() {
  const k = useKernel();
  const [asked, setRoute] = useState<Route>(fromHash);
  // a screen this kind of team does not have (#494) opens the tower instead, whichever way it was asked for
  const route: Route = shown(k.teamKind, asked) ? asked : "tower";
  const [selected, setSelected] = useState<string | null>(null);
  const [palette, setPalette] = useState(false);
  const [asking, setAsking] = useState<string | null>(null);
  const [seeking, setSeeking] = useState<string | null>(null);
  const [demo, setDemo] = useState(false);
  const [demoTour, setDemoTour] = useState<string | undefined>();
  const [lesson, setLesson] = useState<string | null>(() => {
    try {
      return localStorage.getItem(LESSON_KEY);
    } catch {
      return null;
    }
  });
  const openLesson = (id: string | null) => {
    setLesson(id);
    if (id) setDemo(false);
    try {
      if (id) localStorage.setItem(LESSON_KEY, id);
      else localStorage.removeItem(LESSON_KEY);
    } catch {
      /* storage unavailable */
    }
  };
  const [creating, setCreating] = useState(false);
  const [help, setHelp] = useState(false);
  const [shipFilter, setShipFilter] = useState<UiApi["shipFilter"]>({});
  const [excSel, setExcSel] = useState<string | null>(null);
  const [radarSel, setRadarSel] = useState<string | null>(null);
  const gPending = useRef(0);

  const go = (r: Route) => {
    if (!shown(k.teamKind, r)) r = "tower";
    setRoute(r);
    try {
      history.replaceState(null, "", `#${r}`);
    } catch {
      location.hash = r;
    }
  };

  useEffect(() => {
    const onHash = () => setRoute(fromHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      const typing =
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        (e.target as HTMLElement)?.isContentEditable;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette((p) => !p);
        return;
      }
      if (typing) return;
      if (e.key === "Escape") {
        if (help) setHelp(false);
        else setSelected(null);
        return;
      }
      if (e.key === "?") {
        setHelp((h) => !h);
        return;
      }
      if (e.key === "/") {
        e.preventDefault();
        setPalette(true);
        return;
      }
      if (e.key === "g") {
        gPending.current = Date.now();
        return;
      }
      if (Date.now() - gPending.current < 900) {
        const n = NAV.find((x) => x.key === e.key && shown(k.teamKind, x.r));
        if (n) {
          go(n.r);
          gPending.current = 0;
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [help, k.teamKind]);

  // the badge counts rows in the Exceptions list: one radar warning counts once (#510)
  const openCount = groupedCount(
    k.exceptions.filter(
      (x) => x.state === "open" || x.state === "acknowledged",
    ),
  );
  const breached = k.exceptions.filter((x) => isBreached(x, k.now)).length;
  const ev = useEvolution();
  const evoPending = [...k.evo.modules.values()].filter(
    (m) => m.status === "proposed" && m.passed,
  ).length;
  const plansWaiting = k.plans.filter(
    (p) => !p.decided && Date.now() - p.createdAt < 3 * 864e5,
  ).length;
  const radarN = k.radar?.incidents.length ?? 0;
  const radarCrit = !!k.radar?.incidents.some((i) => i.severity === "critical");
  const myOpen = k.exceptions.filter(
    (x) =>
      (x.state === "open" || x.state === "acknowledged") && x.assignee === k.me,
  ).length;
  const handoversNew = k.handovers.filter(
    (h) =>
      h.by !== k.me &&
      (!h.to || h.to === k.me) &&
      !h.readBy.has(k.me) &&
      Date.now() - h.at < 3 * 864e5,
  ).length;
  const stagePending = k.staging.filter((x) => x.status === "pending").length;

  const ui: UiApi = {
    route,
    go,
    selected,
    select: setSelected,
    openPalette: () => setPalette(true),
    shipFilter,
    setShipFilter,
    excSel,
    setExcSel,
    radarSel,
    setRadarSel,
    newShipment: () => setCreating(true),
    lesson,
    openLesson,
    openTour: (id: string) => {
      setDemoTour(`${id}@${Date.now()}`);
      setDemo(true);
      openLesson(null);
    },
  };

  return (
    <UiCtx.Provider value={ui}>
      <div className="flex h-full">
        {/* app rail */}
        <nav
          className="flex w-[64px] shrink-0 flex-col items-stretch overflow-y-auto bg-rail py-2 text-railink sm:w-[76px]"
          style={{ scrollbarWidth: "none" }}
          aria-label="Apps"
        >
          <div className="mb-3 px-2 pt-1 text-center">
            <div className="mono text-[13px] font-semibold tracking-tight text-white">
              4PL
            </div>
            <div className="text-[10px] text-[#8b8a85]">OS</div>
          </div>
          {NAV.filter((n) => shown(k.teamKind, n.r)).map((n) => (
            <button
              key={n.r}
              onClick={() => go(n.r)}
              title={
                n.slice
                  ? `${n.label} — arrives in slice ${n.slice}`
                  : `${n.label} (g ${n.key})`
              }
              className={cx(
                "relative mx-1.5 mb-0.5 flex flex-col items-center gap-1 rounded-[5px] shrink-0 py-1.5 text-[10.5px]",
                route === n.r
                  ? "bg-[#2a2d32] text-white"
                  : "hover:bg-[#202327]",
                !!n.slice && "opacity-45",
              )}
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.3"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden
              >
                {n.icon}
              </svg>
              {n.label}
              {n.r === "mywork" && myOpen + handoversNew > 0 && (
                <span
                  className={cx(
                    "tnum absolute right-1.5 top-1 rounded-[3px] px-1 text-[10px] font-semibold text-white",
                    handoversNew ? "bg-amber" : "bg-[#3a3d42]",
                  )}
                  title={
                    handoversNew ? "A handover is waiting for you" : undefined
                  }
                >
                  {myOpen || handoversNew}
                </span>
              )}
              {n.r === "radar" && radarN > 0 && (
                <span
                  className={cx(
                    "tnum absolute right-1.5 top-1 rounded-[3px] px-1 text-[10px] font-semibold text-white",
                    radarCrit ? "bg-red" : "bg-[#3a3d42]",
                  )}
                >
                  {radarN}
                </span>
              )}
              {n.r === "ops" && plansWaiting > 0 && (
                <span className="tnum absolute right-1.5 top-1 rounded-[3px] bg-ai px-1 text-[10px] font-semibold text-white">
                  {plansWaiting}
                </span>
              )}
              {n.r === "evolution" && evoPending > 0 && (
                <span className="tnum absolute right-1.5 top-1 rounded-[3px] bg-ai px-1 text-[10px] font-semibold text-white">
                  {evoPending}
                </span>
              )}
              {n.r === "evolution" && ev.autonomous && (
                <span
                  className="absolute left-2 top-1.5 h-1.5 w-1.5 animate-pulse rounded-full bg-ai"
                  title="Autonomous evolution is on"
                />
              )}
              {n.r === "intake" && stagePending > 0 && (
                <span className="tnum absolute right-1.5 top-1 rounded-[3px] bg-ai px-1 text-[10px] font-semibold text-white">
                  {stagePending}
                </span>
              )}
              {n.r === "exceptions" && openCount > 0 && (
                <span
                  className={cx(
                    "tnum absolute right-1.5 top-1 rounded-[3px] px-1 text-[10px] font-semibold",
                    breached ? "bg-red text-white" : "bg-[#3a3d42] text-white",
                  )}
                >
                  {openCount}
                </span>
              )}
            </button>
          ))}
          <div className="mt-auto px-2 pb-1 text-center">
            <button
              onClick={() => setHelp(true)}
              className="text-[10.5px] text-[#8b8a85] hover:text-white"
              title="Keyboard shortcuts (?)"
            >
              Keys ?
            </button>
          </div>
        </nav>

        <div className="flex min-w-0 flex-1 flex-col">
          {/* top bar */}
          <header className="flex h-11 shrink-0 items-center gap-3 border-b border-line bg-panel px-3">
            <button
              onClick={() => setPalette(true)}
              className="flex h-7 w-full max-w-[460px] items-center gap-2 rounded-[4px] border border-line bg-raise px-2.5 text-left text-muted hover:border-faint"
            >
              <svg
                width="13"
                height="13"
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                aria-hidden
              >
                <circle cx="7" cy="7" r="4.5" />
                <path d="m10.5 10.5 3 3" />
              </svg>
              <span className="flex-1 truncate">
                Find a shipment, run a command, or ask a question
              </span>
              <Kbd>⌘K</Kbd>
            </button>
            <div className="ml-auto flex items-center gap-3 whitespace-nowrap text-[12px]">
              <div
                className="flex h-7 items-center overflow-hidden rounded-[4px] border border-line text-[12.5px]"
                role="group"
                aria-label="Workspace"
              >
                {(["live", "sandbox"] as const).map((w) => (
                  <button
                    key={w}
                    onClick={() => {
                      if (w === k.workspace) return;
                      setDemo(false);
                      setSelected(null);
                      k.setWorkspace(w);
                    }}
                    aria-pressed={k.workspace === w}
                    title={
                      w === "live"
                        ? "Live: your real shipments. The simulator is off and nothing simulated is shown."
                        : "Sandbox: simulated shipments for practice and demos. Kept apart from live work."
                    }
                    className={cx(
                      "flex h-full items-center gap-1.5 px-2.5",
                      k.workspace === w
                        ? w === "live"
                          ? "bg-okbg font-semibold text-ok"
                          : "bg-amberbg font-semibold text-amber"
                        : "text-muted hover:bg-hover",
                    )}
                  >
                    {k.workspace === w && (
                      <span
                        className={cx(
                          "h-1.5 w-1.5 rounded-full",
                          w === "live" ? "bg-ok" : "bg-amber",
                        )}
                      />
                    )}
                    {w === "live" ? "Live" : "Sandbox"}
                  </button>
                ))}
              </div>
              {k.workspace === "sandbox" && (
                <select
                  aria-label="Practise as"
                  value={k.teamKind}
                  onChange={(e) => k.setPracticeKind(e.target.value === "shipper" ? "shipper" : "4pl")}
                  className="h-7 rounded-[4px] border border-line bg-raise px-1.5 text-[12.5px]"
                  title="Practise the sandbox as a 4PL running freight for clients, or as a shipper buying freight for itself (#494). Simulated either way."
                >
                  <option value="4pl">Practise as a 4PL</option>
                  <option value="shipper">Practise as a shipper</option>
                </select>
              )}
              {!demo && k.status === "ready" && k.workspace === "sandbox" && (
                <button
                  onClick={() => (setDemoTour(undefined), setDemo(true))}
                  className="h-7 rounded-[4px] bg-aibg px-2.5 text-[12.5px] font-medium text-ai hover:opacity-90"
                  title="Tours through every part of the OS, starting with a ten-step story"
                >
                  Guided demo
                </button>
              )}
              {k.status === "ready" && (
                <button
                  onClick={() => go("academy")}
                  aria-pressed={route === "academy"}
                  className={cx(
                    "h-7 rounded-[4px] border px-2.5 text-[12.5px] font-medium",
                    route === "academy"
                      ? "border-transparent bg-aibg text-ai"
                      : "border-line hover:bg-hover",
                  )}
                  title="Hands-on lessons on simulated data, with progress and badges"
                >
                  Academy
                </button>
              )}
              {k.status === "ready" && <ActingAloneChip go={go} />}
              <RolePreviewChip />
              {k.pendingWrites > 0 && (
                <span className="tnum text-muted">
                  Saving {k.pendingWrites}…
                </span>
              )}
              <SyncBadge />
              <InboxBell
                onOpenPlan={(id) => {
                  if (k.workspace !== "live") k.setWorkspace("live");
                  requestPlan(id);
                  go("ops");
                }}
              />
              {k.signOut && (
                <button
                  onClick={() => void k.signOut!()}
                  className="text-muted hover:text-ink"
                  title={`Signed in as ${k.nameOf(k.me)}`}
                >
                  Sign out
                </button>
              )}
            </div>
          </header>
          <PreviewBanner />
          {k.status === "ready" && <ActingAloneBanner go={go} />}
          {demo && (
            <Later>
              <Demo
                key={demoTour}
                initial={demoTour?.split("@")[0]}
                go={go}
                onExit={() => setDemo(false)}
                onLesson={(id: string) => openLesson(id)}
              />
            </Later>
          )}
          {lesson && !demo && k.status === "ready" && (
            <Later>
              <LessonBar
                id={lesson}
                go={go}
                onExit={() => openLesson(null)}
              />
            </Later>
          )}
          {k.fatal && (
            <div className="border-b border-line bg-redbg px-3 py-1.5 text-[12.5px] text-red">
              {k.fatal}
            </div>
          )}
          {k.loadNote && (
            <div className="border-b border-line bg-amberbg px-3 py-1.5 text-[12.5px] text-amber">
              {k.loadNote}
            </div>
          )}

          {k.workspace === "sandbox" && k.teamKind === "shipper" && (
            <div className="border-b border-line bg-panel px-4 py-1 text-[12px] text-amber" data-testid="practice-shipper">
              Practising as a shipper on simulated data: the sample clients stand for your business units, and 4PL screens such as client billing, margin, quotes and client updates are hidden.
            </div>
          )}
          <div className="flex min-h-0 flex-1">
            <main className="min-w-0 flex-1">
              <Loading>
                {k.status === "connecting" ? (
                  <div className="p-6 text-muted">
                    Connecting to the shared store…
                  </div>
                ) : route === "tower" ? (
                  <Overview />
                ) : route === "shipments" ? (
                  <Shipments />
                ) : route === "exceptions" ? (
                  <Exceptions />
                ) : route === "globe" ? (
                  <Globe />
                ) : route === "radar" ? (
                  <Radar />
                ) : route === "twin" ? (
                  <Twin />
                ) : route === "mywork" ? (
                  <MyWork />
                ) : route === "ops" ? (
                  <Ops />
                ) : route === "evolution" ? (
                  <Evolution />
                ) : route === "clients" ? (
                  <ClientView />
                ) : route === "analytics" ? (
                  <Analytics />
                ) : route === "audit" ? (
                  <Audit />
                ) : route === "orders" ? (
                  <Orders />
                ) : route === "intake" ? (
                  <Intake />
                ) : route === "network" ? (
                  <Network />
                ) : route === "data" ? (
                  <SimData />
                ) : route === "academy" ? (
                  <Academy />
                ) : (
                  <Future route={route} />
                )}
              </Loading>
            </main>
            {selected && k.shipments.get(selected) && (
              <Later>
                <Detail id={selected} onClose={() => setSelected(null)} />
              </Later>
            )}
          </div>
        </div>
      </div>
      {palette && (
        <Palette
          onClose={() => setPalette(false)}
          onAsk={(q) => setAsking(q)}
          onMeaning={(q) => setSeeking(q)}
        />
      )}
      {asking != null && (
        <Later>
          <Ask initial={asking} onClose={() => setAsking(null)} />
        </Later>
      )}
      {seeking != null && (
        <Loading>
          <MeaningSearch initial={seeking} onClose={() => setSeeking(null)} />
        </Loading>
      )}
      {creating && (
        <Later>
          <NewShipment
            onClose={() => setCreating(false)}
            onCreated={(id: string) => {
              setCreating(false);
              go("shipments");
              setSelected(id);
            }}
          />
        </Later>
      )}
      {help && <Help onClose={() => setHelp(false)} />}
    </UiCtx.Provider>
  );
}

// A preview deployment (scripts/mark-preview.mjs) says so on every screen: it is not the published artifact.
/** Shown on builds deployed from the repository (scripts/mark-preview.mjs), never in the artifact. It says
 *  what this build actually does: where data is kept and whether Claude is connected. */
function PreviewBanner() {
  const k = useKernel();
  const [ai, setAi] = useState<boolean | null>(null);
  const d = (window as { __DEPLOY?: { label?: string; commit?: string } })
    .__DEPLOY;
  useEffect(() => {
    if (!d?.label || k.status === "connecting") return;
    let live = true;
    getSample().then(
      (s) => live && setAi(!!s),
      () => live && setAi(false),
    );
    return () => {
      live = false;
    };
  }, [d?.label, k.status]);
  if (!d?.label) return null;
  const main = d.label === "main";
  const where =
    k.mode === "shared"
      ? "data is saved to your team’s database"
      : "data stays in this browser";
  const claude =
    ai === null
      ? ""
      : ai
        ? "AI features use Claude"
        : "AI features use their rule-based fallbacks";
  return (
    <div
      className="border-b border-line bg-aibg px-3 py-1.5 text-[12.5px] text-ai"
      role="note"
      aria-label="Preview deployment"
    >
      {main ? "Standalone build of main" : `Preview of ${d.label}`}
      {d.commit ? ` at ${d.commit}` : ""}
      {main ? "." : ", for review only."} Not the published artifact: {where}
      {claude ? `, ${claude}` : ""}, and the sandbox is simulated.
    </div>
  );
}

function SyncBadge() {
  const k = useKernel();
  if (k.status === "connecting")
    return <span className="text-muted">Connecting…</span>;
  if (k.mode === "local")
    return (
      <span
        className="flex items-center gap-1.5 text-amber"
        title="The shared store isn't available here, so data stays in this browser only."
      >
        <span className="h-2 w-2 rounded-full bg-amber" />
        This browser only
      </span>
    );
  return (
    <span
      className="flex items-center gap-1.5 text-muted"
      title="Everyone with access sees the same shipments, live."
    >
      <span
        className={cx(
          "live-dot h-2 w-2 rounded-full",
          k.status === "error" ? "bg-red" : "bg-ok",
        )}
      />
      {k.canWrite ? "Shared · live" : "Shared · view only"}
    </span>
  );
}

function Help({ onClose }: { onClose: () => void }) {
  const dialog = useDialog(onClose); // focus stays inside, Escape closes, focus returns (#347)
  const rows: [string, string][] = [
    ["⌘K or /", "Find anything, run a command"],
    [
      "g t · g s · g e · g o · g a · g w · g r · g f · g p · g y · g v · g i · g n · g d",
      "Go to Tower, Shipments, Exceptions, Orders, Audit, Globe (w), Radar, Twin (f), Ops room (p), Analytics (y), Evolution (v), Intake, Network, Sim & data",
    ],
    ["j / k", "Move down / up a list"],
    ["Enter", "Open the selected shipment"],
    ["e", "Acknowledge the selected exception"],
    ["m", "Assign the selected exception to me"],
    ["r", "Resolve the selected exception"],
    ["Esc", "Close the drawer or dialog"],
    ["?", "This sheet"],
  ];
  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/30 pt-[12vh]"
      onClick={onClose}
    >
      <div
        className="w-[min(520px,92vw)] rounded-[6px] border border-line bg-raise p-4 shadow-xl focus:outline-none"
        onClick={(e) => e.stopPropagation()}
        ref={dialog}
        tabIndex={-1}
        aria-modal="true"
        role="dialog"
        aria-label="Keyboard shortcuts"
      >
        <div className="mb-3 text-[14px] font-semibold">Keyboard shortcuts</div>
        <table className="w-full">
          <tbody>
            {rows.map(([a, b]) => (
              <tr key={a} className="border-t border-line2">
                <td className="mono py-1.5 pr-4 text-muted">{a}</td>
                <td className="py-1.5">{b}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
