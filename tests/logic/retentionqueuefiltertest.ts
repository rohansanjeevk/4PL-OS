// The retention kinds queue filter (#2000): changed and at-the-default partition the list, as do
// a year or more and under a year; exactly 365 days is a year or more, never under a year.
import { ok, done } from './_ok';
import { filterRetentionKinds, type Kind, type RetentionQueue } from '../../src/kernel/privacy';

const row = (kind: Kind, days: number) => ({ kind, days });
// defaults: driverPhone 90, signature 365, location 90, photo 365, sensorReadings 365
const rows = [row('driverPhone', 90), row('signature', 730), row('location', 30), row('photo', 365), row('sensorReadings', 180)];
const names = (q: RetentionQueue) => filterRetentionKinds(rows, q).map((r) => r.kind).join(',');

ok('all kinds shows every row in the order given', names('all') === 'driverPhone,signature,location,photo,sensorReadings');
ok('changed from default is days away from the default', names('changed') === 'signature,location,sensorReadings');
ok('at the default is days equal to the default', names('default') === 'driverPhone,photo');
ok('a year or more is 365 days and over, exactly 365 included', names('year') === 'signature,photo');
ok('under a year is under 365 days', names('under-year') === 'driverPhone,location,sensorReadings');
ok('changed and at-the-default partition the list', filterRetentionKinds(rows, 'changed').length + filterRetentionKinds(rows, 'default').length === rows.length);
ok('a year or more and under a year partition the list', filterRetentionKinds(rows, 'year').length + filterRetentionKinds(rows, 'under-year').length === rows.length);
ok('an empty list stays empty in every queue', (['changed', 'default', 'year', 'under-year', 'all'] as const).every((q) => filterRetentionKinds([], q).length === 0));
done();
