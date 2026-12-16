// Known gaps closed (#99): SLA values per lane, client rates per lane, credit notes, role permissions checked
// action by action.
import { ok, done } from './_ok';
import { applySla, legSla, shipSla, shipLaneOverride, laneSlaKey, MODE_SLA, LANE_SLA } from '../../src/kernel/sla';
import { pick, projectBilling, creditErrors, type ClientRate } from '../../src/kernel/billing';
import { allows, refused, lower, roleFor, RoleError } from '../../src/kernel/roles';

// ---- SLA per lane
let t = 1;
const E = (x: any) => ({ id: 'e' + t, aggregateId: '_', shipmentId: '_', occurredAt: t, recordedAt: t++, source: 'manual', actor: 'u', ...x }) as any;
const key = laneSlaKey('ocean', 'INNSA', 'NLRTM');
applySla([E({ type: 'SLA_SET', scope: 'lane', key, values: { etaDriftH: 48, milestoneGraceH: -3 } })]);
ok('a lane override applies to legs on that lane only', legSla({ mode: 'ocean', from: 'INNSA', to: 'NLRTM' }).etaDriftH === 48 && legSla({ mode: 'ocean', from: 'CNSHA', to: 'NLRTM' }).etaDriftH === MODE_SLA.ocean.etaDriftH);
ok('invalid hours in a lane override are ignored, the mode value stays', legSla({ mode: 'ocean', from: 'INNSA', to: 'NLRTM' }).milestoneGraceH === MODE_SLA.ocean.milestoneGraceH);
const ship = { modes: ['road', 'ocean'] as any, legs: [{ mode: 'road', from: 'PNQ', to: 'INNSA' }, { mode: 'ocean', from: 'INNSA', to: 'NLRTM' }] as any };
ok('a shipment uses the lane of its main leg', shipSla(ship).etaDriftH === 48 && shipLaneOverride(ship)?.etaDriftH === 48);
ok('a malformed lane key is ignored', (applySla([E({ type: 'SLA_SET', scope: 'lane', key: 'boat|A', values: { etaDriftH: 5 } })]), Object.keys(LANE_SLA).length === 0));
applySla([E({ type: 'SLA_SET', scope: 'lane', key, values: { etaDriftH: 48 } }), E({ type: 'SLA_SET', scope: 'lane', key, values: null })]);
ok('removing a lane override returns the lane to its mode', legSla({ mode: 'ocean', from: 'INNSA', to: 'NLRTM' }).etaDriftH === MODE_SLA.ocean.etaDriftH);
applySla([]);

// ---- client rates per lane
const R = (id: string, x: Partial<ClientRate>): ClientRate => ({ id, clientId: 'c', mode: 'any', basis: 'markup', value: 10, ccy: 'INR', validFrom: 0, ...x });
const rates = [R('gen', {}), R('ocean', { mode: 'ocean', value: 8 }), R('lane', { mode: 'ocean', from: 'INNSA', to: 'NLRTM', value: 5 }), R('later', { mode: 'ocean', from: 'INNSA', to: 'NLRTM', value: 4, validFrom: 100 })];
ok('a lane rate comes before the mode rate', pick(rates, 'c', 'ocean', 50, false, { from: 'INNSA', to: 'NLRTM' })?.id === 'lane');
ok('the latest lane rate already valid wins', pick(rates, 'c', 'ocean', 150, false, { from: 'INNSA', to: 'NLRTM' })?.id === 'later');
ok('another lane falls back to the mode rate', pick(rates, 'c', 'ocean', 50, false, { from: 'CNSHA', to: 'NLRTM' })?.id === 'ocean');
ok('another mode falls back to the general rate, never to a lane rate', pick(rates, 'c', 'air', 50, false, { from: 'INNSA', to: 'NLRTM' })?.id === 'gen');

// ---- credit notes
const inv = { id: 'i1', number: 'INV-X-2612-001', clientId: 'c', from: 0, to: 1, lines: [], subtotalInr: 1000, gstPct: 18, gstInr: 180, totalInr: 1180 };
const note = (id: string, amountInr: number) => ({ id, number: 'CN-' + id, invoiceId: 'i1', clientId: 'c', amountInr, gstInr: amountInr * 0.18, totalInr: amountInr * 1.18, reason: 'SLA penalty' });
const evs = [E({ type: 'CLIENT_INVOICE_DRAFTED', invoice: inv })];
let b = projectBilling([...evs, E({ type: 'CLIENT_CREDIT_DRAFTED', note: note('n0', 100) })]);
ok('no credit note against an invoice that is not approved', b.invoices[0].credits.length === 0 && creditErrors(b.invoices[0], 100, 'x').some((e) => /approved invoice/.test(e)));
const app = [...evs, E({ type: 'CLIENT_INVOICE_DECIDED', invoiceId: 'i1', decision: 'approved' })];
b = projectBilling([...app, E({ type: 'CLIENT_CREDIT_DRAFTED', note: note('n1', 600) }), E({ type: 'CLIENT_CREDIT_DRAFTED', note: note('n2', 500) })]);
ok('credits may not exceed the invoice subtotal', b.invoices[0].credits.length === 1 && creditErrors(b.invoices[0], 500, 'x').some((e) => /At most ₹400/.test(e)));
b = projectBilling([...app, E({ type: 'CLIENT_CREDIT_DRAFTED', note: note('n1', 600) }), E({ type: 'CLIENT_CREDIT_DECIDED', creditId: 'n1', decision: 'approved' })]);
ok('an approved credit note counts against the invoice', b.invoices[0].credits[0].status === 'approved' && b.invoices[0].creditedInr === 600);
b = projectBilling([...app, E({ type: 'CLIENT_CREDIT_DRAFTED', note: note('n1', 600) }), E({ type: 'CLIENT_CREDIT_DECIDED', creditId: 'n1', decision: 'void' }), E({ type: 'CLIENT_CREDIT_DRAFTED', note: note('n2', 900) })]);
ok('a voided credit note frees its amount', b.invoices[0].credits.length === 2 && b.invoices[0].creditedInr === 0);
ok('a credit note needs a reason and an amount above 0', creditErrors(b.invoices[0], 0, ' ').length === 2);

// ---- roles
ok('viewers write nothing', !allows('viewer', 'EXC_ACK') && !allows('viewer', 'SLA_SET'));
ok('contributors run the day but cannot change agreed values', allows('contributor', 'EXC_RESOLVE') && allows('contributor', 'RFQ_BID') && allows('contributor', 'CLIENT_CREDIT_DRAFTED') && !allows('contributor', 'SLA_SET') && !allows('contributor', 'RFQ_AWARDED') && !allows('contributor', 'CLIENT_INVOICE_DECIDED'));
ok('admins can do both', allows('admin', 'SLA_SET') && allows('admin', 'EXC_ACK'));
ok('a stored batch is refused if any event in it is not allowed', refused('contributor', { kind: 'batch', events: [{ type: 'EXC_ACK', actor: 'u' }, { type: 'FX_RATE_SET', actor: 'u' }] })?.type === 'FX_RATE_SET');
ok('system writes are not a person’s action and are not checked', refused('viewer', { kind: 'event', event: { type: 'RADAR_RAISED', actor: 'system' } }) === null);
ok('an admin previewing a lower role gets that role', lower('admin', 'viewer') === 'viewer' && lower('contributor', 'admin') === 'contributor' && lower('admin', null) === 'admin');
ok('the refusal says what access is needed', new RoleError('SLA_SET', 'contributor').message.includes('admin access') && roleFor('SLA_SET') === 'admin');
done();
