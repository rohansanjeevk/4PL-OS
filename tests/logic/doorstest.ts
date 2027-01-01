// The first things to do for somebody new (#1624): what they type finds the right one, and an ordinary search does not.
import { ok, done } from './_ok';
import { asksFor, DOORS, type DoorId } from '../../src/ui/useDoor';

const found = (q: string) => (Object.keys(DOORS) as DoorId[]).filter((d) => asksFor(d, q));
for (const q of ['check my freight invoice', 'check invoices', 'freight bill', 'invoice', 'how do I check my carrier bills', 'overcharged', 'am I overcharged?'.replace('am I', 'are we').replace('we', 'my')]) ok(`"${q}" finds the invoice check`, found(q).includes('invoices'), found(q).join());
for (const q of ['late shipment', 'delayed', 'when could it arrive']) ok(`"${q}" finds the late shipment`, found(q).includes('late'), found(q).join());
ok('"recovery plan" finds the agents', found('recovery plan').includes('plan'));
for (const q of ['4PL-2612-0006', 'MSCU1234567', 'Kestrel', 'Mumbai to Hamburg', 'the', 'a', '', 'invoice from Maersk last week']) ok(`"${q}" is an ordinary search`, found(q).length === 0, found(q).join());
done();
