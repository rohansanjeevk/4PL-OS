// Screens that load on demand (#309). The artifact is a folder of files, and each screen below is its own file,
// fetched the first time someone opens it, so the first screen does not wait for the 3D views, the workbench or
// the twins. Overview and Shipments stay in the first file: they are where people land.
// A new top-level screen goes here, not as a static import in Shell.tsx.
import { reportError } from '@/kernel/errorreport';
import { Component, lazy, Suspense, type ComponentType, type ErrorInfo, type ReactNode } from 'react';
import { WelcomeSoon } from './WelcomeHead';
import { Btn, Waiting } from './bits';
import { Skeleton, type Shape } from './Skeleton';

/** For a screen whose file did not arrive, what makes its next showing ask for it again (#2205): React's `lazy` keeps a failure. */
const askAgain = new WeakMap<object, () => void>();
const on = <T extends Record<string, unknown>, K extends keyof T>(load: () => Promise<T>, name: K) => {
  const fresh = (): ComponentType<any> =>
    lazy(async () => {
      try {
        return { default: (await load())[name] as ComponentType<any> };
      } catch (e) {
        // only when the person asks: a new one made here would be shown, and fail, without end
        if (e instanceof Object) askAgain.set(e, () => void (Screen = fresh()));
        throw e;
      }
    });
  let Screen = fresh();
  return (p: any) => <Screen {...p} />;
};

