import { ok, done } from './_ok';
import { onConnectChoice, requestConnectChoice, takeConnectChoice } from '../../src/ui/connectChoice';

requestConnectChoice('rates');
ok('a requested file kind is available when the destination opens', takeConnectChoice() === 'rates');
ok('a consumed choice does not change a later ordinary visit', takeConnectChoice() === undefined);
let seen: string | undefined;
const off = onConnectChoice(() => { seen = takeConnectChoice(); });
requestConnectChoice('rates');
ok('an already open destination receives the choice', seen === 'rates' && takeConnectChoice() === undefined);
off();
done();
