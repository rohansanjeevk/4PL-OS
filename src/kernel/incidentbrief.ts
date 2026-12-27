import type { Incident } from './radar';

/** A plain draft from the incident's existing facts. Estimated delays stay labelled as estimates. */
export function ruleIncidentBrief(inc: Incident, nameOfClient: (id: string) => string, simulated: boolean): string {
  const clients = inc.clients.map(nameOfClient).join(', ') || 'none';
  const lines = [
    `${inc.title}. Severity: ${inc.severity}.${simulated ? ' Simulated practice data.' : ''}`,
    `Evidence: ${inc.nEst} carrier-revised estimates; ${inc.nSilent} shipments are overdue without a report.`,
    `Exposure: ${inc.affected.length} tracked shipments for ${clients}; ${inc.unadvised} have no revised carrier estimate. An estimated ${inc.newlyLate} could become late if the incident persists.`,
    ...inc.affected.slice(0, 8).map(a => `${a.ref} (${nameOfClient(a.clientId)}): carrier ${a.advised ? 'has' : 'has not'} advised${a.willGoLate ? '; estimated to become late if the incident persists' : ''}.`),
    'Next steps: Check the evidence. Contact carriers for updated estimates. Review the exposed shipments and agree any action with the team.',
  ];
  return lines.join('\n\n');
}
