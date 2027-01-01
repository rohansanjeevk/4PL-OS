import { ok, done } from './_ok';
import { exceptionShape, milestoneShape } from '../../src/ui/journeyshapes';

ok('overdue unreported steps are triangles; expected and reported steps are circles', milestoneShape(false, true) === 'triangle' && milestoneShape(false, false) === 'circle' && milestoneShape(true, true) === 'circle');
ok('critical, high and medium exceptions have distinct urgent shapes', exceptionShape(['critical']) === 'diamond' && exceptionShape(['high']) === 'triangle' && exceptionShape(['medium']) === 'circle' && exceptionShape(['low']) === 'circle');
ok('an exception cluster uses its most urgent shape regardless of order', exceptionShape(['medium', 'high']) === 'triangle' && exceptionShape(['high', 'critical', 'medium']) === 'diamond' && exceptionShape(['medium', 'critical', 'high']) === 'diamond');
done();