export const Exceptions = on(() => import('./Exceptions'), 'Exceptions');
export const Globe = on(() => import('./Globe'), 'Globe');
export const Radar = on(() => import('./Radar'), 'Radar');
export const Twin = on(() => import('./Twin'), 'Twin');
export const MyWork = on(() => import('./MyWork'), 'MyWork');
export const Ops = on(() => import('./Ops'), 'Ops');
// Ops room → Practice year (#1377): a made-up company run four ways, loaded only when the tab is opened
export const PracticeYear = on(() => import('./PracticeYear'), 'PracticeYear');
export const Evolution = on(() => import('./Evolution'), 'Evolution');
export const ClientView = on(() => import('./ClientView'), 'ClientView');
export const Analytics = on(() => import('./Analytics'), 'Analytics');
export const Audit = on(() => import('./Audit'), 'Audit');
export const Orders = on(() => import('./Orders'), 'Orders');
export const Intake = on(() => import('./Intake'), 'Intake');
export const Network = on(() => import('./Network'), 'Network');
export const SimData = on(() => import('./SimData'), 'SimData');
export const Future = on(() => import('./Future'), 'Future');
// Network → Map (#845): the live map; it shares MapLibre and the basemap with the lanes map
export const LiveMap = on(() => import('./LiveMap'), 'LiveMap');
// Network → Lanes map (#316): MapLibre and its basemap arrive only when the tab is opened
export const LaneMap = on(() => import('./LaneMap'), 'LaneMap');
// Search by meaning (#315): opened from the command palette; the sentence model loads only when asked for
export const MeaningSearch = on(() => import('./MeaningSearch'), 'MeaningSearch');
// Opened by a click, never on landing (#332): the shipment drawer (and the panels inside it), the guided demo
// and its tours, Ask the OS and the new-shipment form. The command palette too (#675 slice 6): it opens
// on a keypress, so its file can arrive then instead of with the first screen.
export const Palette = on(() => import('./Palette'), 'Palette');
// Overview extras (#675 slice 6): setup, briefing, stock-at-risk and the SLA budget panel load after
// the Overview itself, so the landing screen paints without them.
// The arrivals river and the deliveries it filters (#1074), in one file of their own.
export const TowerPicture = on(() => import('./TowerPicture'), 'TowerPicture');
export const ArrivalsList = on(() => import('./ArrivalsRiver'), 'ArrivalsList');
export const LiveSetup = on(() => import('./Setup'), 'LiveSetup');
export const Briefing = on(() => import('./Briefing'), 'Briefing');
export const StockPanel = on(() => import('./Stock'), 'StockPanel');
export const SlaBudgetPanel = on(() => import('./SlaBudget'), 'SlaBudgetPanel');
// The welcome (#1073): what an empty sandbox opens on, and the command palette's "Show the welcome"
const WelcomeDoors = on(() => import('./Welcome'), 'Welcome');
/** Its headline is there at once; the doors follow (#1624). */
export const Welcome = (p: { onTour?: () => void; onClose: () => void }) => (
  <Suspense fallback={<WelcomeSoon />}>
    <WelcomeDoors {...p} />
  </Suspense>
);
export const Doors = on(() => import('./Doors'), 'Doors'); // carries out what the welcome offers (#1624)
export const Detail = on(() => import('./Detail'), 'Detail');
export const Demo = on(() => import('./Demo'), 'Demo');
// The Academy (#542): its screen, and the lesson bar shown across screens while a lesson is open
export const Academy = on(() => import('./Academy'), 'Academy');
// The Processes hub (#728): one card per end-to-end process, its stages with live status, and its Academy track
// The agents at work while the app is open (#1181): draws nothing
export const AgentRuns = on(() => import('./AgentRuns'), 'AgentRuns');
export const Processes = on(() => import('./Processes'), 'Processes');
// The control room (#835): the control tower as a wall display, opened from the Tower or the command palette
export const ControlRoom = on(() => import('./ControlRoom'), 'ControlRoom');
export const LessonBar = on(() => import('./LessonBar'), 'LessonBar');
export const Ask = on(() => import('./Ask'), 'Ask');
export const NewShipment = on(() => import('./NewShipment'), 'NewShipment');
// Master data → Import from Excel (#371): the spreadsheet importer (and SheetJS) load only when it is opened
export const SheetImport = on(() => import('./SheetImport'), 'SheetImport');
// Freight audit → Check your invoices (#486): a prospect's invoices audited in the page, nothing stored
// electronic trade documents (#1035): the bill record on a shipment, and the arrivals still waiting for a surrendered bill
export const ETradeDocs = on(() => import('./ETradeDocs'), 'ETradeDocs');
// imports whose customs papers are missing or disagree (#1186)
export const CustomsReady = on(() => import('./CustomsReady'), 'CustomsReady');
export const BillsAtArrival = on(() => import('./BillsAtArrival'), 'BillsAtArrival');
export const ProspectAudit = on(() => import('./ProspectDesk'), 'ProspectDesk'); // the invoice audit, and the late warnings on a company's past (#1405)
// Analytics → Demand planning (#712): sales history, the statistical forecast, overrides and the consensus plan
export const DemandPlanning = on(() => import('./DemandPlanning'), 'DemandPlanning');
// Analytics → Supply planning (#713): the supply plan, unconstrained and constrained, gaps and options, supplier commitments
export const SupplyPlanning = on(() => import('./SupplyPlanning'), 'SupplyPlanning');
// Analytics → Plan in money (#716): the plan's revenue, cost and margin against the freight budget, internal only
export const PlanMoney = on(() => import('./PlanMoney'), 'PlanMoney');
// Analytics → Your apps (#1388): small apps the team adds, run in the sandbox and drawn by the host
export const YourApps = on(() => import('./apps/YourApps'), 'YourApps');
// Analytics → ML bench (#935): guided predictions a person trains on the team's own history
export const MlBench = on(() => import('./MlBench'), 'MlBench');
// Freight audit → Recoveries (#566): the recovery ledger, chases, the gainshare statement and the value view
// Freight audit → EU carbon (#1034): ETS and FuelEU surcharges against the contract and an estimate
// Freight audit → Finance desk (#1183): what Finance proposes per invoice, and disputes followed to the credit note
export const FinanceDesk = on(() => import('./FinanceDesk'), 'FinanceDesk');
export const EuCarbon = on(() => import('./EuCarbon'), 'EuCarbon');
export const Recoveries = on(() => import('./Recoveries'), 'Recoveries');

