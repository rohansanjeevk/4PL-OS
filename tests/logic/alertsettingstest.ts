// Alert settings (#160): which webhook addresses are accepted (the same rule as the server), why one is refused,
// a person's quiet hours and time zone, and the words shown for the last channel post and each alert.
import { ok, done } from './_ok';
import { ALERT_STATUS, CHANNEL_CONTENT, DEFAULT_PREFS, channelUrlError, lastPostText, prefsErrors, quietText, validChannelUrl, validTz, type ChannelKind } from '../../src/kernel/alertsettings';
import { validChannelUrl as serverRule } from '../../server/notify/channels';

const now = Date.UTC(2026, 11, 17, 6);
const samples: [ChannelKind, string][] = [
  ['slack', 'https://hooks.slack.com/services/T000/B000/abc123'],
  ['slack', 'https://hooks.slack.com/workflows/T000/A000/123/abc'],
  ['slack', 'http://hooks.slack.com/services/T000/B000/abc'],
  ['slack', 'https://hooks.slack.com.evil.com/services/x'],
  ['slack', 'https://example.com/hook'],
  ['teams', 'https://prod-01.westeurope.logic.azure.com:443/workflows/abc/triggers/manual/paths/invoke?api-version=2016-06-01&sig=x'],
  ['teams', 'https://contoso.webhook.office.com/webhookb2/abc@def/IncomingWebhook/123/456'],
  ['teams', 'https://default123.environment.api.powerplatform.com/powerautomate/automations/direct/workflows/abc/triggers/manual/paths/invoke'],
  ['teams', 'https://hooks.slack.com/services/T000/B000/abc'],
  ['teams', 'https://logic.azure.com.evil.com/x'],
];

// 1. addresses
ok('the screen and the server accept the same addresses', samples.every(([k, u]) => validChannelUrl(k, u) === serverRule(k, u)), samples.filter(([k, u]) => validChannelUrl(k, u) !== serverRule(k, u)).map(([, u]) => u).join(' '));
ok('a Slack incoming webhook is accepted', channelUrlError('slack', '  https://hooks.slack.com/services/T000/B000/abc123 ') === null);
ok('a Teams Workflows webhook is accepted', channelUrlError('teams', samples[5][1]) === null);
ok('an empty address asks for one', /Paste/.test(channelUrlError('slack', ' ') ?? ''));
ok('another site is refused with where a Slack address starts', /hooks\.slack\.com/.test(channelUrlError('slack', 'https://example.com/hook') ?? ''));
ok('a cut-off Slack address says to copy the whole one', /not complete/.test(channelUrlError('slack', 'https://hooks.slack.com/') ?? ''));
ok('a Slack address given as Teams says so', /Slack address/.test(channelUrlError('teams', samples[0][1]) ?? ''));
ok('a look-alike host is refused', channelUrlError('teams', 'https://logic.azure.com.evil.com/x') !== null && channelUrlError('slack', 'https://hooks.slack.com.evil.com/services/x') !== null);
ok('a very long address is refused', /too long/.test(channelUrlError('slack', `https://hooks.slack.com/services/${'a'.repeat(600)}`) ?? ''));

// 2. a person's settings
ok('the defaults are sound', prefsErrors(DEFAULT_PREFS).length === 0 && DEFAULT_PREFS.plans);
ok('quiet hours from 22 to 7 are sound', prefsErrors({ ...DEFAULT_PREFS, quietFrom: 22, quietTo: 7 }).length === 0);
ok('a start without an end is refused', prefsErrors({ ...DEFAULT_PREFS, quietFrom: 22 }).some((t) => /both/.test(t)));
ok('the same start and end is refused', prefsErrors({ ...DEFAULT_PREFS, quietFrom: 8, quietTo: 8 }).some((t) => /different/.test(t)));
ok('an hour past 23 is refused', prefsErrors({ ...DEFAULT_PREFS, quietFrom: 24, quietTo: 7 }).some((t) => /0 to 23/.test(t)));
ok('an unknown time zone is refused', !validTz('Mars/Olympus') && prefsErrors({ ...DEFAULT_PREFS, tz: 'Mars/Olympus' }).some((t) => /time zone/.test(t)));
ok('a known time zone is accepted', validTz('Europe/London') && validTz('Asia/Kolkata'));
ok('overnight quiet hours say the next morning', /22:00 to 07:00 the next morning/.test(quietText({ ...DEFAULT_PREFS, quietFrom: 22, quietTo: 7 })));
ok('daytime quiet hours do not', !/next morning/.test(quietText({ ...DEFAULT_PREFS, quietFrom: 13, quietTo: 14 })));
ok('no quiet hours says the alert is due at once', /No quiet hours/.test(quietText(DEFAULT_PREFS)));

// 3. words on the screen
ok('a channel with no post says when one comes', /drafts an ops plan/.test(lastPostText({ kind: 'slack', addedAt: now, last: null })));
ok('a sent post says sent', lastPostText({ kind: 'slack', addedAt: now, last: { status: 'sent', at: now, detail: null } }) === 'Last post sent.');
ok('a failed post gives the reason', /failed: webhook answered 404/.test(lastPostText({ kind: 'teams', addedAt: now, last: { status: 'failed', at: now, detail: 'webhook answered 404' } })));
ok('a held alert says email is not switched on', /not switched on/.test(ALERT_STATUS.held));
ok('the channel message is said to carry no costs and no approve link', /never carries costs or an approve link/.test(CHANNEL_CONTENT));

done();
