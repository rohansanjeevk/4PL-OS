// Signed mandates for agents outside the company (#1389), practice only.
// A mandate says who an agent acts for, what it may do, on which lanes, up to
// what amount and until when. It is signed with the browser’s own Web Crypto
// (made-up keys for practice) and can be withdrawn by id. Nothing here leaves
// the page, and a mandate never widens what a person must still approve.

export type MandateAction = 'ask-price' | 'book' | 'change' | 'ask-paper';

export interface Mandate {
  id: string;
  /** Who the agent acts for, in plain words. */
  principal: string;
  agentId: string;
  actions: MandateAction[];
  /** Lane keys such as 'DEL-BLR'; '*' means any lane in the practice deal. */
  lanes: string[];
  maxAmount: number;
  ccy: 'INR' | 'USD' | 'EUR';
  /** Epoch milliseconds; the mandate is refused at or after this time. */
  expiresAt: number;
  simulated: true;
}

export interface SignedMandate {
  mandate: Mandate;
  publicKeyJwk: JsonWebKey;
  signature: string;
}

const enc = new TextEncoder();
const b64 = (buf: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** Stable text for signing: keys sorted, so the same mandate always signs the same bytes. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    const o = value as Record<string, unknown>;
    return `{${Object.keys(o).sort().map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

export interface PracticeKey {
  privateKey: CryptoKey;
  publicKey: CryptoKey;
  publicKeyJwk: JsonWebKey;
}

/** A made-up key pair for practice. The private key never leaves this page. */
export async function practiceKey(): Promise<PracticeKey> {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  return { privateKey: pair.privateKey, publicKey: pair.publicKey, publicKeyJwk: await crypto.subtle.exportKey('jwk', pair.publicKey) };
}

export async function signText(key: PracticeKey, text: string): Promise<string> {
  return b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key.privateKey, enc.encode(text)));
}

export async function verifyText(publicKeyJwk: JsonWebKey, text: string, signature: string): Promise<boolean> {
  try {
    const key = await crypto.subtle.importKey('jwk', publicKeyJwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    return await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, unb64(signature), enc.encode(text));
  } catch {
    return false;
  }
}

export async function signMandate(key: PracticeKey, mandate: Mandate): Promise<SignedMandate> {
  return { mandate, publicKeyJwk: key.publicKeyJwk, signature: await signText(key, canonical(mandate)) };
}

export const verifyMandate = (signed: SignedMandate) => verifyText(signed.publicKeyJwk, canonical(signed.mandate), signed.signature);

export interface MandateUse {
  action: MandateAction;
  lane: string;
  amount: number;
  now: number;
  withdrawn?: ReadonlySet<string>;
}

/** Why a mandate may not be used for this step, or null when it may. */
export function mandateRefusal(m: Mandate, use: MandateUse): string | null {
  if (!m.simulated) return 'The mandate is not marked simulated, so the practice deal refuses it.';
  if (use.withdrawn?.has(m.id)) return 'The mandate has been withdrawn.';
  if (use.now >= m.expiresAt) return 'The mandate has expired.';
  if (!m.actions.includes(use.action)) return `The mandate does not allow “${use.action}”.`;
  if (!m.lanes.includes('*') && !m.lanes.includes(use.lane)) return `The mandate does not cover the lane ${use.lane}.`;
  if (!Number.isFinite(use.amount) || use.amount < 0) return 'The amount is not a usable number.';
  if (use.amount > m.maxAmount) return `The amount is over the mandate limit of ${m.ccy} ${m.maxAmount.toLocaleString('en-IN')}.`;
  return null;
}
