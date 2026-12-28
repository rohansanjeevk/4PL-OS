/** The client portal does not expose the logistics team’s setup menu. */
export function noRoutesNote(audience: 'team' | 'client'): string {
  return audience === 'client'
    ? 'There are no routes to ask about yet. Ask your logistics team to set up a route.'
    : 'There are no routes to ask about yet. The logistics team sets up its lanes in Network → Master data → Lanes.';
}
