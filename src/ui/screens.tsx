// Screens that load on demand (#309). The artifact is a folder of files, and each screen below is its own file,
// fetched the first time someone opens it, so the first screen does not wait for the 3D views, the workbench or
// the twins. Overview and Shipments stay in the first file: they are where people land.
// A new top-level screen goes here, not as a static import in Shell.tsx.
import { lazy, Suspense, type ComponentType, type ReactNode } from 'react';

const on = <T extends Record<string, unknown>, K extends keyof T>(load: () => Promise<T>, name: K) =>
  lazy(async () => ({ default: (await load())[name] as ComponentType<any> }));

export const Exceptions = on(() => import('./Exceptions'), 'Exceptions');
export const Globe = on(() => import('./Globe'), 'Globe');
export const Radar = on(() => import('./Radar'), 'Radar');
export const Twin = on(() => import('./Twin'), 'Twin');
export const MyWork = on(() => import('./MyWork'), 'MyWork');
export const Ops = on(() => import('./Ops'), 'Ops');
export const Evolution = on(() => import('./Evolution'), 'Evolution');
export const ClientView = on(() => import('./ClientView'), 'ClientView');
export const Analytics = on(() => import('./Analytics'), 'Analytics');
export const Audit = on(() => import('./Audit'), 'Audit');
export const Orders = on(() => import('./Orders'), 'Orders');
export const Intake = on(() => import('./Intake'), 'Intake');
export const Network = on(() => import('./Network'), 'Network');
export const SimData = on(() => import('./SimData'), 'SimData');
export const Future = on(() => import('./Future'), 'Future');
// Network → Lanes map (#316): MapLibre and its basemap arrive only when the tab is opened
export const LaneMap = on(() => import('./LaneMap'), 'LaneMap');
// Search by meaning (#315): opened from the command palette; the sentence model loads only when asked for
export const MeaningSearch = on(() => import('./MeaningSearch'), 'MeaningSearch');
// Opened by a click, never on landing (#332): the shipment drawer (and the panels inside it), the guided demo
// and its tours, Ask the OS and the new-shipment form. The command palette stays in the first file.
export const Detail = on(() => import('./Detail'), 'Detail');
export const Demo = on(() => import('./Demo'), 'Demo');
export const Ask = on(() => import('./Ask'), 'Ask');
export const NewShipment = on(() => import('./NewShipment'), 'NewShipment');
// Master data → Import from Excel (#371): the spreadsheet importer (and SheetJS) load only when it is opened
export const SheetImport = on(() => import('./SheetImport'), 'SheetImport');

// Network → Supplier risk (#419): the supplier map beyond tier 1 and what a disruption puts at risk
export const SupplierRisk = on(() => import('./SupplierRisk'), 'SupplierRisk');
// The alerts inbox (#378): opened from the bell in the header of the standalone app
export const Inbox = on(() => import('./Inbox'), 'Inbox');
/** Shown for the moment a screen's file is on its way. */
export function Loading({ children }: { children: ReactNode }) {
  return <Suspense fallback={<div className="p-6 text-muted">Loading…</div>}>{children}</Suspense>;
}

/** For a drawer or dialog: shows nothing for the moment its file is on its way, so the page does not jump. */
export function Later({ children }: { children: ReactNode }) {
  return <Suspense fallback={null}>{children}</Suspense>;
}
