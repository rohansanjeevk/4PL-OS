// The ML bench's training seam (#935). A journey builds a plain table of numbers and hands it here; what comes back is
// a scored model. Today it trains in the page's background worker with open-source libraries (work/mlforest.ts, work/mlets.ts). A
// Python job (FLAML or StatsForecast, #940) can take its place behind the same interface without the screens changing.
import { runTask } from './workers';
import type { RiskFit, RiskJob } from './work/mlforest';
import type { VolumeFit } from './work/mlets';

export interface MlEngine {
  id: string;
  /** said on the result: what trained it and where */
  label: string;
  risk(job: RiskJob): Promise<RiskFit>;
  volumeLabel: string;
  /** shipments a week, oldest first, complete weeks only */
  volume(y: number[]): Promise<VolumeFit>;
}
export const pageEngine: MlEngine = {
  id: 'page',
  label: 'Random forest (ml-random-forest), trained in this browser',
  risk: (job) => runTask('mlRisk', job),
  volumeLabel: 'Automatic exponential smoothing (AutoETS, augurs), run in this browser',
  volume: (y) => runTask('mlVolume', y),
};
/** The engine in use. */
export const mlEngine = (): MlEngine => pageEngine;
