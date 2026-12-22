// The address of a supplier's commitment page. In its own file because the storage provider needs it on the first
// screen, and importing it from supplyplan.ts brought the whole supply planning kernel along (#1044).
/** The supplier's page; the token goes after the #, so it reaches no server log. */
export const commitLinkUrl = (base: string, token: string) => `${base.replace(/\/?$/, '/')}supplier-plan.html#t=${encodeURIComponent(token)}`;
