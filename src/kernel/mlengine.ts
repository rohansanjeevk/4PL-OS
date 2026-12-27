// The ML bench's training seam (#935). A journey builds a plain table of numbers and hands it here; what comes back is
// a scored model. Today it trains in the page's background worker with open-source libraries (work/mlforest.ts, mlets.ts, mlseries.ts, mliforest.ts). A
// Python job (FLAML or StatsForecast, #940) can take its place behind the same interface without the screens changing.
import { runTask } from './workers';
import type { RiskFit, RiskJob } from './work/mlforest';
import type { VolumeFit } from './work/mlets';
import type { UnusualFit } from './work/mliforest';
import type { SeriesFit, SeriesJob } from './work/mlseries';

export interface MlEngine {
  id: string;
  /** said on the result: what trained it and where */
  label: string;
  risk(job: RiskJob): Promise<RiskFit>;
  volumeLabel: string;
  /** shipments a week, oldest first, complete weeks only */
  volume(y: number[]): Promise<VolumeFit>;
  /** weekly series that may have gaps: rates, shares on time. Trained by the same model as the volume */
  series(jobs: SeriesJob[]): Promise<SeriesFit[]>;
  unusualLabel: string;
  /** rows measured from their peers, so 0 is ordinary */
  unusual(x: number[][], seed: number): Promise<UnusualFit>;
}
export const pageEngine: MlEngine = {
  id: 'page',
  label: 'Random forest (ml-random-forest), trained in this browser',
  risk: (job) => runTask('mlRisk', job),
  volumeLabel: 'Automatic exponential smoothing (AutoETS, augurs), run in this browser',
  volume: (y) => runTask('mlVolume', y),
  series: (jobs) => runTask('mlSeries', jobs),
  unusualLabel: 'Isolation forest (ml-isolation-forest), run in this browser',
  unusual: (x, seed) => runTask('mlUnusual', x, seed),
};
/** The engine in use. */
export const mlEngine = (): MlEngine => pageEngine;
