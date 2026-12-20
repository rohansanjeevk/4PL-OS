// Cargo sensor keys and device links in the standalone app (#239): the checks the page makes before calling the
// database (the same rules as …_sensors.sql), what linking says before it moves a device, and where readings go.
import { readFileSync } from 'node:fs';
import { ok, done } from './_ok';
import { deviceErrors, keyNameErrors, linkWords, sensorIngestUrl, DEVICE_RE } from '../../src/kernel/sensorlinks';

const sql = readFileSync('supabase/migrations/20261218050000_sensors.sql', 'utf8');
ok('the page checks a device id by the database rule', sql.includes(`device_id ~ '${DEVICE_RE.source}'`), DEVICE_RE.source);
ok('a sound device id passes; spaces, slashes or an empty id do not', deviceErrors('TRK-0042:a').length === 0 && deviceErrors('TRK 42').length > 0 && deviceErrors('a/b').length > 0 && deviceErrors('').length > 0 && deviceErrors('x'.repeat(81)).length > 0);
ok('a key is named after the platform, 1 to 80 characters', keyNameErrors('Roambee').length === 0 && keyNameErrors('  ').length > 0 && keyNameErrors('x'.repeat(81)).length > 0);
const linked = [{ deviceId: 'TRK-1', shipmentId: 'SHP-A', linkedAt: 1 }];
ok('linking a new device says readings come here', /recorded on this shipment/.test(linkWords('TRK-2', 'SHP-B', linked)));
ok('linking a device on another shipment says it moves', /linked to SHP-A: linking it here moves it/.test(linkWords('TRK-1', 'SHP-B', linked)));
ok('linking it again where it is says so', /already linked to this shipment/.test(linkWords(' TRK-1 ', 'SHP-A', linked)));
ok('readings are posted to the sensors function', sensorIngestUrl('https://x.supabase.co/') === 'https://x.supabase.co/functions/v1/sensors');
// the artifact has no team database: the screens appear only with the Supabase provider's `sensors`
const keysUi = readFileSync('src/ui/SensorKeys.tsx', 'utf8');
const shipUi = readFileSync('src/ui/Sensors.tsx', 'utf8');
ok('the keys screen needs the team database and an admin', /if \(!api \|\| !k\.isAdmin\) return null;/.test(keysUi));
ok('linking needs the team database, write access and the live workspace', /canLink = live && k\.canWrite && !!k\.sensors && k\.workspace === 'live'/.test(shipUi));
done();
