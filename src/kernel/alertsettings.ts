// Alert settings (#160): the team's Slack or Teams channel for drafted ops plans, and each person's own alert
// settings, read and written through the Supabase seam (`Backend.alerts`, store.ts). The server side is the code
// session's #104: `set_team_channel`, `team_channel_status`, the `notify_prefs` and `notifications` tables, and
// server/notify, which posts to the channel and records personal alerts. The webhook address is a secret: it can
// be set and removed here but never read back. Not offered in the artifact build or without Supabase.

export type ChannelKind = 'slack' | 'teams';
export const CHANNEL_LABEL: Record<ChannelKind, string> = { slack: 'Slack', teams: 'Teams' };

export interface ChannelStatus {
  kind: ChannelKind;
  addedAt: number;
  /** the latest post to this channel, if any */
  last: { status: 'sent' | 'failed' | 'waiting' | 'held'; at: number; detail: string | null } | null;
}

export interface NotifyPrefs {
  /** tell me when the ops room drafts a plan */
  plans: boolean;
  /** tell me when the worker raises radar warnings (one digest per run) */
  radar: boolean;
  /** quiet hours in the person's own time zone, whole hours 0 to 23; both null for none */
  quietFrom: number | null;
  quietTo: number | null;
  tz: string;
}
export const DEFAULT_PREFS: NotifyPrefs = { plans: true, radar: true, quietFrom: null, quietTo: null, tz: 'Asia/Kolkata' };

export interface MyAlert {
  /** the notification row's id (#378) */
  id: string;
  /** what it is about; 'plan' is an ops plan drafted by the worker (`ref` the plan id), 'radar' a warning digest */
  kind: string;
  ref: string;
  subject: string;
  status: 'held' | 'waiting' | 'sent' | 'failed';
  createdAt: number;
  sendAfter: number;
  detail: string | null;
}

/** What a channel message holds, said plainly on the screen (server/notify/channels.ts `channelMessage`). */
export const CHANNEL_CONTENT =
  'Each message names the plan and the disruption, the number of moves proposed, how many shipments are forecast to deliver late with and without the plan, and a link to the ops room. It never carries costs or an approve link: anyone in the channel can read it, so a signed-in contributor or admin decides in the ops room.';

/** The same rule as public.valid_channel_url and server/notify/channels.ts, so a wrong address is refused before
 * it is sent. The database checks it again. */
export function validChannelUrl(kind: ChannelKind, url: string): boolean {
  if (kind === 'slack') return /^https:\/\/hooks\.slack\.com\/(services|workflows|triggers)\/[A-Za-z0-9/_-]+$/.test(url);
  return /^https:\/\/([a-z0-9-]+\.)+(logic\.azure\.com|powerplatform\.com|webhook\.office\.com)(:443)?\/[A-Za-z0-9/?&=%._~:@+-]+$/.test(url);
}

/** Why an address is refused, in words, or null. */
export function channelUrlError(kind: ChannelKind, raw: string): string | null {
  const url = raw.trim();
  if (!url) return 'Paste the incoming-webhook address first.';
  if (url.length > 600) return 'That address is too long for a webhook address.';
  if (validChannelUrl(kind, url)) return null;
  if (kind === 'slack') return url.startsWith('https://hooks.slack.com/') ? 'That Slack address is not complete: copy the whole webhook address.' : 'A Slack incoming-webhook address starts with https://hooks.slack.com/.';
  return /^https:\/\/hooks\.slack\.com\//.test(url)
    ? 'That is a Slack address; add it as the Slack channel.'
    : 'A Teams address comes from a Workflows webhook (logic.azure.com or powerplatform.com) or an older incoming webhook (webhook.office.com).';
}

export function validTz(tz: string): boolean {
  if (!tz.trim()) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Problems with a person's settings, in words. */
export function prefsErrors(p: NotifyPrefs): string[] {
  const out: string[] = [];
  const hour = (h: number | null) => h === null || (Number.isInteger(h) && h >= 0 && h <= 23);
  if (!hour(p.quietFrom) || !hour(p.quietTo)) out.push('Quiet hours are whole hours from 0 to 23.');
  if ((p.quietFrom === null) !== (p.quietTo === null)) out.push('Quiet hours need both a start and an end.');
  if (p.quietFrom !== null && p.quietFrom === p.quietTo) out.push('Quiet hours need a different start and end.');
  if (!validTz(p.tz)) out.push('That time zone is not known; use a name like Asia/Kolkata or Europe/London.');
  return out;
}

const hh = (h: number) => `${String(h).padStart(2, '0')}:00`;

/** Quiet hours in words. */
export function quietText(p: NotifyPrefs): string {
  if (p.quietFrom === null || p.quietTo === null || p.quietFrom === p.quietTo) return 'No quiet hours: an alert is due as soon as a plan is drafted.';
  const overnight = p.quietFrom > p.quietTo;
  return `Quiet from ${hh(p.quietFrom)} to ${hh(p.quietTo)}${overnight ? ' the next morning' : ''} (${p.tz}): an alert due then waits until ${hh(p.quietTo)}.`;
}

/** The latest post to a channel, in words. */
export function lastPostText(c: ChannelStatus): string {
  const l = c.last;
  if (!l) return 'No post yet. One is sent when the scheduled worker drafts an ops plan.';
  if (l.status === 'sent') return 'Last post sent.';
  if (l.status === 'failed') return `Last post failed${l.detail ? `: ${l.detail}` : ''}.`;
  return 'Last post waiting to go.';
}

export const ALERT_STATUS: Record<MyAlert['status'], string> = {
  held: 'Recorded, not sent: email sending is not switched on yet',
  waiting: 'Waiting for your quiet hours to end',
  sent: 'Sent',
  failed: 'Not sent',
};

/** The my-latest-alerts queues (#2014): by the same status each alert row states. */
export type MyAlertQueue = 'failed' | 'held' | 'waiting' | 'sent' | 'all';
export function filterMyAlerts<T extends Pick<MyAlert, 'status'>>(rows: readonly T[], queue: MyAlertQueue): T[] {
  return queue === 'all' ? [...rows] : rows.filter((a) => a.status === queue);
}
