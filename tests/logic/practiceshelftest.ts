// The standalone site's practice copy (#1625) keeps to a shelf of its own in the browser: nothing it writes is seen by a signed-in
// team, and nothing of a team's is seen by it, whatever the key. Somebody signed in is recognised without the Supabase client.
import { ok, done } from './_ok';
import { shelf, signedInHere } from '../../src/kernel/practice';

function store(): Storage {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, String(v)), removeItem: (k) => void m.delete(k), key: (i) => [...m.keys()][i] ?? null, clear: () => m.clear(), get length() { return m.size; } };
}
const real = store();
real.setItem('fourpl.ws', 'live');
real.setItem('fourpl.team', 'team-1');
real.setItem('fourpl-os-local-v1', '{"events/a":{}}');
real.setItem('fourpl.look', 'engraved');
const mine = shelf(real);
ok('the workspace, the team and the documents of the other side are not seen', ['fourpl.ws', 'fourpl.team', 'fourpl-os-local-v1', 'a key added next year'].every((k) => mine.getItem(k) === null) && mine.length === 0);
ok('how the app looks is shared', mine.getItem('fourpl.look') === 'engraved');
mine.setItem('fourpl.ws', 'sandbox');
mine.setItem('fourpl-os-local-v1', '{"events/b":{}}');
ok('what the copy writes changes nothing on the other side', real.getItem('fourpl.ws') === 'live' && real.getItem('fourpl-os-local-v1') === '{"events/a":{}}');
ok('and it reads its own back', mine.getItem('fourpl.ws') === 'sandbox' && mine.length === 2 && mine.key(0) === 'fourpl.ws' && mine.key(9) === null);
mine.removeItem('fourpl.team');
mine.clear();
ok('clearing the copy leaves the other side whole', mine.length === 0 && real.getItem('fourpl.team') === 'team-1' && real.getItem('fourpl.ws') === 'live' && real.getItem('fourpl-os-local-v1') === '{"events/a":{}}');

ok('nobody is signed in without a kept sign-in', !signedInHere(real));
real.setItem('sb-abc-auth-token-code-verifier', 'x');
ok('a sign-in only begun is not one', !signedInHere(real));
real.setItem('sb-abc-auth-token', 'null');
ok('nor an emptied one', !signedInHere(real));
real.setItem('sb-abc-auth-token', '{"access_token":"a","refresh_token":"b"}');
ok('a kept sign-in is seen', signedInHere(real));
ok('but never from inside the copy', !signedInHere(mine));
done();
