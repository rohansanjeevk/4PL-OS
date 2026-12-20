// Small building blocks for the steps of the Control tower, Road operations and Ocean and air tracks (#543, part A).
import type { LessonCtx, LessonStep, Txt } from '../academy';
import type { KernelEvent } from '../types';

/** "Open this screen" from the bar on the left: passes once the learner is on it. */
export const openScreen = (id: string, route: string, label: string, done?: Txt): LessonStep => ({
  id,
  do: `Open the ${label} screen.`,
  hint: `The dark bar on the left lists the screens. Click “${label}”.`,
  show: { target: `sel:nav[aria-label="Apps"] button[title^="${label}"]` },
  check: (c) => c.ui.route === route,
  done,
});

/** "Open your practice shipment": passes once its panel is open. */
export const openShipment = (id = 'open-it', done?: Txt): LessonStep => ({
  id,
  do: (f) => `Open your practice shipment ${f.ref}.`,
  hint: (f) => `Go to Shipments, type ${f.ref} into the box that says “Filter by ref…” and click the row. Or press Ctrl K (⌘K on a Mac) anywhere and type the reference.`,
  show: { route: 'shipments', target: 'Filter shipments', open: 'shipment' },
  check: (c) => c.ui.selected === c.facts.shipmentId,
  done,
});

/** An event of this type by the learner since the lesson began, matching `extra`. */
export const did = (c: LessonCtx, type: string, extra?: (e: KernelEvent & Record<string, unknown>) => boolean) =>
  c.since.some((e) => e.type === type && e.actor === c.me && (!extra || extra(e as KernelEvent & Record<string, unknown>)));

/** The case's choices, stored in its facts as "a|b|c". */
export const pick = (key: string) => (f: Record<string, string | number>) => String(f[key] ?? '').split('|').filter(Boolean);
