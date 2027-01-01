import { ok, done } from './_ok';
import { noRoutesNote } from '../../src/ui/quoteRequestText';

ok('clients are asked to contact their logistics team, not use its menu', /Ask your logistics team/.test(noRoutesNote('client')) && !/Network|Master data/.test(noRoutesNote('client')));
ok('the team keeps the route setup menu', /Network → Master data → Lanes/.test(noRoutesNote('team')));
done();
