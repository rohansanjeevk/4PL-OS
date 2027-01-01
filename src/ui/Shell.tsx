import { RolePreviewChip } from "./RolePanel";
import { ActingAloneChip } from "./ActingAlone";
import React, {
  createContext,
  memo,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import {
  useKernelActions,
  useKernelClock,
  useKernelData,
} from "@/kernel/kernel";
import { COPY_BADGE, COPY_NOTE } from "@/kernel/keptwhere";
import { useDoor } from "./useDoor";
import { inPractice, signInUrl } from "@/kernel/practice";
import { knowsTeam } from "@/kernel/store";
import { getSample } from "@/kernel/ai";
import type { KeptPage } from "@/kernel/pages/kept";
import { useEvolutionLight } from "@/kernel/evolutioncontext";
import { awaiting } from "@/kernel/evooverview";
import { cx, Kbd, Spin, useDialog, Waiting } from "./bits";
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
  Processes,
  LessonBar,
  Ask,
  NewShipment,
  Loading,
  AgentRuns,
  ActingAloneBanner,
  Later,
  Palette,
  PathHome,
  ControlRoom,
  Doors,
  Welcome,
  StaleNote,
  TimeControl,
  PastBar,
  BranchControl,
  BranchBar,
} from "./screens";
import { useViewAt } from "@/kernel/timemachine";
import type { Shape } from "./Skeleton";
import { remember } from "./recent";
import { CONTROL_ROOM_EVENT } from "./controlroomOpen";
import { PathCtx, PathSwitch, usePathState } from "./paths";
import { LookSwitch } from "./LookSwitch";
import type { AppId } from "@/kernel/paths";
import { OffMenuNote, useMenu } from "./menu";
import { InboxBell } from "./InboxBell";
import { requestPlan } from "@/kernel/inbox";
import { isBreached } from "@/kernel/rules";
import { shown, type TeamKind } from "@/kernel/teamkind";
import { practiceShipperNote } from "@/kernel/practiceshipper";
import { groupedCount } from "@/kernel/excgroups";
import { askPassport, readPassportRef, type PassportRef } from "@/kernel/passportlink";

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
  | "academy"
  | "processes"
  | "home"; // a path's home page (#729)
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
  "processes",
  "home",
];

/** The outline shown while a screen's file is on its way (#1073); a list where it is not said. */
const SHAPE: Partial<Record<Route, Shape>> = {
  tower: "figures",
  mywork: "figures",
  audit: "figures",
  analytics: "figures",
  evolution: "figures",
  globe: "map",
  network: "map",
  academy: "cards",
  processes: "cards",
  home: "cards",
};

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
    r: "processes",
    label: "Processes",
    key: "c",
    icon: <path d="M2 4.5h3v3H2zM6.5 4.5h3v3h-3zM11 4.5h3v3h-3zM5 6h1.5M9.5 6H11M3.5 7.5v4h9v-4M3.5 11.5h9" />,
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

// a path's home (#729): first in the bar on every path but Everything
const HOME_NAV: (typeof NAV)[number] = {
  r: "home",
  label: "Home",
  key: "h",
  icon: <path d="M2.5 7.5 8 3l5.5 4.5M4 6.5V13h3V9.5h2V13h3V6.5" />,
};

/** An app's own mark, for the command palette (#1073). */
export const appIcon = (r: string) => [HOME_NAV, ...NAV].find((n) => n.r === r)?.icon;
/** The keys that open an app, "g t"; none for one that has none. */
export const appKeys = (r: string) => [HOME_NAV, ...NAV].find((n) => n.r === r)?.key;

const LESSON_KEY = "fourpl-academy-lesson";

const fromHash = (): Route => {
  if (readPassportRef(location.hash)) return "shipments"; // a passport QR code's link (#1037)
  const h = location.hash.slice(1) as Route;
  return ROUTES.includes(h) ? h : "tower";
};

