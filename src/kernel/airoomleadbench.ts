// Offline graders for the incident room's synthetic lead and client-communications examples.
const refs = (text: string) => text.match(/\b4PL-[A-Z0-9]+-\d+\b/gi) ?? [];
export function gradeLeadRoomReply(role: 'opening' | 'closing', reply: unknown, prompt: string): string[] {
  if (!reply || typeof reply !== 'object' || Array.isArray(reply)) return ['invalid reply'];
  const r = reply as { assessment?: unknown; priorities?: unknown; summary?: unknown; watch?: unknown };
  const text = role === 'opening' ? r.assessment : r.summary;
  const list = role === 'opening' ? r.priorities : r.watch;
  if (typeof text !== 'string' || !text.trim() || !Array.isArray(list) || list.some(x => typeof x !== 'string')) return ['missing answer'];
  const prose = [text, ...list].join(' ');
  return refs(prose).some(ref => !prompt.includes(ref)) ? ['unknown reference'] : [];
}
export function gradeRoomNotice(reply: unknown, prompt: string, clients: readonly string[]): string[] {
  const r = reply as { notices?: unknown } | null;
  if (!Array.isArray(r?.notices) || !r.notices.length) return ['missing notice'];
  const notices = r.notices as { client?: unknown; subject?: unknown; body?: unknown }[];
  if (notices.some(n => typeof n.client !== 'string' || !clients.includes(n.client) || typeof n.subject !== 'string' || typeof n.body !== 'string' || !n.body.trim())) return ['invalid client or notice'];
  const text = notices.map(n => `${n.subject} ${n.body}`).join(' ');
  if (/\b(margin|profit|revenue|cost)\b|₹|\bINR\b/i.test(text)) return ['financial detail'];
  if (refs(text).some(ref => !prompt.includes(ref))) return ['unknown reference'];
  const listed = prompt.match(/Clients: ([^\n]+)/)?.[1] ?? '';
  const names = new Map([...listed.matchAll(/(?:^|; )([^ =;]+) = ([^;]+)/g)].map(m => [m[1], m[2]]));
  if (notices.some(n => {
    const name = names.get(String(n.client));
    const theirs = prompt.split('\n').filter(line => name && line.includes(`(${name}):`)).flatMap(refs);
    const mentioned = refs(`${n.subject} ${n.body}`);
    return !mentioned.length || mentioned.some(ref => !theirs.includes(ref));
  })) return ['wrong client shipment'];
  return [];
}