// Network → Supplier risk (#419): the supplier map beyond tier 1 and what a disruption puts at risk
export const SupplierRisk = on(() => import('./SupplierRisk'), 'SupplierRisk');
// Sim & data → Data sharing (#545): consent per use and the preview of what would be shared
export const DataSharing = on(() => import('./DataSharing'), 'DataSharing');
// Feed health (#1205): under the list of sources, and the note on a screen resting on a feed with a problem
export const FeedHealth = on(() => import('./FeedHealth'), 'FeedHealth');
export const StaleNote = on(() => import('./StaleNote'), 'StaleNote');
// The time machine (#1379): the top-bar control and the bar shown while looking at an earlier day, loaded on demand
export const TimeControl = on(() => import('./TimeMachine'), 'TimeControl');
export const PastBar = on(() => import('./TimeMachine'), 'PastBar');
// Branches (#1380): the top-bar control and the bar shown while working in a branch, loaded on demand
export const BranchControl = on(() => import('./Branches'), 'BranchControl');
export const BranchBar = on(() => import('./Branches'), 'BranchBar');
// Sim & data → Practice readers (#1287): the offline sample readers, loaded only when opened
export const PracticeReaders = on(() => import('./PracticeReaders'), 'PracticeReaders');
// The banner after an admin changes what may go ahead alone (#247, #1459)
export const ActingAloneBanner = on(() => import('./ActingAloneBanner'), 'ActingAloneBanner');
// Sim & data → Outside agents (#1389): signed mandates and a practice deal, loaded only when opened
export const OutsideAgents = on(() => import('./OutsideAgents'), 'OutsideAgents');
// Sim & data → Security and privacy (#487): the security pack and AI off per client
export const SecurityPrivacy = on(() => import('./SecurityPrivacy'), 'SecurityPrivacy');
// The alerts inbox (#378): opened from the bell in the header of the standalone app
export const Inbox = on(() => import('./Inbox'), 'Inbox');
// A path's home (#729): what needs the person now for their job, the path's apps, tracks and processes
export const PathHome = on(() => import('./PathHome'), 'PathHome');
// What a client user sees after signing in (#12); the team never opens it
export const ClientPortal = on(() => import('./ClientPortal'), 'ClientPortal');

/**
 * A screen's file that did not arrive (#452). The standalone site is redeployed often; a page opened before a
 * deploy asks for files whose names have since changed, and the host answers with the app's page instead of a
 * script. Without this, React drops the whole app and leaves a blank page.
 */
export function isLoadFailure(e: unknown): boolean {
  const m = String((e as { message?: unknown } | null)?.message ?? e);
  return /dynamically imported module|Importing a module script failed|error loading dynamically|Failed to load module script|Loading chunk|preload CSS/i.test(m);
}

/** Catches a screen that failed to load or stopped with an error, so the rest of the app stays usable. */
export class ScreenBoundary extends Component<{ children: ReactNode; compact?: boolean }, { error: unknown }> {
  state: { error: unknown } = { error: null };
  static getDerivedStateFromError(error: unknown) {
    return { error };
  }
  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.warn('Screen stopped:', error, info.componentStack?.slice(0, 500));
    reportError('render', error); // counted for the uptime record (#488); nothing is sent in the artifact
  }
  // moving to another screen tries again
  private reset = () => {
    const { error } = this.state;
    if (!error) return;
    if (error instanceof Object) askAgain.get(error)?.();
    this.setState({ error: null });
  };
  componentDidMount() {
    window.addEventListener('hashchange', this.reset);
  }
  componentWillUnmount() {
    window.removeEventListener('hashchange', this.reset);
  }
  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const load = isLoadFailure(error);
    // a part loaded inside a screen keeps its failure, so only a reload helps it
    const again = load && error instanceof Object && askAgain.has(error);
    return (
      <div role="alert" data-testid="screen-failed" className={this.props.compact ? 'm-3 rounded-[4px] border border-line bg-raise p-3 text-[12.5px]' : 'p-6 text-[13px]'}>
        <div className="font-semibold">{load ? 'This screen could not load.' : 'This screen stopped with an error.'}</div>
        <div className="mt-1 text-muted">
          {load ? `The connection may have dropped, or the app was updated since this page was opened. ${again ? 'Try again first. If that does not help, reload' : 'Reload'} to get the current version.` : String((error as { message?: unknown })?.message ?? error).slice(0, 300)}
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          {again && (
            <Btn kind="solid" onClick={this.reset}>
              Try again
            </Btn>
          )}
          <Btn kind="line" onClick={() => location.reload()}>
            Reload
          </Btn>
        </div>
      </div>
    );
  }
}

/** For the moment a screen's file is on its way: the outline of what is coming. */
export function Loading({ children, shape }: { children: ReactNode; shape?: Shape }) {
  return (
    <ScreenBoundary>
      <Suspense fallback={shape ? <Skeleton shape={shape} /> : <Waiting className="p-6">Loading…</Waiting>}>{children}</Suspense>
    </ScreenBoundary>
  );
}

/** For a drawer or dialog: shows nothing for the moment its file is on its way, so the page does not jump. */
export function Later({ children }: { children: ReactNode }) {
  return (
    <ScreenBoundary compact>
      <Suspense fallback={null}>{children}</Suspense>
    </ScreenBoundary>
  );
}
