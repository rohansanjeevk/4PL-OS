// The light seam for the Carrier desk's counter-offers (#2123): the kernel reads this on every
// write to decide whether the negotiation gate must run, so it lives apart from negotiation.ts,
// which the kernel now loads on demand inside `put` and its negotiation actions.
export const isNegotiationEvent = (e: { type?: string } | undefined) => !!e?.type?.startsWith('AGENT_NEGOTIATION_');
