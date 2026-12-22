// Alerts to the team's Slack or Teams channel (issue #104). One message per drafted plan per channel, through
// the channel's incoming webhook. A channel can hold people from outside the team (shared channels), so the
// message carries no costs (rule 11) and no approve link: it names the plan and links to the ops room, where a
// signed-in contributor or admin decides (rule 4). Every post is logged in `notifications` with no person.
import type { Plan } from '../../src/kernel/ops';
import { radarMessage, radarRef, type RadarWarning } from './notify';

export type ChannelKind = 'slack' | 'teams';
export interface Channel {
  kind: ChannelKind;
  url: string;
}
export interface ChannelStore {
  channels(teamId: string): Promise<Channel[]>;
  /** the new log row's id, or null when this plan was already posted to this channel */
  insertPost(row: { team_id: string; kind: 'plan' | 'radar'; ref: string; channel: ChannelKind; subject: string; body: string; status: 'waiting' }): Promise<string | null>;
  updatePost(id: string, patch: { status: 'sent' | 'failed'; sent_at?: string; detail?: string }): Promise<void>;
}
/** POST a JSON body; resolves with the HTTP status */
export type Poster = (url: string, body: unknown) => Promise<number>;

export const fetchPoster: Poster = async (url, body) => {
  // redirects are not followed: a webhook that answers with one could point the request at an inside address (#487)
  const r = await fetch(url, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(10_000) });
  await r.body?.cancel();
  return r.status;
};

/** The same rule as public.valid_channel_url in the migration. */
export function validChannelUrl(kind: ChannelKind, url: string): boolean {
  if (kind === 'slack') return /^https:\/\/hooks\.slack\.com\/(services|workflows|triggers)\/[A-Za-z0-9/_-]+$/.test(url);
  return /^https:\/\/([a-z0-9-]+\.)+(logic\.azure\.com|powerplatform\.com|webhook\.office\.com)(:443)?\/[A-Za-z0-9/?&=%._~:@+-]+$/.test(url);
}

/** The channel message: what happened, how much is at stake in shipments, where to decide. No money. */
export function channelMessage(plan: Plan, appUrl: string): { subject: string; text: string } {
  const n = plan.actions.length;
  const text = [
    `Ops plan ${plan.ref} is waiting for a decision: ${plan.incidentTitle}.`,
    n ? `${n} move${n === 1 ? '' : 's'} proposed.` : 'No moves proposed: watch and inform clients.',
    `If nothing is done, about ${plan.forecast.lateBase.toFixed(1)} of ${plan.forecast.ships} shipments deliver late; with the plan, about ${plan.forecast.latePlan.toFixed(1)}.`,
    plan.mode === 'rules' ? 'Drafted by the rules.' : 'Drafted by the ops room agents with Claude; the numbers come from the simulation, not the model.',
    `Decide in the ops room: ${appUrl.replace(/\/+$/, '')}/`,
  ].join('\n');
  return { subject: `Ops plan waiting: ${plan.incidentTitle}`, text };
}

/** The webhook body for each kind: Slack takes text; Teams Workflows take an Adaptive Card message. */
export function payload(kind: ChannelKind, msg: { subject: string; text: string }): unknown {
  if (kind === 'slack') return { text: `*${msg.subject}*\n${msg.text}` };
  return {
    type: 'message',
    attachments: [
      {
        contentType: 'application/vnd.microsoft.card.adaptive',
        content: {
          $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
          type: 'AdaptiveCard',
          version: '1.4',
          body: [{ type: 'TextBlock', text: msg.subject, weight: 'Bolder', wrap: true }, ...msg.text.split('\n').map((t) => ({ type: 'TextBlock', text: t, wrap: true }))],
        },
      },
    ],
  };
}

/** Post one message to each of the team's channels, once per kind and ref. Returns how many posts went out. */
async function postEach(store: ChannelStore, post: Poster, teamId: string, kind: 'plan' | 'radar', ref: string, msg: { subject: string; text: string }): Promise<number> {
  let n = 0;
  for (const c of await store.channels(teamId)) {
    // logged first: a repeat for the same alert and channel stops here
    const id = await store.insertPost({ team_id: teamId, kind, ref, channel: c.kind, subject: msg.subject, body: msg.text, status: 'waiting' });
    if (!id) continue;
    if (!validChannelUrl(c.kind, c.url)) {
      await store.updatePost(id, { status: 'failed', detail: 'not a webhook address for this kind of channel' });
      continue;
    }
    try {
      const status = await post(c.url, payload(c.kind, msg));
      if (status >= 200 && status < 300) {
        await store.updatePost(id, { status: 'sent', sent_at: new Date().toISOString() });
        n++;
      } else await store.updatePost(id, { status: 'failed', detail: `the channel answered ${status}` });
    } catch (e) {
      // the address is a secret: never in the detail
      await store.updatePost(id, { status: 'failed', detail: String((e as Error)?.name ?? 'error').slice(0, 100) });
    }
  }
  return n;
}

/** Post a drafted plan to each of the team's channels, once. */
export const postPlan = (store: ChannelStore, post: Poster, teamId: string, plan: Plan, appUrl: string) =>
  postEach(store, post, teamId, 'plan', plan.id, channelMessage(plan, appUrl));

/** Post the warnings one run raised to each channel, once: the same digest the people get, which carries no
 *  money and no link that decides anything. */
export async function postRadar(store: ChannelStore, post: Poster, teamId: string, warnings: RadarWarning[], appUrl: string): Promise<number> {
  if (!warnings.length) return 0;
  const msg = radarMessage(warnings);
  return postEach(store, post, teamId, 'radar', radarRef(warnings), { subject: msg.subject, text: `${msg.text}\n\nSee the radar: ${appUrl.replace(/\/+$/, '')}/` });
}
