// Alerts to the team's Slack or Teams channel (server/notify/channels.ts, issue #104): the message carries no
// money and no approve link, each kind gets the body its webhook takes, only real webhook addresses are used,
// a plan is posted once per channel, and a failure is logged without the address.
import { ok, done } from './_ok';
import { channelMessage, payload, postPlan, validChannelUrl, type ChannelStore, type Poster } from '../../server/notify/channels';
import type { Plan } from '../../src/kernel/ops';

const plan = {
  id: 'plan_1', ref: 'OP-7', incidentTitle: 'Port congestion at Nhava Sheva', mode: 'rules',
  actions: [
    { id: 'a1', ref: 'M1', sid: 's1', kind: 'HOT_BOX', legSeq: 1, costInr: 20000, where: 'INNSA', pBase: 0.8, pPlan: 0.3, avoidedInr: 50000 },
    { id: 'a2', ref: 'M2', sid: 's2', kind: 'HOT_BOX', legSeq: 1, costInr: 30000, where: 'INNSA', pBase: 0.7, pPlan: 0.4, avoidedInr: 40000 },
  ],
  summary: 'Expedite two premium boxes.', forecast: { ships: 5, lateBase: 3.2, latePlan: 1.4 }, budgetInr: 60000,
} as unknown as Plan;

const msg = channelMessage(plan, 'https://4pl-os.pages.dev/');
ok('the message names the plan and the moves', msg.text.includes('OP-7') && msg.text.includes('Port congestion') && msg.text.includes('2 moves proposed'), msg.text);
ok('it carries no money (a channel can be shared)', !/₹|INR|\b20,?000\b|\b50,?000\b|cost/i.test(msg.text + msg.subject), msg.text);
ok('it carries no approve link, only the ops room', !/act\.html|#t=/.test(msg.text) && msg.text.includes('https://4pl-os.pages.dev/'), msg.text);
ok('it states the late forecast with its source', msg.text.includes('about 3.2 of 5') && msg.text.includes('Drafted by the rules'));

const slack = payload('slack', msg) as { text: string };
ok('Slack gets text', typeof slack.text === 'string' && slack.text.startsWith('*Ops plan waiting'));
const teams = payload('teams', msg) as { type: string; attachments: { contentType: string; content: { type: string; body: unknown[] } }[] };
ok('Teams gets an Adaptive Card message', teams.type === 'message' && teams.attachments[0].contentType === 'application/vnd.microsoft.card.adaptive' && teams.attachments[0].content.type === 'AdaptiveCard' && teams.attachments[0].content.body.length > 2);

ok('a Slack webhook address is accepted', validChannelUrl('slack', 'https://hooks.slack.com/services/T000/B000/XXXXXXXX'));
ok('a Teams Workflows address is accepted', validChannelUrl('teams', 'https://prod-12.westus.logic.azure.com:443/workflows/abc/triggers/manual/paths/invoke?api-version=2016-06-01&sp=%2Ftriggers&sv=1.0&sig=xyz'));
ok('another host is refused', !validChannelUrl('slack', 'https://hooks.slack.com.evil.test/services/x') && !validChannelUrl('teams', 'https://example.com/webhook') && !validChannelUrl('slack', 'http://hooks.slack.com/services/x'));
ok('a Slack address is not taken as Teams', !validChannelUrl('teams', 'https://hooks.slack.com/services/T000/B000/X'));

// a fake store and poster
const log = new Map<string, { channel: string; status: string; detail?: string }>();
let n = 0;
const store = (channels: { kind: 'slack' | 'teams'; url: string }[]): ChannelStore => ({
  channels: async () => channels,
  insertPost: async (row) => {
    const key = `${row.ref}/${row.channel}`;
    if (log.has(key)) return null;
    log.set(key, { channel: row.channel, status: row.status });
    return key;
  },
  updatePost: async (id, patch) => void Object.assign(log.get(id)!, patch),
});
const posted: { url: string; body: unknown }[] = [];
const good: Poster = async (url, body) => (posted.push({ url, body }), n++, 200);

const both = store([{ kind: 'slack', url: 'https://hooks.slack.com/services/T1/B1/S1' }, { kind: 'teams', url: 'https://prod-1.westus.logic.azure.com/workflows/x' }]);
ok('a plan goes to each channel', (await postPlan(both, good, 't1', plan, 'https://app.test')) === 2 && posted.length === 2);
ok('and only once', (await postPlan(both, good, 't1', plan, 'https://app.test')) === 0 && posted.length === 2);
ok('both are logged as sent', [...log.values()].every((x) => x.status === 'sent'));

log.clear();
const bad = store([{ kind: 'slack', url: 'https://hooks.slack.com/services/T1/B1/SECRET' }]);
const down: Poster = async () => { throw new TypeError('fetch failed https://hooks.slack.com/services/T1/B1/SECRET'); };
ok('a failed post counts as none', (await postPlan(bad, down, 't1', plan, 'https://app.test')) === 0);
const row = [...log.values()][0];
ok('it is logged as failed without the address', row.status === 'failed' && !String(row.detail).includes('SECRET'), JSON.stringify(row));
log.clear();
ok('a refusal by the channel is logged with its status', (await postPlan(bad, async () => 404, 't1', plan, 'https://app.test')) === 0 && [...log.values()][0].detail === 'the channel answered 404');
log.clear();
const wrong = store([{ kind: 'slack', url: 'https://example.com/hook' }]);
const before = posted.length;
await postPlan(wrong, good, 't1', plan, 'https://app.test');
ok('an address that is not a webhook is never called', posted.length === before && [...log.values()][0].status === 'failed');
done();