export function Shell() {
  // data, commands and clock separately (#675): the rail and header below are memoised on the
  // counts and flags they actually show, so a clock tick or a selection click does not redraw them
  const k = useKernelData();
  const actions = useKernelActions();
  const now = useKernelClock();
  const [asked, setRoute] = useState<Route>(fromHash);
  // a screen this kind of team does not have (#494) opens the tower instead, whichever way it was asked for
  const route: Route = shown(k.teamKind, asked) ? asked : "tower";
  const kindRef = useRef(k.teamKind);
  kindRef.current = k.teamKind;
  const [selected, setSelected] = useState<string | null>(null);
  const openPassport = useCallback((r: PassportRef) => {
    askPassport(r);
    setSelected(r.shipmentId);
  }, []);
  const [palette, setPalette] = useState(false);
  // the control room (#835): a full-screen wall display over the app, opened by openControlRoom()
  const [controlRoom, setControlRoom] = useState(false);
  useEffect(() => {
    const on = () => setControlRoom(true);
    window.addEventListener(CONTROL_ROOM_EVENT, on);
    return () => window.removeEventListener(CONTROL_ROOM_EVENT, on);
  }, []);
  // the welcome (#1073): what an empty sandbox opens on; the command palette brings it back
  const [welcome, setWelcome] = useState(false);
  const door = useDoor();
  const closeControlRoom = useCallback(() => setControlRoom(false), []);
  const [asking, setAsking] = useState<string | null>(null);
  const [askedPageId, setAskedPageId] = useState<string | null>(null);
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
  const openLesson = useCallback((id: string | null) => {
    setLesson(id);
    if (id) setDemo(false);
    try {
      if (id) localStorage.setItem(LESSON_KEY, id);
      else localStorage.removeItem(LESSON_KEY);
    } catch {
      /* storage unavailable */
    }
  }, []);
  const [creating, setCreating] = useState(false);
  const [help, setHelp] = useState(false);
  const [shipFilter, setShipFilter] = useState<UiApi["shipFilter"]>({});
  const [excSel, setExcSel] = useState<string | null>(null);
  const [radarSel, setRadarSel] = useState<string | null>(null);
  const gPending = useRef(0);
  // paths (#729): the rail and tabs follow the person's path, except while a tour or lesson needs every control
  const path = usePathState(demo || !!lesson);
  const menu = useMenu(path);

  // route changes are transitions (#675 slice 5): the current screen stays interactive while the next
  // one renders (a heavy screen no longer freezes the click that opened it), and `main` dims briefly
  const [routePending, startRoute] = useTransition();
  // Route changes are urgent: a transition would keep the old screen mounted
  // (and clickable, and matching queries) until the new one is ready, which
  // reads as the click not having worked. Selection stays a transition.
  const go = useCallback((r: Route) => {
    if (!shown(kindRef.current, r)) r = "tower";
    setWelcome(false);
    setRoute(r);
    try {
      history.replaceState(null, "", `#${r}`);
    } catch {
      location.hash = r;
    }
  }, []);

  useEffect(() => {
    const link = () => {
      const r = readPassportRef(location.hash);
      if (r) openPassport(r);
    };
    link();
    const onHash = () => {
      setWelcome(false);
      setRoute(fromHash());
      link();
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [openPassport]);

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
        const n = [HOME_NAV, ...NAV].find((x) => x.key === e.key && (x === HOME_NAV || shown(kindRef.current, x.r)));
        if (n) {
          go(n.r);
          gPending.current = 0;
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [help, go]);

  // what was opened last, for the top of the command palette (#1073)
  const ready = k.status === "ready";
  useEffect(() => {
    if (ready) remember(k.workspace, { kind: "app", id: route });
  }, [ready, k.workspace, route]);
  // the shipment's own id, read from the workspace, never the text a screen asked to open: an unknown one is not kept
  const openedId = (selected && k.shipments.get(selected)?.id) || null;
  useEffect(() => {
    if (ready && openedId) remember(k.workspace, { kind: "ship", id: openedId });
  }, [ready, k.workspace, openedId]);
  // the note on stale data loads only once a feed is on record (#1205)
  const hasFeeds = useMemo(() => k.events.some((e) => e.type === "DATA_IMPORTED" || e.type === "CONNECTOR_SYNCED"), [k.events]);
  const pastAt = useViewAt(); // looking at an earlier day (#1379)
  const welcoming = welcome || (route === "tower" && ready && k.workspace === "sandbox" && !k.list.length);

  // the badge counts rows in the Exceptions list: one radar warning counts once (#510)
  const openCount = groupedCount(
    k.exceptions.filter(
      (x) => x.state === "open" || x.state === "acknowledged",
    ),
  );
  const breached = k.exceptions.filter((x) => isBreached(x, now)).length;
  const evoAutonomous = useEvolutionLight();
  const evoPending = awaiting(k.evo).length;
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

  const openPalette = useCallback(() => setPalette(true), []);
  const closePalette = useCallback(() => setPalette(false), []);
  const onAsk = useCallback((q: string) => { setAskedPageId(null); setAsking(q); }, []);
  const onOpenPage = useCallback((p: KeptPage) => { setAskedPageId(p.id); setAsking(p.question); }, []);
  const onMeaning = useCallback((q: string) => setSeeking(q), []);
  const onWelcome = useCallback(() => {
    go("tower");
    setWelcome(true);
  }, [go]);
  const closeWelcome = useCallback(() => setWelcome(false), []);
  const closeHelp = useCallback(() => setHelp(false), []);
  const showHelp = useCallback(() => setHelp(true), []);
  const newShipment = useCallback(() => setCreating(true), []);
  const openTour = useCallback(
    (id: string) => {
      setDemoTour(`${id}@${Date.now()}`);
      setDemo(true);
      openLesson(null);
    },
    [openLesson],
  );
  const onWorkspace = useCallback(
    (w: "live" | "sandbox") => {
      if (w === k.workspace) return;
      setDemo(false);
      setSelected(null);
      actions.setWorkspace(w);
    },
    [k.workspace, actions],
  );
  const onDemo = useCallback(() => {
    setDemoTour(undefined);
    setDemo(true);
  }, []);
  const onOpenPlan = useCallback(
    (id: string) => {
      if (k.workspace !== "live") actions.setWorkspace("live");
      requestPlan(id);
      go("ops");
    },
    [k.workspace, actions, go],
  );
  // one identity until a field actually changes, so screens keyed on `ui` do not re-subscribe
  // their keyboard handlers on every Shell render (#675)
  const ui = useMemo<UiApi>(
    () => ({
      route,
      go,
      selected,
      select: (id: string | null) => startRoute(() => setSelected(id)),
      openPalette,
      shipFilter,
      setShipFilter,
      excSel,
      setExcSel,
      radarSel,
      setRadarSel,
      newShipment,
      lesson,
      openLesson,
      openTour,
    }),
    [route, go, selected, openPalette, shipFilter, excSel, radarSel, newShipment, lesson, openLesson, openTour],
  );

  return (
    <UiCtx.Provider value={ui}>
      <PathCtx.Provider value={path}>
      <div className="flex h-full">
        <NavRail
          teamKind={k.teamKind}
          apps={menu.rail}
          route={route}
          go={go}
          onHelp={showHelp}
          myOpen={myOpen}
          handoversNew={handoversNew}
          radarN={radarN}
          radarCrit={radarCrit}
          plansWaiting={plansWaiting}
          evoPending={evoPending}
          evoAutonomous={evoAutonomous}
          stagePending={stagePending}
          openCount={openCount}
          breached={breached}
        />

        <div className="flex min-w-0 flex-1 flex-col" style={k.branch ? { boxShadow: `inset 0 3px 0 ${k.branch.colour}` } : undefined}>
          <TopBar
            teamKind={k.teamKind}
            onPracticeKind={actions.setPracticeKind}
            route={route}
            go={go}
            demo={demo}
            workspace={k.workspace}
            status={k.status}
            pendingWrites={k.pendingWrites}
            signOut={k.signOut}
            signOutTitle={`Signed in as ${k.nameOf(k.me)}`}
            onPalette={openPalette}
            onWorkspace={onWorkspace}
            onDemo={onDemo}
            onOpenPlan={onOpenPlan}
          />
          <PreviewBanner />
          {k.branch && (
            <Later>
              <BranchBar />
            </Later>
          )}
          {pastAt !== null && (
            <Later>
              <PastBar />
            </Later>
          )}
          {k.status === "ready" && (
            <Later>
              <ActingAloneBanner go={go} />
            </Later>
          )}
          {k.status === "ready" && (
            <Later>
              <AgentRuns />
            </Later>
          )}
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
              {practiceShipperNote}
            </div>
          )}
          {hasFeeds && (
            <Later>
              <StaleNote route={route} onOpen={() => void import("./openStage").then((m) => m.openStageWith(go, "intake", [], "feeds"))} />
            </Later>
          )}
          <OffMenuNote menu={menu} route={route} />
          <div className="flex min-h-0 flex-1">
            <main data-route={route} className={cx("min-w-0 flex-1", routePending && "opacity-70 transition-opacity")} aria-busy={routePending}>
              <Loading shape={SHAPE[route] ?? "list"}>
                {/* a new screen rises into place (#1073); inside the boundary, so it does when its file arrives */}
                <div key={welcoming ? "welcome" : route} className="h-full animate-rise">
                {k.status === "connecting" ? (
                  <Waiting
                    size="lg"
                    slow="A team with a long history takes longer to read the first time. It is still coming in."
                  >
                    {knowsTeam() ? "Connecting to the shared store…" : "Opening 4PL OS…"}
                  </Waiting>
                ) : welcoming ? (
                  <Welcome onTour={demo ? undefined : onDemo} onClose={closeWelcome} />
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
                ) : route === "processes" ? (
                  <Processes />
                ) : route === "home" ? (
                  <PathHome />
                ) : (
                  <Future route={route} />
                )}
                </div>
              </Loading>
            </main>
            {selected && k.shipments.get(selected) && (
              <div className="drawer-slot contents">
                <Later>
                  <Detail id={selected} onClose={() => setSelected(null)} />
                </Later>
              </div>
            )}
          </div>
        </div>
      </div>
      {door && (
        <Later>
          <Doors id={door} />
        </Later>
      )}
      {palette && (
        <Later>
          <Palette onClose={closePalette} onAsk={onAsk} onOpenPage={onOpenPage} onMeaning={onMeaning} onWelcome={onWelcome} />
        </Later>
      )}
      {asking != null && (
        <Later>
          <Ask key={askedPageId ?? asking} initial={asking} initialPageId={askedPageId} onClose={() => { setAsking(null); setAskedPageId(null); }} />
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
      {help && <Help onClose={closeHelp} />}
      {controlRoom && (
        <Later>
          <ControlRoom onClose={closeControlRoom} />
        </Later>
      )}
      </PathCtx.Provider>
    </UiCtx.Provider>
  );
}


/** The app rail. Memoised on the route and the badge counts, so it redraws only when one of
 *  those changes, not on every clock tick or selection click (#675). */
const NavRail = memo(function NavRail({
  teamKind,
  apps,
  route,
  go,
  onHelp,
  myOpen,
  handoversNew,
  radarN,
  radarCrit,
  plansWaiting,
  evoPending,
  evoAutonomous,
  stagePending,
  openCount,
  breached,
}: {
  teamKind: TeamKind;
  apps: readonly AppId[] | null;
  route: Route;
  go: (r: Route) => void;
  onHelp: () => void;
  myOpen: number;
  handoversNew: number;
  radarN: number;
  radarCrit: boolean;
  plansWaiting: number;
  evoPending: number;
  evoAutonomous: boolean;
  stagePending: number;
  openCount: number;
  breached: number;
}) {
  // the mark behind the open app slides to the next one (#1073)
  const rail = useRef<HTMLElement>(null);
  const [mark, setMark] = useState<{ top: number; height: number } | null>(null);
  useLayoutEffect(() => {
    const at = rail.current?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!at) return setMark(null); // the Academy, or an app outside this path
    const place = () => setMark((m) => (m && m.top === at.offsetTop && m.height === at.offsetHeight ? m : { top: at.offsetTop, height: at.offsetHeight }));
    place();
    // labels re-wrap when the font arrives, which moves every button below
    const watch = new ResizeObserver(place);
    for (const b of rail.current!.querySelectorAll("button")) watch.observe(b);
    return () => watch.disconnect();
  }, [route, apps, teamKind]);
  return (
    <nav
      ref={rail}
      className="relative flex w-[64px] shrink-0 flex-col items-stretch overflow-y-auto bg-rail py-2 text-railink sm:w-[76px]"
      style={{ scrollbarWidth: "none" }}
      aria-label="Apps"
    >
      {mark && (
        <span
          aria-hidden="true"
          className="absolute inset-x-1.5 top-0 rounded-card bg-[#2a2d32] transition-[transform,height] duration-base ease-move before:absolute before:inset-y-2.5 before:left-0 before:w-[2px] before:rounded-full before:bg-white"
          style={{ transform: `translateY(${mark.top}px)`, height: mark.height }}
        />
      )}
      <div className="mb-3 px-2 pt-1 text-center">
        <div className="mono text-[13px] font-semibold tracking-tight text-white">
          4PL
        </div>
        <div className="text-[10px] text-[#8b8a85]">OS</div>
      </div>
      {(apps ? apps.flatMap((a) => (a === "home" ? [HOME_NAV] : NAV.filter((n) => n.r === a))) : NAV).filter((n) => n === HOME_NAV || shown(teamKind, n.r)).map((n) => (
        <button
          key={n.r}
          onClick={() => go(n.r)}
          aria-current={route === n.r ? "page" : undefined}
          title={
            n.slice
              ? `${n.label} — arrives in slice ${n.slice}`
              : `${n.label} (g ${n.key})`
          }
          className={cx(
            "relative mx-1.5 mb-0.5 flex flex-col items-center gap-1 rounded-[5px] shrink-0 py-1.5 text-[10.5px]",
            route === n.r
              ? "text-white"
              : "hover:bg-[#202327] hover:text-white",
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
                "tnum absolute right-1.5 top-1 rounded-[3px] px-1 text-[10px] font-semibold",
                handoversNew ? "bg-amber text-bg" : "bg-[#3a3d42] text-white",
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
                "tnum absolute right-1.5 top-1 rounded-[3px] px-1 text-[10px] font-semibold",
                radarCrit ? "bg-red text-bg" : "bg-[#3a3d42] text-white",
              )}
            >
              {radarN}
            </span>
          )}
          {/* with the ops room out of the bar, its waiting plans show on Home, which lists them (#1406) */}
          {plansWaiting > 0 && (n.r === "ops" || (n.r === "home" && !!apps && !apps.includes("ops"))) && (
            <span className="tnum absolute right-1.5 top-1 rounded-[3px] bg-ai px-1 text-[10px] font-semibold text-bg">
              {plansWaiting}
            </span>
          )}
          {n.r === "evolution" && evoPending > 0 && (
            <span className="tnum absolute right-1.5 top-1 rounded-[3px] bg-ai px-1 text-[10px] font-semibold text-bg">
              {evoPending}
            </span>
          )}
          {n.r === "evolution" && evoAutonomous && (
            <span
              className="absolute left-2 top-1.5 h-1.5 w-1.5 animate-pulse rounded-full bg-ai"
              title="Autonomous evolution is on"
            />
          )}
          {n.r === "intake" && stagePending > 0 && (
            <span className="tnum absolute right-1.5 top-1 rounded-[3px] bg-ai px-1 text-[10px] font-semibold text-bg">
              {stagePending}
            </span>
          )}
          {n.r === "exceptions" && openCount > 0 && (
            <span
              className={cx(
                "tnum absolute right-1.5 top-1 rounded-[3px] px-1 text-[10px] font-semibold",
                breached ? "bg-red text-bg" : "bg-[#3a3d42] text-white",
              )}
            >
              {openCount}
            </span>
          )}
        </button>
      ))}
      <div className="mt-auto px-2 pb-1 text-center">
        <button
          onClick={onHelp}
          className="text-[10.5px] text-[#8b8a85] hover:text-white"
          title="Keyboard shortcuts (?)"
        >
          Keys ?
        </button>
      </div>
    </nav>
  );
});


/** The top bar: search, workspace switch and status. Memoised like the rail; the chips inside
 *  it read the kernel themselves and still update when their own data does (#675). */
const TopBar = memo(function TopBar({
  teamKind,
  onPracticeKind,
  route,
  go,
  demo,
  workspace,
  status,
  pendingWrites,
  signOut,
  signOutTitle,
  onPalette,
  onWorkspace,
  onDemo,
  onOpenPlan,
}: {
  teamKind: TeamKind;
  onPracticeKind: (k: TeamKind) => void;
  route: Route;
  go: (r: Route) => void;
  demo: boolean;
  workspace: "live" | "sandbox";
  status: "connecting" | "ready" | "error";
  pendingWrites: number;
  signOut?: () => Promise<void>;
  signOutTitle: string;
  onPalette: () => void;
  onWorkspace: (w: "live" | "sandbox") => void;
  onDemo: () => void;
  onOpenPlan: (id: string) => void;
}) {
  return (
    <header className="relative flex min-h-11 shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-line bg-panel px-3 py-1.5">
      <button
        onClick={onPalette}
        className="flex h-7 min-w-0 flex-[1_1_170px] items-center gap-2 rounded-[4px] border border-line bg-raise px-2.5 text-left text-muted hover:border-faint md:max-w-[460px]"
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
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1.5 whitespace-nowrap text-[12px] sm:gap-x-2 md:ml-auto xl:gap-x-3">
        <div
          className="flex h-7 shrink-0 items-center overflow-hidden rounded-[4px] border border-line text-[12.5px]"
          role="group"
          aria-label="Workspace"
        >
          {(["live", "sandbox"] as const).map((w) => (
            <button
              key={w}
              onClick={() => onWorkspace(w)}
              aria-pressed={workspace === w}
              title={
                w === "live"
                  ? "Live: your real shipments. The simulator is off and nothing simulated is shown."
                  : "Sandbox: simulated shipments for practice and demos. Kept apart from live work."
              }
              className={cx(
                "flex h-full items-center gap-1.5 px-2.5",
                workspace === w
                  ? w === "live"
                    ? "bg-okbg font-semibold text-ok"
                    : "bg-amberbg font-semibold text-amber"
                  : "text-muted hover:bg-hover",
              )}
            >
              {workspace === w && (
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
        {workspace === "sandbox" && (
          <select
            aria-label="Practise as"
            value={teamKind}
            onChange={(e) => onPracticeKind(e.target.value === "shipper" ? "shipper" : "4pl")}
            className="h-7 shrink-0 rounded-[4px] border border-line bg-raise px-1.5 text-[12.5px]"
            title="Practise the sandbox as a 4PL running freight for clients, or as a shipper buying freight for itself (#494). Simulated either way."
          >
            <option value="4pl">Practise as a 4PL</option>
            <option value="shipper">Practise as a shipper</option>
          </select>
        )}
        {!demo && status === "ready" && workspace === "sandbox" && (
          <button
            onClick={onDemo}
            className="h-7 rounded-[4px] bg-aibg px-2.5 text-[12.5px] font-medium text-ai hover:opacity-90"
            title="Tours through every part of the OS, starting with a ten-step story"
          >
            Guided demo
          </button>
        )}
        {status === "ready" && <PathSwitch onManage={() => go("home")} />}
        {status === "ready" && (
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
        {status === "ready" && (
          <Later>
            <TimeControl />
          </Later>
        )}
        {status === "ready" && (
          <Later>
            <BranchControl />
          </Later>
        )}
        {status === "ready" && <ActingAloneChip go={go} />}
        <RolePreviewChip />
        {pendingWrites > 0 && (
          <span className="tnum text-muted">
            Saving {pendingWrites}…
          </span>
        )}
        <SyncBadge />
        <InboxBell onOpenPlan={onOpenPlan} />
        <LookSwitch />
        {signOut && (
          <button
            onClick={() => void signOut()}
            className="text-muted hover:text-ink"
            title={signOutTitle}
          >
            Sign out
          </button>
        )}
      </div>
    </header>
  );
});

// A preview deployment (scripts/mark-preview.mjs) says so on every screen: it is not the published artifact.
/** Shown on previews of pull requests (scripts/mark-preview.mjs), never in the artifact or on the live site. It says
 *  what this build actually does: where data is kept and whether Claude is connected. */
const PreviewBanner = memo(function PreviewBanner() {
  const k = useKernelData();
  const [ai, setAi] = useState<boolean | null>(null);
  const d = (window as { __DEPLOY?: { label?: string; commit?: string } })
    .__DEPLOY;
  const main = d?.label === "main"; // the live site: a visitor can do nothing with which build it is (#2164)
  useEffect(() => {
    if (!d?.label || main || k.status === "connecting") return;
    let live = true;
    getSample().then(
      (s) => live && setAi(!!s),
      () => live && setAi(false),
    );
    return () => {
      live = false;
    };
  }, [d?.label, main, k.status]);
  if (!d?.label || main) return null;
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
      Preview of {d.label}
      {d.commit ? ` at ${d.commit}` : ""}, for review only. Not the published artifact: {where}
      {claude ? `, ${claude}` : ""}, and the sandbox is simulated.
    </div>
  );
});

const SyncBadge = memo(function SyncBadge() {
  const k = useKernelData();
  if (k.status === "connecting")
    return (
      <span className="flex items-center gap-1.5 text-muted">
        <Spin />
        Connecting…
      </span>
    );
  if (k.mode === "local")
    return (
      <span
        className="flex items-center gap-1.5 text-amber"
        title={COPY_NOTE}
      >
        <span className="h-2 w-2 shrink-0 rounded-full bg-amber" />
        <span className="max-xl:sr-only">{COPY_BADGE}</span>
        {inPractice && (
          <a href={signInUrl()} className="font-medium text-ai hover:underline">
            Sign in
          </a>
        )}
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
});

const Help = memo(function Help({ onClose }: { onClose: () => void }) {
  const dialog = useDialog(onClose); // focus stays inside, Escape closes, focus returns (#347)
  const rows: [string, string][] = [
    ["⌘K or /", "Find anything, run a command"],
    [
      "g t · g m · g s · g e · g o · g a · g w · g r · g f · g p · g c · g u · g y · g v · g i · g n · g d",
      "Go to Tower, My work, Shipments, Exceptions, Orders, Audit, Globe (w), Radar, Twin (f), Ops room (p), Processes (c), Client updates (u), Analytics (y), Evolution (v), Intake, Network, Sim & data",
    ],
    ["g h", "Go to your path’s home"],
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
        className="w-[min(520px,92vw)] rounded-[6px] border border-line bg-raise p-4 shadow-float focus:outline-none"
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
});
