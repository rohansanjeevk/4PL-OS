// Sandbox-only EDI status examples. These are made-up identifiers and dates, never carrier messages.
import { ingest } from '../../../server/edi/ingest';
import type { KernelEvent, ShipmentState } from '../types';
import type { StagingItem } from '../intake';
import type { Workspace } from '../work';
import type { FamilyId } from '../eventfamily';
import type { LoadState } from '../orders';
import { PARTY } from '../ref';
import { el, readEdifact, readX12, sniff, tag, type Seg } from '../../../server/edi/envelope';

export type PracticeEdiEvent = { type: 'PRACTICE_EDI_REJECTED'; name: string; format: string; reason: string };
export const PRACTICE_EDI_EVENT_FAMILY: Record<PracticeEdiEvent['type'], FamilyId> = { PRACTICE_EDI_REJECTED: 'audit' };
export function projectPracticeEdiRejections(events: readonly KernelEvent[]) {
  return events.filter((e): e is Extract<KernelEvent, { type: 'PRACTICE_EDI_REJECTED' }> => e.type === 'PRACTICE_EDI_REJECTED' && e.ws !== 'live').sort((a, b) => b.recordedAt - a.recordedAt);
}

export type PracticeEdiKind = 'x12-214' | 'iftsta' | 'x12-210' | 'invoic' | 'x12-990' | 'x12-945' | 'x12-856' | 'x12-940' | 'x12-204' | 'desadv' | 'iftmin' | 'x12-997' | 'x12-315' | 'aperak' | 'ifcsum' | 'x12-211' | 'iftsai' | 'coparn' | 'x12-300';
export interface PracticeEdiResult {
  format: string;
  status: 'ok' | 'rejected';
  reason?: string;
  events: KernelEvent[];
  staging: StagingItem | null;
  counts: { milestones: number; staged: number; ignored: number; known: number; invoices: number };
  /** A suggestion for human review, never a tender event or an automatic booking. */
  tenderCandidate?: { loadId: string; tenderId: string; partyId: string; response: 'accepted' | 'rejected'; simulated: true };
  /** A warehouse dispatch for human review, never a stock movement, staging item or booking. */
  dispatchCandidate?: {
    depositorOrder: string;
    warehouseShipmentId: string;
    shipTo: string;
    shippedDate: string;
    items: { line: number; productId: string; quantityShipped: number; unit: 'EA' }[];
    totalUnits: number;
    simulated: true;
  };
  /** A ship notice for human review, never a receipt, staging item or booking. */
  shipNoticeCandidate?: {
    shipmentId: string;
    shippedDate: string;
    shipFrom: string;
    shipTo: string;
    purchaseOrder: string;
    items: { line: number; productId: string; quantityShipped: number; unit: 'EA' }[];
    totalUnits: number;
    simulated: true;
  };
  /** A warehouse shipping order for human review, never a pick, stock movement, staging item or booking. */
  shippingOrderCandidate?: {
    orderId: string;
    purchaseOrder: string;
    shipTo: string;
    requestedShipDate: string;
    items: { line: number; productId: string; quantityOrdered: number; unit: 'EA' }[];
    totalUnits: number;
    simulated: true;
  };
  /** A load tender for human review, never a booking, award, staging item or event. */
  loadTenderCandidate?: {
    carrierCode: string;
    loadId: string;
    purchaseOrder: string;
    paymentMethod: 'PP';
    stops: { sequence: number; role: 'load' | 'unload'; party: string; date: string; weight: number; weightUnit: 'L'; pieces: number }[];
    totalWeight: number;
    totalPieces: number;
    simulated: true;
  };
  /** A despatch advice for human review, never a receipt, stock movement, staging item or booking. */
  despatchAdviceCandidate?: {
    documentId: string;
    documentDate: string;
    despatchedDate: string;
    purchaseOrder: string;
    shipFrom: string;
    shipTo: string;
    items: { line: number; productId: string; quantityDespatched: number; unit: 'PCE' }[];
    totalUnits: number;
    simulated: true;
  };
  /** A functional acknowledgement for human review, never recorded as accepted or rejected. */
  functionalAckCandidate?: {
    functionalGroup: string;
    groupControlNumber: string;
    acknowledgement: 'accepted' | 'accepted-with-errors' | 'partially-accepted' | 'rejected';
    transactionSetsIncluded: number;
    transactionSetsReceived: number;
    transactionSetsAccepted: number;
    simulated: true;
  };
  /** An ocean status for human review, never a milestone, staging item or booking. */
  oceanStatusCandidate?: {
    status: 'loaded-on-vessel';
    statusDate: string;
    statusTime: string;
    equipment: { id: string; type: string; condition: 'laden' };
    location: string;
    billOfLading: string;
    booking: string;
    vessel: { code: string; country: string; voyage: string; name: string };
    loadPort: { code: string; name: string; country: string };
    loadedDate: string;
    loadedTime: string;
    simulated: true;
  };
  /** An application error for human review, never a recorded error or acknowledgement. */
  applicationErrorCandidate?: {
    documentId: string;
    documentDate: string;
    outcome: 'application-error';
    originalReference: { qualifier: 'ON'; id: string };
    sender: string;
    error: { code: string; description: string; line: number };
    simulated: true;
  };
  /** A consolidation summary for human review, never a consolidation, staging item or booking. */
  consolidationSummaryCandidate?: {
    documentId: string;
    documentDate: string;
    journeyId: string;
    mode: 'road';
    equipment: { id: string; type: string };
    consignments: { line: number; id: string; packages: number; packageType: 'CT'; grossWeightKg: number }[];
    totalPackages: number;
    totalGrossWeightKg: number;
    simulated: true;
  };
  /** A bill of lading for human review, never a recorded bill of lading, staging item or booking. */
  billOfLadingCandidate?: {
    carrierCode: string;
    paymentMethod: 'PP';
    billOfLading: string;
    date: string;
    time: string;
    carrierReference: string;
    purchaseOrder: string;
    shipper: string;
    consignee: string;
    lines: { line: number; description: string; quantity: number; packageType: 'CT'; weightKg: number; freightClass: string }[];
    totalQuantity: number;
    totalWeightKg: number;
    simulated: true;
  };
  /** A forwarding schedule for human review, never a recorded schedule, staging item or booking. */
  scheduleCandidate?: {
    documentId: string;
    documentDate: string;
    voyage: string;
    mode: 'maritime';
    carrier: string;
    loadPort: { code: string; name: string };
    dischargePort: { code: string; name: string };
    departureDate: string;
    arrivalDate: string;
    simulated: true;
  };
  /** A container announcement for human review, never a release, return, staging item or booking. */
  announcementCandidate?: {
    documentId: string;
    documentDate: string;
    booking: string;
    carrier: string;
    releasePlace: { code: string; name: string };
    returnPlace: { code: string; name: string };
    releaseDate: string;
    returnDate: string;
    containers: { id: string; type: string }[];
    simulated: true;
  };
  /** An ocean booking request for human review, never a booking, staging item or acknowledgement. */
  bookingRequestCandidate?: {
    carrierCode: string;
    paymentMethod: 'PP';
    booking: string;
    purchaseOrder: string;
    shipper: string;
    consignee: string;
    loadPort: { code: string; name: string; country: string };
    dischargePort: { code: string; name: string; country: string };
    requestedShipDate: string;
    requestedDeliveryDate: string;
    equipment: { id: string; type: string; count: number }[];
    totalEquipment: number;
    simulated: true;
  };
  /** A transport instruction for human review, never a booking, award, staging item or event. */
  transportInstructionCandidate?: {
    instructionId: string;
    documentDate: string;
    shipmentDate: string;
    deliveryDate: string;
    purchaseOrder: string;
    journeyId: string;
    mode: 'road';
    consignor: string;
    consignee: string;
    loadPlace: { code: string; name: string };
    dischargePlace: { code: string; name: string };
    equipment: { id: string; type: string };
    items: { line: number; packages: number; packageType: 'CT'; grossWeightKg: number }[];
    totalPackages: number;
    totalGrossWeightKg: number;
    simulated: true;
  };
}
const sample214 = [
  'ISA*00*          *00*          *02*LBD            *ZZ*4PLOS          *261216*0600*U*00401*000000905*0*P*>',
  'GS*QM*LBD*4PLOS*20261216*0600*905*X*004010', 'ST*214*1001',
  'B10*LBD778899*SH1234*LBD', 'LX*1', 'AT7*AF*NS***20261216*0600*LT', 'MS1*INNSA**IN',
  'SE*6*1001', 'GE*1*905', 'IEA*1*000000905',
].join('~\n') + '~';
const sampleIftsta = [
  "UNA:+.? '", 'UNB+UNOA:1+HAPAG-LLOYD+XYZ-AG+261216:0600+15908', 'UNH+IFT1000+IFTSTA:D:99B:UN',
  'BGM+23+751615766000+9', 'CNI+1', 'STS+1+48', 'RFF+BM:HLCUXXX111111111',
  'DTM+334:202612160600:203', 'LOC+175+INNSA:::NAME', 'TDT+20+66W37+1++HLCU:172:166',
  'EQD+CN+HLXU1111111+45G1:102:5+++5', 'UNT+10+IFT1000', 'UNZ+1+15908',
].join("'\n") + "'";

function requireSandbox(workspace: Workspace) {
  if (workspace !== 'sandbox') throw new Error('Practice EDI is available only in the sandbox.');
}

/** A small synthetic message, available only in the sandbox. */
export function practiceEdiSample(workspace: Workspace, kind: PracticeEdiKind): { name: string; text: string; simulated: true } {
  requireSandbox(workspace);
  if (kind === 'x12-214') return { name: 'simulated-status-214.edi', text: sample214, simulated: true };
  if (kind === 'iftsta') return { name: 'simulated-status-iftsta.edi', text: sampleIftsta, simulated: true };
  if (kind === 'x12-990') return { name: 'simulated-tender-response-990.edi', simulated: true, text: [
    'ISA*00*          *00*          *02*LBD            *ZZ*4PLOS          *261216*0600*U*00401*000000905*0*P*>',
    'GS*GF*LBD*4PLOS*20261216*0600*905*X*004010', 'ST*990*1001', 'B1*LBD*SAMPLE-LOAD**A', 'SE*3*1001', 'GE*1*905', 'IEA*1*000000905',
  ].join('~\n') + '~' };
  if (kind === 'x12-945') return { name: 'simulated-warehouse-shipping-advice-945.edi', simulated: true, text: [
    'ISA*00*          *00*          *02*LBD            *ZZ*4PLOS          *261216*0600*U*00401*000000905*0*P*>',
    'GS*SW*LBD*4PLOS*20261216*0600*905*X*004010', 'ST*945*1001',
    'W06*A*SIM-ORDER-945*SIM-SHIPMENT-945***20261216', 'N1*ST*SIMULATED SHIP-TO',
    'LX*1', 'W12*CC*10*EA*SK*SIM-SKU-001', 'LX*2', 'W12*CC*5*EA*SK*SIM-SKU-002',
    'W03*15', 'SE*9*1001', 'GE*1*905', 'IEA*1*000000905',
  ].join('~\n') + '~' };
  if (kind === 'x12-856') return { name: 'simulated-ship-notice-856.edi', simulated: true, text: [
    'ISA*00*          *00*          *02*LBD            *ZZ*4PLOS          *261216*0600*U*00401*000000905*0*P*>',
    'GS*SH*LBD*4PLOS*20261216*0600*905*X*004010', 'ST*856*1001',
    'BSN*00*SIM-SHIPMENT-856*20261216*0600*0001', 'HL*1**S', 'N1*SF*SIMULATED SHIP-FROM', 'N1*ST*SIMULATED SHIP-TO',
    'HL*2*1*O', 'PRF*SIM-PO-856', 'HL*3*2*I', 'LIN*1*SK*SIM-SKU-001', 'SN1**10*EA',
    'HL*4*2*I', 'LIN*2*SK*SIM-SKU-002', 'SN1**5*EA', 'CTT*4', 'SE*15*1001', 'GE*1*905', 'IEA*1*000000905',
  ].join('~\n') + '~' };
  if (kind === 'x12-940') return { name: 'simulated-warehouse-shipping-order-940.edi', simulated: true, text: [
    'ISA*00*          *00*          *02*LBD            *ZZ*4PLOS          *261216*0600*U*00401*000000905*0*P*>',
    'GS*OW*LBD*4PLOS*20261216*0600*905*X*004010', 'ST*940*1001',
    'W05*N*SIM-ORDER-940', 'N9*PO*SIM-PO-940', 'G62*10*20261218', 'N1*ST*SIMULATED SHIP-TO',
    'LX*1', 'W01*10*EA*SK*SIM-SKU-001', 'LX*2', 'W01*5*EA*SK*SIM-SKU-002',
    'W03*15', 'SE*11*1001', 'GE*1*905', 'IEA*1*000000905',
  ].join('~\n') + '~' };
  if (kind === 'x12-204') return { name: 'simulated-load-tender-204.edi', simulated: true, text: [
    'ISA*00*          *00*          *02*LBD            *ZZ*4PLOS          *261216*0600*U*00401*000000905*0*P*>',
    'GS*SM*LBD*4PLOS*20261216*0600*905*X*004010', 'ST*204*1001',
    'B2**LBD**SIM-LOAD-204**PP', 'B2A*00', 'L11*SIM-PO-204*PO',
    'S5*1*LD*1500*L*15*PC', 'G62*37*20261218', 'N1*SH*SIMULATED SHIP-FROM',
    'S5*2*UL*1500*L*15*PC', 'G62*53*20261220', 'N1*CN*SIMULATED SHIP-TO',
    'L3*1500*G', 'SE*12*1001', 'GE*1*905', 'IEA*1*000000905',
  ].join('~\n') + '~' };
  if (kind === 'desadv') return { name: 'simulated-despatch-advice-desadv.edi', simulated: true, text: [
    "UNA:+.? '", 'UNB+UNOA:1+SIMULATED-SENDER+SIMULATED-RECEIVER+261216:0600+15908', 'UNH+DES1000+DESADV:D:96A:UN',
    'BGM+351+SIM-DESPATCH-DESADV+9', 'DTM+137:20261216:102', 'DTM+11:20261216:102', 'RFF+ON:SIM-PO-DESADV',
    'NAD+SU+++SIMULATED SHIP-FROM', 'NAD+DP+++SIMULATED SHIP-TO', 'CPS+1',
    'LIN+1++SIM-SKU-001:SA', 'QTY+12:10:PCE', 'LIN+2++SIM-SKU-002:SA', 'QTY+12:5:PCE',
    'CNT+2:2', 'UNT+14+DES1000', 'UNZ+1+15908',
  ].join("'\n") + "'" };
  if (kind === 'iftmin') return { name: 'simulated-transport-instruction-iftmin.edi', simulated: true, text: [
    "UNA:+.? '", 'UNB+UNOA:1+SIMULATED-SENDER+SIMULATED-RECEIVER+261216:0600+15908', 'UNH+MIN1000+IFTMIN:D:99B:UN',
    'BGM+340+SIM-INSTRUCTION-IFTMIN+9', 'DTM+137:20261216:102', 'DTM+10:20261218:102', 'DTM+2:20261220:102',
    'RFF+ON:SIM-PO-IFTMIN', 'TDT+20+SIM-JOURNEY-IFTMIN+3',
    'NAD+CZ+++SIMULATED CONSIGNOR', 'NAD+CN+++SIMULATED CONSIGNEE',
    'LOC+9+INBOM:::SIMULATED LOAD PLACE', 'LOC+11+INDEL:::SIMULATED DISCHARGE PLACE',
    'EQD+CN+SIMU1234567+45G1',
    'GID+1+10:CT', 'MEA+AAE+G+KGM:1000', 'GID+2+5:CT', 'MEA+AAE+G+KGM:500',
    'CNT+2:2', 'CNT+7:1500', 'UNT+19+MIN1000', 'UNZ+1+15908',
  ].join("'\n") + "'" };
  if (kind === 'x12-997') return { name: 'simulated-functional-acknowledgement-997.edi', simulated: true, text: [
    'ISA*00*          *00*          *02*LBD            *ZZ*4PLOS          *261216*0600*U*00401*000000905*0*P*>',
    'GS*FA*LBD*4PLOS*20261216*0600*905*X*004010', 'ST*997*1001',
    'AK1*SM*905', 'AK9*A*1*1*1', 'SE*4*1001', 'GE*1*905', 'IEA*1*000000905',
  ].join('~\n') + '~' };
  if (kind === 'x12-315') return { name: 'simulated-ocean-status-315.edi', simulated: true, text: [
    'ISA*00*          *00*          *02*LBD            *ZZ*4PLOS          *261216*0600*U*00401*000000905*0*P*>',
    'GS*QO*LBD*4PLOS*20261216*0600*905*X*004010', 'ST*315*1001',
    'B4***AE*20261216*0600**SIMU*1234567*L*45G1*INNSA*UN',
    'N9*BM*SIM-BOL-315', 'N9*BN*SIM-BOOKING-315',
    'Q2*SIM001*IN*******SIMVOY1****SIMULATED VESSEL',
    'R4*L*UN*INNSA*SIMULATED LOAD PORT*IN', 'DTM*140*20261216*0600*LT',
    'SE*8*1001', 'GE*1*905', 'IEA*1*000000905',
  ].join('~\n') + '~' };
  if (kind === 'aperak') return { name: 'simulated-application-error-aperak.edi', simulated: true, text: [
    "UNA:+.? '", 'UNB+UNOA:1+SIMULATED-SENDER+SIMULATED-RECEIVER+261216:0600+15908', 'UNH+APE1000+APERAK:D:96A:UN',
    'BGM+313+SIM-APERAK-001+9', 'DTM+137:20261216:102', 'RFF+ON:SIM-PO-APERAK',
    'NAD+MS+++SIMULATED MESSAGE SENDER', 'ERC+SIM001', 'FTX+AAO+++SIMULATED APPLICATION ERROR',
    'RFF+LI:1', 'UNT+9+APE1000', 'UNZ+1+15908',
  ].join("'\n") + "'" };
  if (kind === 'ifcsum') return { name: 'simulated-consolidation-summary-ifcsum.edi', simulated: true, text: [
    "UNA:+.? '", 'UNB+UNOA:1+SIMULATED-SENDER+SIMULATED-RECEIVER+261216:0600+15908', 'UNH+IFC1000+IFCSUM:D:93A:UN',
    'BGM+87+SIM-CONSOLIDATION-001+9', 'DTM+137:20261216:102', 'TDT+20+SIM-JOURNEY-IFCSUM+3',
    'EQD+CN+SIMU1234567+45G1',
    'CNI+1+SIM-CONSIGNMENT-001', 'GID+1+10:CT', 'MEA+AAE+G+KGM:1000',
    'CNI+2+SIM-CONSIGNMENT-002', 'GID+1+5:CT', 'MEA+AAE+G+KGM:500',
    'CNT+2:2', 'CNT+7:1500', 'UNT+14+IFC1000', 'UNZ+1+15908',
  ].join("'\n") + "'" };
  if (kind === 'x12-211') return { name: 'simulated-bill-of-lading-211.edi', simulated: true, text: [
    'ISA*00*          *00*          *02*LBD            *ZZ*4PLOS          *261216*0600*U*00401*000000905*0*P*>',
    'GS*BL*LBD*4PLOS*20261216*0600*905*X*004010', 'ST*211*1001',
    'BOL*SIMC*PP*SIM-BOL-211*20261216*0600*SIM-PRO-211', 'B2A*00', 'L11*SIM-PO-211*PO',
    'N1*SH*SIMULATED SHIPPER', 'N1*CN*SIMULATED CONSIGNEE',
    'AT1*1', 'AT4*SIMULATED GOODS ONE', 'AT2*10*CT*1000*K*70',
    'AT1*2', 'AT4*SIMULATED GOODS TWO', 'AT2*5*CT*500*K*70',
    'SE*13*1001', 'GE*1*905', 'IEA*1*000000905',
  ].join('~\n') + '~' };
  if (kind === 'iftsai') return { name: 'simulated-forwarding-schedule-iftsai.edi', simulated: true, text: [
    "UNA:+.? '", 'UNB+UNOA:1+SIMULATED-SENDER+SIMULATED-RECEIVER+261216:0600+15908', 'UNH+SAI1000+IFTSAI:D:00B:UN',
    'BGM+751+SIM-SCHEDULE-001+9', 'DTM+137:20261216:102', 'TDT+20+SIMVOY1+1',
    'NAD+CA+++SIMULATED CARRIER',
    'LOC+9+INNSA:::SIMULATED LOAD PORT', 'LOC+11+INMUN:::SIMULATED DISCHARGE PORT',
    'DTM+133:20261218:102', 'DTM+132:20261220:102',
    'UNT+10+SAI1000', 'UNZ+1+15908',
  ].join("'\n") + "'" };
  if (kind === 'coparn') return { name: 'simulated-container-announcement-coparn.edi', simulated: true, text: [
    "UNA:+.? '", 'UNB+UNOA:1+SIMULATED-SENDER+SIMULATED-RECEIVER+261216:0600+15908', 'UNH+COP1000+COPARN:D:95B:UN',
    'BGM+610+SIM-COPARN-001+9', 'DTM+137:20261216:102', 'RFF+BN:SIM-BOOKING-COPARN',
    'NAD+CA+++SIMULATED CARRIER',
    'LOC+9+INNSA:::SIMULATED RELEASE DEPOT', 'LOC+11+INMUN:::SIMULATED RETURN DEPOT',
    'DTM+10:20261218:102', 'DTM+2:20261225:102',
    'EQD+CN+SIMU1234567+45G1', 'EQD+CN+SIMU7654321+22G1',
    'CNT+2:2', 'UNT+13+COP1000', 'UNZ+1+15908',
  ].join("'\n") + "'" };
  if (kind === 'x12-300') return { name: 'simulated-ocean-booking-request-300.edi', simulated: true, text: [
    'ISA*00*          *00*          *02*LBD            *ZZ*4PLOS          *261216*0600*U*00401*000000905*0*P*>',
    'GS*BO*LBD*4PLOS*20261216*0600*905*X*004010', 'ST*300*1001',
    'B2**SIMC**SIM-BOOKING-300**PP', 'N9*PO*SIM-PO-300',
    'N1*SH*SIMULATED SHIPPER', 'N1*CN*SIMULATED CONSIGNEE',
    'R4*L*UN*INNSA*SIMULATED LOAD PORT*IN', 'R4*D*UN*INMUN*SIMULATED DISCHARGE PORT*IN',
    'DTM*010*20261218', 'DTM*002*20261225',
    'N7*SIMU1234567*45G1*2', 'N7*SIMU7654321*22G1*1',
    'SE*12*1001', 'GE*1*905', 'IEA*1*000000905',
  ].join('~\n') + '~' };
  if (kind === 'x12-210') return { name: 'simulated-invoice-210.edi', simulated: true, text: [
    'ISA*00*          *00*          *02*LBD            *ZZ*4PLOS          *261216*0600*U*00401*000000905*0*P*>',
    'GS*IM*LBD*4PLOS*20261216*0600*905*X*004010', 'ST*210*1001',
    'B3**SIMINV210*SAMPLE-REF*PP**20261214*45000**20261214*035*LBD', 'C3*USD', 'LX*1',
    'L1*1*350*FR*35000****400****Linehaul', 'L1*2***10000****FUE****Fuel surcharge', 'L3*****45000', 'SE*8*1001', 'GE*1*905', 'IEA*1*000000905',
  ].join('~\n') + '~' };
  return { name: 'simulated-invoice-invoic.edi', simulated: true, text: [
    "UNA:+.? '", 'UNB+UNOA:1+HAPAG-LLOYD+XYZ-AG+261216:0600+15908', 'UNH+INV1000+INVOIC:D:99B:UN',
    'BGM+380+SIMINV001+9', 'DTM+137:20261215:102', 'CUX+2:USD:4', 'NAD+CA+HLCU::166', 'RFF+BM:SAMPLE-REF',
    'LIN+1++OF', 'IMD+F++:::Ocean freight', 'MOA+203:1450.00', 'UNS+S', 'MOA+77:1450.00', 'UNT+12+INV1000', 'UNZ+1+15908',
  ].join("'\n") + "'" };

}

/** A simulated 990 bound to a practice load and carrier. Delimiters are refused, never interpolated. */
export function practiceEdi990Sample(workspace: Workspace, loadRef: string, carrierCode: string, response: 'accepted' | 'rejected') {
  requireSandbox(workspace);
  if (!/^[A-Za-z0-9._/-]{1,40}$/.test(loadRef) || !/^[A-Za-z0-9]{2,10}$/.test(carrierCode) || (response !== 'accepted' && response !== 'rejected')) throw new Error('The practice load reference or carrier code cannot be represented in this sample.');
  const file = practiceEdiSample(workspace, 'x12-990');
  return { ...file, text: file.text.replace('B1*LBD*SAMPLE-LOAD**A', `B1*${carrierCode}*${loadRef}**${response === 'accepted' ? 'A' : 'D'}`) };
}

/**
 * A narrow synthetic 945: ST, W06, N1 (ship-to), one or more LX/W12 items, W03, SE, and nothing else.
 * Only the reporting code, item status, unit and product qualifier in the sample are read; every other
 * segment, element or code is refused for review rather than guessed. The result is a dispatch
 * candidate for a person: no event, staging item, stock movement or booking is produced.
 */
function readPractice945(segments: Seg[]): PracticeEdiResult {
  const reject = (reason: string): PracticeEdiResult => ({ format: 'X12 945', status: 'rejected', reason, events: [], staging: null, counts: { milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 } });
  if (!/^ST,W06,N1,(LX,W12,)+W03,SE$/.test(segments.map(tag).join(',')))
    return reject('Practice 945 supports only ST, W06, N1, LX, W12, W03 and SE; other segments need review.');
  if (segments.some(s => s.some(e => e.length > 1 && e.slice(1).some(c => c.trim()))))
    return reject('Practice 945 does not support component elements; they need review.');
  const extra = (s: Seg, from: number) => s.slice(from).some(e => e.some(c => c.trim()));
  const whole = (v: string) => (/^[1-9]\d*$/.test(v) && Number.isSafeInteger(Number(v)) ? Number(v) : 0);
  const w06 = segments[1], depositorOrder = el(w06, 2), warehouseShipmentId = el(w06, 3), date = el(w06, 6);
  const day = /^(\d{4})(\d{2})(\d{2})$/.exec(date);
  const shipped = day ? new Date(Date.UTC(Number(day[1]), Number(day[2]) - 1, Number(day[3]))) : null;
  if (el(w06, 1) !== 'A' || !depositorOrder || !warehouseShipmentId || el(w06, 4) || el(w06, 5) || extra(w06, 7)
    || !shipped || shipped.getUTCFullYear() !== Number(day![1]) || shipped.getUTCMonth() !== Number(day![2]) - 1 || shipped.getUTCDate() !== Number(day![3]))
    return reject('Unsupported or incomplete W06 header.');
  const n1 = segments[2], shipTo = el(n1, 2);
  if (el(n1, 1) !== 'ST' || !shipTo || extra(n1, 3)) return reject('Unsupported or incomplete N1 ship-to.');
  const items: NonNullable<PracticeEdiResult['dispatchCandidate']>['items'] = [];
  for (let i = 3; i < segments.length - 2; i += 2) {
    const lx = segments[i], w12 = segments[i + 1], line = whole(el(lx, 1)), quantityShipped = whole(el(w12, 2)), productId = el(w12, 5);
    if (line !== items.length + 1 || extra(lx, 2) || el(w12, 1) !== 'CC' || !quantityShipped || el(w12, 3) !== 'EA'
      || el(w12, 4) !== 'SK' || !productId || extra(w12, 6) || items.some(item => item.productId === productId))
      return reject('Unsupported or incomplete LX/W12 item detail.');
    items.push({ line, productId, quantityShipped, unit: 'EA' });
  }
  const w03 = segments[segments.length - 2], totalUnits = whole(el(w03, 1));
  if (!totalUnits || extra(w03, 2)) return reject('Unsupported or incomplete W03 total.');
  if (totalUnits !== items.reduce((sum, item) => sum + item.quantityShipped, 0))
    return reject('W03 total does not match the W12 quantities shipped.');
  return {
    format: 'X12 945', status: 'ok', events: [], staging: null,
    counts: { milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 },
    dispatchCandidate: {
      depositorOrder, warehouseShipmentId, shipTo,
      shippedDate: `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}`,
      items, totalUnits, simulated: true,
    },
  };
}

/**
 * A narrow synthetic 856: shipment HL with ship-from/ship-to, one order HL with its PO, then item
 * HL/LIN/SN1 lines and a CTT count of HL segments. Only the codes in the sample are read; every
 * other segment, element, hierarchy or code is refused. The result is a candidate for a person:
 * no event, staging item, receipt or booking is produced.
 */
function readPractice856(segments: Seg[]): PracticeEdiResult {
  const reject = (reason: string): PracticeEdiResult => ({ format: 'X12 856', status: 'rejected', reason, events: [], staging: null, counts: { milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 } });
  if (!/^ST,BSN,HL,N1,N1,HL,PRF,(HL,LIN,SN1,)+CTT,SE$/.test(segments.map(tag).join(',')))
    return reject('Practice 856 supports only ST, BSN, HL, N1, PRF, LIN, SN1, CTT and SE; other segments need review.');
  if (segments.some(s => s.some(e => e.length > 1 && e.slice(1).some(c => c.trim()))))
    return reject('Practice 856 does not support component elements; they need review.');
  const extra = (s: Seg, from: number) => s.slice(from).some(e => e.some(c => c.trim()));
  const whole = (v: string) => (/^[1-9]\d*$/.test(v) && Number.isSafeInteger(Number(v)) ? Number(v) : 0);
  const bsn = segments[1], shipmentId = el(bsn, 2), date = el(bsn, 3), time = el(bsn, 4);
  const day = /^(\d{4})(\d{2})(\d{2})$/.exec(date);
  const shipped = day ? new Date(Date.UTC(Number(day[1]), Number(day[2]) - 1, Number(day[3]))) : null;
  if (el(bsn, 1) !== '00' || !shipmentId || !/^([01]\d|2[0-3])[0-5]\d$/.test(time) || el(bsn, 5) !== '0001' || extra(bsn, 6)
    || !shipped || shipped.getUTCFullYear() !== Number(day![1]) || shipped.getUTCMonth() !== Number(day![2]) - 1 || shipped.getUTCDate() !== Number(day![3]))
    return reject('Unsupported or incomplete BSN header.');
  const hl = (s: Seg, id: number, parent: string, level: string) =>
    whole(el(s, 1)) === id && el(s, 2) === parent && el(s, 3) === level && !extra(s, 4);
  if (!hl(segments[2], 1, '', 'S')) return reject('Unsupported shipment HL level.');
  const shipFrom = el(segments[3], 2), shipTo = el(segments[4], 2);
  if (el(segments[3], 1) !== 'SF' || !shipFrom || extra(segments[3], 3)
    || el(segments[4], 1) !== 'ST' || !shipTo || extra(segments[4], 3))
    return reject('Unsupported or incomplete N1 ship-from/ship-to.');
  if (!hl(segments[5], 2, '1', 'O')) return reject('Unsupported order HL level.');
  const purchaseOrder = el(segments[6], 1);
  if (!purchaseOrder || extra(segments[6], 2)) return reject('Unsupported or incomplete PRF purchase order.');
  const items: NonNullable<PracticeEdiResult['shipNoticeCandidate']>['items'] = [];
  for (let i = 7; i < segments.length - 2; i += 3) {
    const line = items.length + 1, lin = segments[i + 1], sn1 = segments[i + 2];
    const productId = el(lin, 3), quantityShipped = whole(el(sn1, 2));
    if (!hl(segments[i], line + 2, '2', 'I') || whole(el(lin, 1)) !== line || el(lin, 2) !== 'SK' || !productId || extra(lin, 4)
      || el(sn1, 1) || !quantityShipped || el(sn1, 3) !== 'EA' || extra(sn1, 4)
      || items.some(item => item.productId === productId))
      return reject('Unsupported or incomplete HL/LIN/SN1 item detail.');
    items.push({ line, productId, quantityShipped, unit: 'EA' });
  }
  const ctt = segments[segments.length - 2];
  if (whole(el(ctt, 1)) !== items.length + 2 || extra(ctt, 2))
    return reject('CTT does not count the HL segments in the notice.');
  return {
    format: 'X12 856', status: 'ok', events: [], staging: null,
    counts: { milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 },
    shipNoticeCandidate: {
      shipmentId, shippedDate: `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}`,
      shipFrom, shipTo, purchaseOrder, items,
      totalUnits: items.reduce((sum, item) => sum + item.quantityShipped, 0), simulated: true,
    },
  };
}

/**
 * A narrow synthetic 940: ST, W05, N9 (purchase order), G62 (requested ship date), N1 (ship-to),
 * one or more LX/W01 items, W03, SE, and nothing else. Only the reporting code, reference and date
 * qualifiers, unit and product qualifier in the sample are read; every other segment, element or
 * code is refused for review rather than guessed. The result is a shipping-order candidate for a
 * person: no event, staging item, stock movement or booking is produced.
 */
function readPractice940(segments: Seg[]): PracticeEdiResult {
  const reject = (reason: string): PracticeEdiResult => ({ format: 'X12 940', status: 'rejected', reason, events: [], staging: null, counts: { milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 } });
  if (!/^ST,W05,N9,G62,N1,(LX,W01,)+W03,SE$/.test(segments.map(tag).join(',')))
    return reject('Practice 940 supports only ST, W05, N9, G62, N1, LX, W01, W03 and SE; other segments need review.');
  if (segments.some(s => s.some(e => e.length > 1 && e.slice(1).some(c => c.trim()))))
    return reject('Practice 940 does not support component elements; they need review.');
  const extra = (s: Seg, from: number) => s.slice(from).some(e => e.some(c => c.trim()));
  const whole = (v: string) => (/^[1-9]\d*$/.test(v) && Number.isSafeInteger(Number(v)) ? Number(v) : 0);
  const w05 = segments[1], orderId = el(w05, 2);
  if (el(w05, 1) !== 'N' || !orderId || extra(w05, 3)) return reject('Unsupported or incomplete W05 header.');
  const n9 = segments[2], purchaseOrder = el(n9, 2);
  if (el(n9, 1) !== 'PO' || !purchaseOrder || extra(n9, 3)) return reject('Unsupported or incomplete N9 purchase order.');
  const g62 = segments[3], date = el(g62, 2);
  const day = /^(\d{4})(\d{2})(\d{2})$/.exec(date);
  const requested = day ? new Date(Date.UTC(Number(day[1]), Number(day[2]) - 1, Number(day[3]))) : null;
  if (el(g62, 1) !== '10' || extra(g62, 3)
    || !requested || requested.getUTCFullYear() !== Number(day![1]) || requested.getUTCMonth() !== Number(day![2]) - 1 || requested.getUTCDate() !== Number(day![3]))
    return reject('Unsupported or incomplete G62 requested ship date.');
  const n1 = segments[4], shipTo = el(n1, 2);
  if (el(n1, 1) !== 'ST' || !shipTo || extra(n1, 3)) return reject('Unsupported or incomplete N1 ship-to.');
  const items: NonNullable<PracticeEdiResult['shippingOrderCandidate']>['items'] = [];
  for (let i = 5; i < segments.length - 2; i += 2) {
    const lx = segments[i], w01 = segments[i + 1], line = whole(el(lx, 1)), quantityOrdered = whole(el(w01, 1)), productId = el(w01, 4);
    if (line !== items.length + 1 || extra(lx, 2) || !quantityOrdered || el(w01, 2) !== 'EA'
      || el(w01, 3) !== 'SK' || !productId || extra(w01, 5) || items.some(item => item.productId === productId))
      return reject('Unsupported or incomplete LX/W01 item detail.');
    items.push({ line, productId, quantityOrdered, unit: 'EA' });
  }
  const w03 = segments[segments.length - 2], totalUnits = whole(el(w03, 1));
  if (!totalUnits || extra(w03, 2)) return reject('Unsupported or incomplete W03 total.');
  if (totalUnits !== items.reduce((sum, item) => sum + item.quantityOrdered, 0))
    return reject('W03 total does not match the W01 quantities ordered.');
  return {
    format: 'X12 940', status: 'ok', events: [], staging: null,
    counts: { milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 },
    shippingOrderCandidate: {
      orderId, purchaseOrder, shipTo,
      requestedShipDate: `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}`,
      items, totalUnits, simulated: true,
    },
  };
}

/**
 * A narrow synthetic 204: ST, B2, B2A, L11 (purchase order), two or more S5/G62/N1 stops
 * (load first, unload last), L3, SE, and nothing else. Only the purpose, payment, reference,
 * stop, date, party, weight and piece codes in the sample are read; every other segment,
 * element or code is refused for review rather than guessed. The loaded and unloaded weights
 * must each match the L3 total and the loaded and unloaded pieces must match each other.
 * The result is a load-tender candidate for a person: no event, staging item, booking or
 * award is produced.
 */
function readPractice204(segments: Seg[]): PracticeEdiResult {
  const reject = (reason: string): PracticeEdiResult => ({ format: 'X12 204', status: 'rejected', reason, events: [], staging: null, counts: { milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 } });
  if (!/^ST,B2,B2A,L11,(S5,G62,N1,){2,}L3,SE$/.test(segments.map(tag).join(',')))
    return reject('Practice 204 supports only ST, B2, B2A, L11, S5, G62, N1, L3 and SE; other segments need review.');
  if (segments.some(s => s.some(e => e.length > 1 && e.slice(1).some(c => c.trim()))))
    return reject('Practice 204 does not support component elements; they need review.');
  const extra = (s: Seg, from: number) => s.slice(from).some(e => e.some(c => c.trim()));
  const whole = (v: string) => (/^[1-9]\d*$/.test(v) && Number.isSafeInteger(Number(v)) ? Number(v) : 0);
  const id = (v: string) => /^[A-Za-z0-9][A-Za-z0-9-]{0,29}$/.test(v);
  const b2 = segments[1], carrierCode = el(b2, 2), loadId = el(b2, 4);
  if (el(b2, 1) || !/^[A-Z]{2,4}$/.test(carrierCode) || el(b2, 3) || !id(loadId) || el(b2, 5) || el(b2, 6) !== 'PP' || extra(b2, 7))
    return reject('Unsupported or incomplete B2 header.');
  if (el(segments[2], 1) !== '00' || extra(segments[2], 2))
    return reject('Practice 204 reads only an original tender (B2A 00); updates and cancellations need review.');
  const l11 = segments[3], purchaseOrder = el(l11, 1);
  if (!id(purchaseOrder) || purchaseOrder === loadId || el(l11, 2) !== 'PO' || extra(l11, 3))
    return reject('Unsupported or incomplete L11 purchase order.');
  const stops: NonNullable<PracticeEdiResult['loadTenderCandidate']>['stops'] = [];
  for (let i = 4; i < segments.length - 2; i += 3) {
    const s5 = segments[i], g62 = segments[i + 1], n1 = segments[i + 2];
    const sequence = stops.length + 1, code = el(s5, 2), weight = whole(el(s5, 3)), pieces = whole(el(s5, 5));
    const date = el(g62, 2), party = el(n1, 2);
    const day = /^(\d{4})(\d{2})(\d{2})$/.exec(date);
    const when = day ? new Date(Date.UTC(Number(day[1]), Number(day[2]) - 1, Number(day[3]))) : null;
    if (whole(el(s5, 1)) !== sequence || (code !== 'LD' && code !== 'UL') || !weight || el(s5, 4) !== 'L'
      || !pieces || el(s5, 6) !== 'PC' || extra(s5, 7)
      || el(g62, 1) !== (code === 'LD' ? '37' : '53') || extra(g62, 3)
      || !when || when.getUTCFullYear() !== Number(day![1]) || when.getUTCMonth() !== Number(day![2]) - 1 || when.getUTCDate() !== Number(day![3])
      || (stops.length > 0 && date < stops[stops.length - 1].date.replaceAll('-', ''))
      || el(n1, 1) !== (code === 'LD' ? 'SH' : 'CN') || !/^[A-Za-z0-9][A-Za-z0-9 .&-]{0,59}$/.test(party) || extra(n1, 3))
      return reject('Unsupported or incomplete S5/G62/N1 stop detail.');
    const stop = {
      sequence, role: code === 'LD' ? 'load' as const : 'unload' as const, party,
      date: `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}`, weight, weightUnit: 'L' as const, pieces,
    };
    if (stops.some(s => s.role === stop.role && s.party === stop.party && s.date === stop.date))
      return reject('Practice 204 stops must not repeat the same role, party and date.');
    stops.push(stop);
  }
  if (stops[0].role !== 'load' || stops[stops.length - 1].role !== 'unload')
    return reject('Practice 204 stops must start with a load and end with an unload.');
  const l3 = segments[segments.length - 2], totalWeight = whole(el(l3, 1));
  if (!totalWeight || el(l3, 2) !== 'G' || extra(l3, 3)) return reject('Unsupported or incomplete L3 total.');
  const sum = (role: 'load' | 'unload', field: 'weight' | 'pieces') =>
    stops.filter(s => s.role === role).reduce((total, s) => total + s[field], 0);
  if (sum('load', 'weight') !== totalWeight || sum('unload', 'weight') !== totalWeight)
    return reject('L3 total does not match the loaded and unloaded stop weights.');
  if (sum('load', 'pieces') !== sum('unload', 'pieces'))
    return reject('Loaded and unloaded stop pieces do not match.');
  return {
    format: 'X12 204', status: 'ok', events: [], staging: null,
    counts: { milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 },
    loadTenderCandidate: {
      carrierCode, loadId, purchaseOrder, paymentMethod: 'PP', stops,
      totalWeight, totalPieces: sum('load', 'pieces'), simulated: true,
    },
  };
}

/**
 * A narrow synthetic DESADV, the EDIFACT counterpart of the 856: BGM header, document and
 * despatch DTM dates, RFF purchase order, NAD supplier and delivery party, one CPS level, then
 * LIN/QTY items and a CNT count of line items. Only the codes in the sample are read; every
 * other segment, element, component or code is refused. The result is a candidate for a person:
 * no event, staging item, receipt, stock movement or booking is produced.
 */
function readPracticeDesadv(segments: Seg[]): PracticeEdiResult {
  const reject = (reason: string): PracticeEdiResult => ({ format: 'DESADV', status: 'rejected', reason, events: [], staging: null, counts: { milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 } });
  if (!/^UNH,BGM,DTM,DTM,RFF,NAD,NAD,CPS,(LIN,QTY,)+CNT,UNT$/.test(segments.map(tag).join(',')))
    return reject('Practice DESADV supports only UNH, BGM, DTM, RFF, NAD, CPS, LIN, QTY, CNT and UNT; other segments need review.');
  const extra = (s: Seg, from: number) => s.slice(from).some(e => e.some(c => c.trim()));
  const whole = (v: string) => (/^[1-9]\d*$/.test(v) && Number.isSafeInteger(Number(v)) ? Number(v) : 0);
  const id = (v: string) => /^[A-Za-z0-9][A-Za-z0-9-]{0,29}$/.test(v);
  const plain = (s: Seg, i: number) => (s[i]?.length ?? 0) <= 1;
  const unh = segments[0];
  if (!id(el(unh, 1)) || el(unh, 2, 0) !== 'DESADV' || el(unh, 2, 1) !== 'D' || el(unh, 2, 2) !== '96A'
    || el(unh, 2, 3) !== 'UN' || (unh[2]?.length ?? 0) !== 4 || extra(unh, 3))
    return reject('Unsupported UNH message header.');
  const bgm = segments[1], documentId = el(bgm, 2);
  if (!plain(bgm, 1) || el(bgm, 1) !== '351' || !plain(bgm, 2) || !id(documentId)
    || !plain(bgm, 3) || el(bgm, 3) !== '9' || extra(bgm, 4))
    return reject('Unsupported or incomplete BGM header.');
  const dateOf = (s: Seg, qualifier: string): string => {
    const date = el(s, 1, 1);
    const day = /^(\d{4})(\d{2})(\d{2})$/.exec(date);
    const when = day ? new Date(Date.UTC(Number(day[1]), Number(day[2]) - 1, Number(day[3]))) : null;
    return el(s, 1, 0) === qualifier && el(s, 1, 2) === '102' && (s[1]?.length ?? 0) === 3 && !extra(s, 2)
      && when && when.getUTCFullYear() === Number(day![1]) && when.getUTCMonth() === Number(day![2]) - 1
      && when.getUTCDate() === Number(day![3]) ? date : '';
  };
  const documentDate = dateOf(segments[2], '137'), despatchedDate = dateOf(segments[3], '11');
  if (!documentDate || !despatchedDate || despatchedDate < documentDate)
    return reject('Unsupported, incomplete or backwards DTM document/despatch dates.');
  const rff = segments[4], purchaseOrder = el(rff, 1, 1);
  if (el(rff, 1, 0) !== 'ON' || (rff[1]?.length ?? 0) !== 2 || !id(purchaseOrder)
    || purchaseOrder === documentId || extra(rff, 2))
    return reject('Unsupported or incomplete RFF purchase order.');
  const party = (s: Seg, qualifier: string): string => {
    const name = el(s, 4);
    return plain(s, 1) && el(s, 1) === qualifier && !el(s, 2) && !el(s, 3) && plain(s, 4)
      && /^[A-Za-z0-9][A-Za-z0-9 .&-]{0,59}$/.test(name) && !extra(s, 5) ? name : '';
  };
  const shipFrom = party(segments[5], 'SU'), shipTo = party(segments[6], 'DP');
  if (!shipFrom || !shipTo) return reject('Unsupported or incomplete NAD supplier/delivery party.');
  const cps = segments[7];
  if (!plain(cps, 1) || el(cps, 1) !== '1' || extra(cps, 2))
    return reject('Unsupported CPS hierarchy level.');
  const items: NonNullable<PracticeEdiResult['despatchAdviceCandidate']>['items'] = [];
  for (let i = 8; i < segments.length - 2; i += 2) {
    const lin = segments[i], qty = segments[i + 1], line = items.length + 1;
    const productId = el(lin, 3, 0), quantityDespatched = whole(el(qty, 1, 1));
    if (!plain(lin, 1) || whole(el(lin, 1)) !== line || el(lin, 2) || !id(productId)
      || el(lin, 3, 1) !== 'SA' || (lin[3]?.length ?? 0) !== 2 || extra(lin, 4)
      || el(qty, 1, 0) !== '12' || !quantityDespatched || el(qty, 1, 2) !== 'PCE'
      || (qty[1]?.length ?? 0) !== 3 || extra(qty, 2)
      || items.some(item => item.productId === productId))
      return reject('Unsupported or incomplete LIN/QTY item detail.');
    items.push({ line, productId, quantityDespatched, unit: 'PCE' });
  }
  const cnt = segments[segments.length - 2];
  if (el(cnt, 1, 0) !== '2' || whole(el(cnt, 1, 1)) !== items.length
    || (cnt[1]?.length ?? 0) !== 2 || extra(cnt, 2))
    return reject('CNT does not count the LIN line items in the advice.');
  const unt = segments[segments.length - 1];
  if (!plain(unt, 1) || whole(el(unt, 1)) !== segments.length || !plain(unt, 2)
    || el(unt, 2) !== el(unh, 1) || extra(unt, 3))
    return reject('Unsupported or incomplete UNT trailer.');
  const totalUnits = items.reduce((sum, item) => sum + item.quantityDespatched, 0);
  if (!Number.isSafeInteger(totalUnits)) return reject('QTY quantities despatched overflow the total.');
  const iso = (date: string) => `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}`;
  return {
    format: 'DESADV', status: 'ok', events: [], staging: null,
    counts: { milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 },
    despatchAdviceCandidate: {
      documentId, documentDate: iso(documentDate), despatchedDate: iso(despatchedDate),
      purchaseOrder, shipFrom, shipTo, items, totalUnits, simulated: true,
    },
  };
}

/**
 * A narrow synthetic IFTMIN, the EDIFACT counterpart of the 204 load tender: BGM header,
 * document, requested shipment and requested delivery DTM dates, RFF purchase order, TDT main
 * carriage by road, NAD consignor and consignee, LOC load and discharge places, one EQD
 * container, then GID/MEA goods items and CNT line-item and gross-weight totals. Only the codes
 * in the sample are read; every other segment, element, component or code is refused. The
 * result is a candidate for a person: no event, staging item, booking or award is produced.
 */
function readPracticeIftmin(segments: Seg[]): PracticeEdiResult {
  const reject = (reason: string): PracticeEdiResult => ({ format: 'IFTMIN', status: 'rejected', reason, events: [], staging: null, counts: { milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 } });
  if (!/^UNH,BGM,DTM,DTM,DTM,RFF,TDT,NAD,NAD,LOC,LOC,EQD,(GID,MEA,)+CNT,CNT,UNT$/.test(segments.map(tag).join(',')))
    return reject('Practice IFTMIN supports only UNH, BGM, DTM, RFF, TDT, NAD, LOC, EQD, GID, MEA, CNT and UNT; other segments need review.');
  const extra = (s: Seg, from: number) => s.slice(from).some(e => e.some(c => c.trim()));
  const whole = (v: string) => (/^[1-9]\d*$/.test(v) && Number.isSafeInteger(Number(v)) ? Number(v) : 0);
  const id = (v: string) => /^[A-Za-z0-9][A-Za-z0-9-]{0,29}$/.test(v);
  const plain = (s: Seg, i: number) => (s[i]?.length ?? 0) <= 1;
  const name = (v: string) => /^[A-Za-z0-9][A-Za-z0-9 .&-]{0,59}$/.test(v);
  const unh = segments[0];
  if (!id(el(unh, 1)) || el(unh, 2, 0) !== 'IFTMIN' || el(unh, 2, 1) !== 'D' || el(unh, 2, 2) !== '99B'
    || el(unh, 2, 3) !== 'UN' || (unh[2]?.length ?? 0) !== 4 || extra(unh, 3))
    return reject('Unsupported UNH message header.');
  const bgm = segments[1], instructionId = el(bgm, 2);
  if (!plain(bgm, 1) || el(bgm, 1) !== '340' || !plain(bgm, 2) || !id(instructionId)
    || !plain(bgm, 3) || el(bgm, 3) !== '9' || extra(bgm, 4))
    return reject('Unsupported or incomplete BGM header.');
  const dateOf = (s: Seg, qualifier: string): string => {
    const date = el(s, 1, 1);
    const day = /^(\d{4})(\d{2})(\d{2})$/.exec(date);
    const when = day ? new Date(Date.UTC(Number(day[1]), Number(day[2]) - 1, Number(day[3]))) : null;
    return el(s, 1, 0) === qualifier && el(s, 1, 2) === '102' && (s[1]?.length ?? 0) === 3 && !extra(s, 2)
      && when && when.getUTCFullYear() === Number(day![1]) && when.getUTCMonth() === Number(day![2]) - 1
      && when.getUTCDate() === Number(day![3]) ? date : '';
  };
  const documentDate = dateOf(segments[2], '137'), shipmentDate = dateOf(segments[3], '10'), deliveryDate = dateOf(segments[4], '2');
  if (!documentDate || !shipmentDate || !deliveryDate || shipmentDate < documentDate || deliveryDate < shipmentDate)
    return reject('Unsupported, incomplete or backwards DTM document/shipment/delivery dates.');
  const rff = segments[5], purchaseOrder = el(rff, 1, 1);
  if (el(rff, 1, 0) !== 'ON' || (rff[1]?.length ?? 0) !== 2 || !id(purchaseOrder)
    || purchaseOrder === instructionId || extra(rff, 2))
    return reject('Unsupported or incomplete RFF purchase order.');
  const tdt = segments[6], journeyId = el(tdt, 2);
  if (!plain(tdt, 1) || el(tdt, 1) !== '20' || !plain(tdt, 2) || !id(journeyId)
    || journeyId === instructionId || journeyId === purchaseOrder
    || !plain(tdt, 3) || el(tdt, 3) !== '3' || extra(tdt, 4))
    return reject('Unsupported or incomplete TDT main carriage by road.');
  const party = (s: Seg, qualifier: string): string => {
    const partyName = el(s, 4);
    return plain(s, 1) && el(s, 1) === qualifier && !el(s, 2) && !el(s, 3) && plain(s, 4)
      && name(partyName) && !extra(s, 5) ? partyName : '';
  };
  const consignor = party(segments[7], 'CZ'), consignee = party(segments[8], 'CN');
  if (!consignor || !consignee || consignor === consignee)
    return reject('Unsupported or incomplete NAD consignor/consignee.');
  const place = (s: Seg, qualifier: string): { code: string; name: string } | null => {
    const code = el(s, 2, 0), placeName = el(s, 2, 3);
    return plain(s, 1) && el(s, 1) === qualifier && /^[A-Z]{5}$/.test(code)
      && !el(s, 2, 1) && !el(s, 2, 2) && name(placeName) && (s[2]?.length ?? 0) === 4 && !extra(s, 3)
      ? { code, name: placeName } : null;
  };
  const loadPlace = place(segments[9], '9'), dischargePlace = place(segments[10], '11');
  if (!loadPlace || !dischargePlace || loadPlace.code === dischargePlace.code)
    return reject('Unsupported or incomplete LOC load/discharge places.');
  const eqd = segments[11], equipmentId = el(eqd, 2), equipmentType = el(eqd, 3);
  if (!plain(eqd, 1) || el(eqd, 1) !== 'CN' || !plain(eqd, 2) || !/^[A-Z]{4}\d{7}$/.test(equipmentId)
    || !plain(eqd, 3) || !/^\d{2}[A-Z]\d$/.test(equipmentType) || extra(eqd, 4))
    return reject('Unsupported or incomplete EQD container.');
  const items: NonNullable<PracticeEdiResult['transportInstructionCandidate']>['items'] = [];
  for (let i = 12; i < segments.length - 3; i += 2) {
    const gid = segments[i], mea = segments[i + 1], line = items.length + 1;
    const packages = whole(el(gid, 2, 0)), grossWeightKg = whole(el(mea, 3, 1));
    if (!plain(gid, 1) || whole(el(gid, 1)) !== line || !packages || el(gid, 2, 1) !== 'CT'
      || (gid[2]?.length ?? 0) !== 2 || extra(gid, 3)
      || !plain(mea, 1) || el(mea, 1) !== 'AAE' || !plain(mea, 2) || el(mea, 2) !== 'G'
      || el(mea, 3, 0) !== 'KGM' || !grossWeightKg || (mea[3]?.length ?? 0) !== 2 || extra(mea, 4))
      return reject('Unsupported or incomplete GID/MEA goods detail.');
    items.push({ line, packages, packageType: 'CT', grossWeightKg });
  }
  const totalPackages = items.reduce((sum, item) => sum + item.packages, 0);
  const totalGrossWeightKg = items.reduce((sum, item) => sum + item.grossWeightKg, 0);
  if (!Number.isSafeInteger(totalPackages) || !Number.isSafeInteger(totalGrossWeightKg))
    return reject('GID/MEA quantities overflow the totals.');
  const cntLines = segments[segments.length - 3], cntWeight = segments[segments.length - 2];
  if (el(cntLines, 1, 0) !== '2' || whole(el(cntLines, 1, 1)) !== items.length
    || (cntLines[1]?.length ?? 0) !== 2 || extra(cntLines, 2)
    || el(cntWeight, 1, 0) !== '7' || whole(el(cntWeight, 1, 1)) !== totalGrossWeightKg
    || (cntWeight[1]?.length ?? 0) !== 2 || extra(cntWeight, 2))
    return reject('CNT does not count the GID line items and their gross weight.');
  const unt = segments[segments.length - 1];
  if (!plain(unt, 1) || whole(el(unt, 1)) !== segments.length || !plain(unt, 2)
    || el(unt, 2) !== el(unh, 1) || extra(unt, 3))
    return reject('Unsupported or incomplete UNT trailer.');
  const iso = (date: string) => `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}`;
  return {
    format: 'IFTMIN', status: 'ok', events: [], staging: null,
    counts: { milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 },
    transportInstructionCandidate: {
      instructionId, documentDate: iso(documentDate), shipmentDate: iso(shipmentDate), deliveryDate: iso(deliveryDate),
      purchaseOrder, journeyId, mode: 'road', consignor, consignee, loadPlace, dischargePlace,
      equipment: { id: equipmentId, type: equipmentType }, items, totalPackages, totalGrossWeightKg, simulated: true,
    },
  };
}


/**
 * A narrow synthetic 997: ST, AK1, AK9, SE, and nothing else. Only the functional group,
 * group control number, acknowledgement code and transaction-set counts in the sample are
 * read; every other segment, element or code is refused. The counts must agree with the
 * acknowledgement code. The result is a candidate for a person: no acknowledgement,
 * event, staging item or booking is recorded.
 */
function readPractice997(segments: Seg[]): PracticeEdiResult {
  const reject = (reason: string): PracticeEdiResult => ({ format: 'X12 997', status: 'rejected', reason, events: [], staging: null, counts: { milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 } });
  if (segments.map(tag).join(',') !== 'ST,AK1,AK9,SE')
    return reject('Practice 997 supports only ST, AK1, AK9 and SE; other segments need review.');
  if (segments.some(s => s.some(e => e.length > 1 && e.slice(1).some(c => c.trim()))))
    return reject('Practice 997 does not support component elements; they need review.');
  const extra = (s: Seg, from: number) => s.slice(from).some(e => e.some(c => c.trim()));
  const whole = (v: string) => (/^[1-9]\d*$/.test(v) && Number.isSafeInteger(Number(v)) ? Number(v) : 0);
  const ak1 = segments[1], functionalGroup = el(ak1, 1), groupControlNumber = el(ak1, 2);
  if (!/^[A-Z]{2}$/.test(functionalGroup) || !/^[1-9]\d{0,8}$/.test(groupControlNumber) || extra(ak1, 3))
    return reject('Unsupported or incomplete AK1 functional group.');
  const ak9 = segments[2], code = el(ak9, 1);
  const included = whole(el(ak9, 2)), received = whole(el(ak9, 3)), accepted = whole(el(ak9, 4));
  const acknowledgement = code === 'A' ? 'accepted' as const
    : code === 'E' ? 'accepted-with-errors' as const
    : code === 'P' ? 'partially-accepted' as const
    : code === 'R' ? 'rejected' as const : null;
  if (!acknowledgement || !included || !received || received > included || accepted > received || extra(ak9, 5)
    || (code === 'A' && (received !== included || accepted !== included))
    || (code === 'E' && accepted !== received)
    || (code === 'P' && (accepted === 0 || accepted === received))
    || (code === 'R' && accepted !== 0))
    return reject('Unsupported or inconsistent AK9 acknowledgement and counts.');
  return {
    format: 'X12 997', status: 'ok', events: [], staging: null,
    counts: { milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 },
    functionalAckCandidate: {
      functionalGroup, groupControlNumber, acknowledgement,
      transactionSetsIncluded: included, transactionSetsReceived: received,
      transactionSetsAccepted: accepted, simulated: true,
    },
  };
}


/**
 * A narrow synthetic 315: ST, B4 (loaded on vessel), N9 bill of lading and booking, Q2
 * vessel, R4 load port, DTM actual load date/time, SE, and nothing else. Only the codes
 * in the sample are read; every other segment, element or code is refused. The B4 status
 * location and date/time must match the R4 port and DTM. The result is a candidate for a
 * person: no milestone, event, staging item or booking is produced.
 */
function readPractice315(segments: Seg[]): PracticeEdiResult {
  const reject = (reason: string): PracticeEdiResult => ({ format: 'X12 315', status: 'rejected', reason, events: [], staging: null, counts: { milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 } });
  if (segments.map(tag).join(',') !== 'ST,B4,N9,N9,Q2,R4,DTM,SE')
    return reject('Practice 315 supports only ST, B4, N9, Q2, R4, DTM and SE; other segments need review.');
  if (segments.some(s => s.some(e => e.length > 1 && e.slice(1).some(c => c.trim()))))
    return reject('Practice 315 does not support component elements; they need review.');
  const extra = (s: Seg, from: number) => s.slice(from).some(e => e.some(c => c.trim()));
  const id = (v: string) => /^[A-Za-z0-9][A-Za-z0-9-]{0,29}$/.test(v);
  const name = (v: string) => /^[A-Za-z0-9][A-Za-z0-9 .&-]{0,59}$/.test(v);
  const validDay = (date: string) => {
    const day = /^(\d{4})(\d{2})(\d{2})$/.exec(date);
    const when = day ? new Date(Date.UTC(Number(day[1]), Number(day[2]) - 1, Number(day[3]))) : null;
    return !!when && when.getUTCFullYear() === Number(day![1]) && when.getUTCMonth() === Number(day![2]) - 1 && when.getUTCDate() === Number(day![3]);
  };
  const iso = (date: string) => `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}`;
  const b4 = segments[1], date = el(b4, 4), time = el(b4, 5);
  const equipmentId = `${el(b4, 7)}${el(b4, 8)}`, equipmentType = el(b4, 10), location = el(b4, 11);
  if (el(b4, 1) || el(b4, 2) || el(b4, 3) !== 'AE' || !validDay(date) || !/^([01]\d|2[0-3])[0-5]\d$/.test(time)
    || el(b4, 6) || !/^[A-Z]{4}$/.test(el(b4, 7)) || !/^\d{7}$/.test(el(b4, 8)) || el(b4, 9) !== 'L'
    || !/^\d{2}[A-Z]\d$/.test(equipmentType) || !/^[A-Z]{5}$/.test(location) || el(b4, 12) !== 'UN' || extra(b4, 13))
    return reject('Unsupported or incomplete B4 ocean status.');
  const ref = (s: Seg, qualifier: string) => el(s, 1) === qualifier && id(el(s, 2)) && !extra(s, 3) ? el(s, 2) : '';
  const billOfLading = ref(segments[2], 'BM'), booking = ref(segments[3], 'BN');
  if (!billOfLading || !booking || billOfLading === booking)
    return reject('Unsupported or incomplete N9 bill of lading/booking references.');
  const q2 = segments[4];
  const vessel = { code: el(q2, 1), country: el(q2, 2), voyage: el(q2, 9), name: el(q2, 13) };
  if (!id(vessel.code) || !/^[A-Z]{2}$/.test(vessel.country)
    || [3, 4, 5, 6, 7, 8, 10, 11, 12].some(i => el(q2, i)) || !id(vessel.voyage) || !name(vessel.name) || extra(q2, 14))
    return reject('Unsupported or incomplete Q2 vessel detail.');
  const r4 = segments[5];
  const loadPort = { code: el(r4, 3), name: el(r4, 4), country: el(r4, 5) };
  if (el(r4, 1) !== 'L' || el(r4, 2) !== 'UN' || loadPort.code !== location || !name(loadPort.name)
    || !/^[A-Z]{2}$/.test(loadPort.country) || loadPort.country !== location.slice(0, 2) || extra(r4, 6))
    return reject('Unsupported or incomplete R4 load port.');
  const dtm = segments[6];
  if (el(dtm, 1) !== '140' || el(dtm, 2) !== date || el(dtm, 3) !== time || el(dtm, 4) !== 'LT' || extra(dtm, 5))
    return reject('DTM actual load date/time does not match the B4 status.');
  return {
    format: 'X12 315', status: 'ok', events: [], staging: null,
    counts: { milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 },
    oceanStatusCandidate: {
      status: 'loaded-on-vessel', statusDate: iso(date), statusTime: time,
      equipment: { id: equipmentId, type: equipmentType, condition: 'laden' }, location,
      billOfLading, booking, vessel, loadPort, loadedDate: iso(date), loadedTime: time, simulated: true,
    },
  };
}


/**
 * A narrow synthetic APERAK application error: BGM 313 header, document DTM, RFF original
 * order, NAD message sender, one ERC error code with FTX description and RFF line reference.
 * Only the codes in the sample are read; every other segment, element, component or code is
 * refused. The result is a candidate for a person: no error, acknowledgement, event or
 * staging item is recorded.
 */
function readPracticeAperak(segments: Seg[]): PracticeEdiResult {
  const reject = (reason: string): PracticeEdiResult => ({ format: 'APERAK', status: 'rejected', reason, events: [], staging: null, counts: { milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 } });
  if (segments.map(tag).join(',') !== 'UNH,BGM,DTM,RFF,NAD,ERC,FTX,RFF,UNT')
    return reject('Practice APERAK supports only UNH, BGM, DTM, RFF, NAD, ERC, FTX and UNT; other segments need review.');
  const extra = (s: Seg, from: number) => s.slice(from).some(e => e.some(c => c.trim()));
  const whole = (v: string) => (/^[1-9]\d*$/.test(v) && Number.isSafeInteger(Number(v)) ? Number(v) : 0);
  const id = (v: string) => /^[A-Za-z0-9][A-Za-z0-9-]{0,29}$/.test(v);
  const plain = (s: Seg, i: number) => (s[i]?.length ?? 0) <= 1;
  const unh = segments[0];
  if (!id(el(unh, 1)) || el(unh, 2, 0) !== 'APERAK' || el(unh, 2, 1) !== 'D' || el(unh, 2, 2) !== '96A'
    || el(unh, 2, 3) !== 'UN' || (unh[2]?.length ?? 0) !== 4 || extra(unh, 3))
    return reject('Unsupported UNH message header.');
  const bgm = segments[1], documentId = el(bgm, 2);
  if (!plain(bgm, 1) || el(bgm, 1) !== '313' || !plain(bgm, 2) || !id(documentId)
    || !plain(bgm, 3) || el(bgm, 3) !== '9' || extra(bgm, 4))
    return reject('Unsupported or incomplete BGM application-error header.');
  const dtm = segments[2], date = el(dtm, 1, 1);
  const day = /^(\d{4})(\d{2})(\d{2})$/.exec(date);
  const when = day ? new Date(Date.UTC(Number(day[1]), Number(day[2]) - 1, Number(day[3]))) : null;
  if (el(dtm, 1, 0) !== '137' || el(dtm, 1, 2) !== '102' || (dtm[1]?.length ?? 0) !== 3 || extra(dtm, 2)
    || !when || when.getUTCFullYear() !== Number(day![1]) || when.getUTCMonth() !== Number(day![2]) - 1
    || when.getUTCDate() !== Number(day![3]))
    return reject('Unsupported or incomplete DTM document date.');
  const rff = segments[3], originalId = el(rff, 1, 1);
  if (el(rff, 1, 0) !== 'ON' || (rff[1]?.length ?? 0) !== 2 || !id(originalId)
    || originalId === documentId || extra(rff, 2))
    return reject('Unsupported or incomplete RFF original order reference.');
  const nad = segments[4], sender = el(nad, 4);
  if (!plain(nad, 1) || el(nad, 1) !== 'MS' || el(nad, 2) || el(nad, 3) || !plain(nad, 4)
    || !/^[A-Za-z0-9][A-Za-z0-9 .&-]{0,59}$/.test(sender) || extra(nad, 5))
    return reject('Unsupported or incomplete NAD message sender.');
  const erc = segments[5], code = el(erc, 1);
  if (!plain(erc, 1) || !/^[A-Z0-9][A-Z0-9-]{0,19}$/.test(code) || extra(erc, 2))
    return reject('Unsupported or incomplete ERC application error code.');
  const ftx = segments[6], description = el(ftx, 4);
  if (!plain(ftx, 1) || el(ftx, 1) !== 'AAO' || el(ftx, 2) || el(ftx, 3) || !plain(ftx, 4)
    || !/^[A-Za-z0-9][A-Za-z0-9 .&-]{0,119}$/.test(description) || extra(ftx, 5))
    return reject('Unsupported or incomplete FTX error description.');
  const lineRef = segments[7], line = whole(el(lineRef, 1, 1));
  if (el(lineRef, 1, 0) !== 'LI' || (lineRef[1]?.length ?? 0) !== 2 || !line || extra(lineRef, 2))
    return reject('Unsupported or incomplete RFF line reference.');
  const unt = segments[8];
  if (!plain(unt, 1) || whole(el(unt, 1)) !== segments.length || !plain(unt, 2)
    || el(unt, 2) !== el(unh, 1) || extra(unt, 3))
    return reject('Unsupported or incomplete UNT trailer.');
  return {
    format: 'APERAK', status: 'ok', events: [], staging: null,
    counts: { milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 },
    applicationErrorCandidate: {
      documentId, documentDate: `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}`,
      outcome: 'application-error', originalReference: { qualifier: 'ON', id: originalId },
      sender, error: { code, description, line }, simulated: true,
    },
  };
}


/**
 * A narrow synthetic IFCSUM: BGM consolidation header, document DTM, TDT main carriage by
 * road, one EQD container, then CNI consignments each with one GID/MEA goods detail and CNT
 * consignment and gross-weight totals. Only the codes in the sample are read; every other
 * segment, element, component or code is refused. The result is a candidate for a person:
 * no consolidation, event, staging item or booking is produced.
 */
function readPracticeIfcsum(segments: Seg[]): PracticeEdiResult {
  const reject = (reason: string): PracticeEdiResult => ({ format: 'IFCSUM', status: 'rejected', reason, events: [], staging: null, counts: { milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 } });
  if (!/^UNH,BGM,DTM,TDT,EQD,(CNI,GID,MEA,)+CNT,CNT,UNT$/.test(segments.map(tag).join(',')))
    return reject('Practice IFCSUM supports only UNH, BGM, DTM, TDT, EQD, CNI, GID, MEA, CNT and UNT; other segments need review.');
  const extra = (s: Seg, from: number) => s.slice(from).some(e => e.some(c => c.trim()));
  const whole = (v: string) => (/^[1-9]\d*$/.test(v) && Number.isSafeInteger(Number(v)) ? Number(v) : 0);
  const id = (v: string) => /^[A-Za-z0-9][A-Za-z0-9-]{0,29}$/.test(v);
  const plain = (s: Seg, i: number) => (s[i]?.length ?? 0) <= 1;
  const unh = segments[0];
  if (!id(el(unh, 1)) || el(unh, 2, 0) !== 'IFCSUM' || el(unh, 2, 1) !== 'D' || el(unh, 2, 2) !== '93A'
    || el(unh, 2, 3) !== 'UN' || (unh[2]?.length ?? 0) !== 4 || extra(unh, 3))
    return reject('Unsupported UNH message header.');
  const bgm = segments[1], documentId = el(bgm, 2);
  if (!plain(bgm, 1) || el(bgm, 1) !== '87' || !plain(bgm, 2) || !id(documentId)
    || !plain(bgm, 3) || el(bgm, 3) !== '9' || extra(bgm, 4))
    return reject('Unsupported or incomplete BGM consolidation header.');
  const dtm = segments[2], date = el(dtm, 1, 1);
  const day = /^(\d{4})(\d{2})(\d{2})$/.exec(date);
  const when = day ? new Date(Date.UTC(Number(day[1]), Number(day[2]) - 1, Number(day[3]))) : null;
  if (el(dtm, 1, 0) !== '137' || el(dtm, 1, 2) !== '102' || (dtm[1]?.length ?? 0) !== 3 || extra(dtm, 2)
    || !when || when.getUTCFullYear() !== Number(day![1]) || when.getUTCMonth() !== Number(day![2]) - 1
    || when.getUTCDate() !== Number(day![3]))
    return reject('Unsupported or incomplete DTM document date.');
  const tdt = segments[3], journeyId = el(tdt, 2);
  if (!plain(tdt, 1) || el(tdt, 1) !== '20' || !plain(tdt, 2) || !id(journeyId)
    || journeyId === documentId || !plain(tdt, 3) || el(tdt, 3) !== '3' || extra(tdt, 4))
    return reject('Unsupported or incomplete TDT main carriage by road.');
  const eqd = segments[4], equipmentId = el(eqd, 2), equipmentType = el(eqd, 3);
  if (!plain(eqd, 1) || el(eqd, 1) !== 'CN' || !plain(eqd, 2) || !/^[A-Z]{4}\d{7}$/.test(equipmentId)
    || !plain(eqd, 3) || !/^\d{2}[A-Z]\d$/.test(equipmentType) || extra(eqd, 4))
    return reject('Unsupported or incomplete EQD container.');
  const consignments: NonNullable<PracticeEdiResult['consolidationSummaryCandidate']>['consignments'] = [];
  for (let i = 5; i < segments.length - 3; i += 3) {
    const cni = segments[i], gid = segments[i + 1], mea = segments[i + 2], line = consignments.length + 1;
    const consignmentId = el(cni, 2), packages = whole(el(gid, 2, 0)), grossWeightKg = whole(el(mea, 3, 1));
    if (!plain(cni, 1) || whole(el(cni, 1)) !== line || !plain(cni, 2) || !id(consignmentId)
      || consignmentId === documentId || consignmentId === journeyId || extra(cni, 3)
      || consignments.some(c => c.id === consignmentId)
      || !plain(gid, 1) || whole(el(gid, 1)) !== 1 || !packages || el(gid, 2, 1) !== 'CT'
      || (gid[2]?.length ?? 0) !== 2 || extra(gid, 3)
      || !plain(mea, 1) || el(mea, 1) !== 'AAE' || !plain(mea, 2) || el(mea, 2) !== 'G'
      || el(mea, 3, 0) !== 'KGM' || !grossWeightKg || (mea[3]?.length ?? 0) !== 2 || extra(mea, 4))
      return reject('Unsupported or incomplete CNI/GID/MEA consignment detail.');
    consignments.push({ line, id: consignmentId, packages, packageType: 'CT', grossWeightKg });
  }
  const totalPackages = consignments.reduce((sum, c) => sum + c.packages, 0);
  const totalGrossWeightKg = consignments.reduce((sum, c) => sum + c.grossWeightKg, 0);
  if (!Number.isSafeInteger(totalPackages) || !Number.isSafeInteger(totalGrossWeightKg))
    return reject('GID/MEA quantities overflow the totals.');
  const cntLines = segments[segments.length - 3], cntWeight = segments[segments.length - 2];
  if (el(cntLines, 1, 0) !== '2' || whole(el(cntLines, 1, 1)) !== consignments.length
    || (cntLines[1]?.length ?? 0) !== 2 || extra(cntLines, 2)
    || el(cntWeight, 1, 0) !== '7' || whole(el(cntWeight, 1, 1)) !== totalGrossWeightKg
    || (cntWeight[1]?.length ?? 0) !== 2 || extra(cntWeight, 2))
    return reject('CNT does not count the CNI consignments and their gross weight.');
  const unt = segments[segments.length - 1];
  if (!plain(unt, 1) || whole(el(unt, 1)) !== segments.length || !plain(unt, 2)
    || el(unt, 2) !== el(unh, 1) || extra(unt, 3))
    return reject('Unsupported or incomplete UNT trailer.');
  return {
    format: 'IFCSUM', status: 'ok', events: [], staging: null,
    counts: { milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 },
    consolidationSummaryCandidate: {
      documentId, documentDate: `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}`,
      journeyId, mode: 'road', equipment: { id: equipmentId, type: equipmentType },
      consignments, totalPackages, totalGrossWeightKg, simulated: true,
    },
  };
}


/**
 * A narrow synthetic 211: BOL header (prepaid), B2A original, L11 purchase order, N1 shipper
 * and consignee, then AT1/AT4/AT2 detail lines, and nothing else. Only the codes in the
 * sample are read; every other segment, element or code is refused. The result is a
 * candidate for a person: no bill of lading, event, staging item or booking is produced.
 */
function readPractice211(segments: Seg[]): PracticeEdiResult {
  const reject = (reason: string): PracticeEdiResult => ({ format: 'X12 211', status: 'rejected', reason, events: [], staging: null, counts: { milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 } });
  if (!/^ST,BOL,B2A,L11,N1,N1,(AT1,AT4,AT2,)+SE,$/.test(segments.map(tag).join(',') + ','))
    return reject('Practice 211 supports only ST, BOL, B2A, L11, N1, AT1, AT4, AT2 and SE; other segments need review.');
  if (segments.some(s => s.some(e => e.length > 1 && e.slice(1).some(c => c.trim()))))
    return reject('Practice 211 does not support component elements; they need review.');
  const extra = (s: Seg, from: number) => s.slice(from).some(e => e.some(c => c.trim()));
  const whole = (v: string) => (/^[1-9]\d*$/.test(v) && Number.isSafeInteger(Number(v)) ? Number(v) : 0);
  const id = (v: string) => /^[A-Za-z0-9][A-Za-z0-9-]{0,29}$/.test(v);
  const name = (v: string) => /^[A-Za-z0-9][A-Za-z0-9 .&-]{0,59}$/.test(v);
  const bol = segments[1], carrierCode = el(bol, 1), billOfLading = el(bol, 3), date = el(bol, 4), time = el(bol, 5), carrierReference = el(bol, 6);
  const day = /^(\d{4})(\d{2})(\d{2})$/.exec(date);
  const when = day ? new Date(Date.UTC(Number(day[1]), Number(day[2]) - 1, Number(day[3]))) : null;
  if (!/^[A-Z]{2,4}$/.test(carrierCode) || el(bol, 2) !== 'PP' || !id(billOfLading)
    || !when || when.getUTCFullYear() !== Number(day![1]) || when.getUTCMonth() !== Number(day![2]) - 1
    || when.getUTCDate() !== Number(day![3]) || !/^([01]\d|2[0-3])[0-5]\d$/.test(time)
    || !id(carrierReference) || carrierReference === billOfLading || extra(bol, 7))
    return reject('Unsupported or incomplete BOL header.');
  const b2a = segments[2];
  if (el(b2a, 1) !== '00' || extra(b2a, 2)) return reject('Unsupported B2A purpose.');
  const l11 = segments[3], purchaseOrder = el(l11, 1);
  if (!id(purchaseOrder) || purchaseOrder === billOfLading || purchaseOrder === carrierReference
    || el(l11, 2) !== 'PO' || extra(l11, 3))
    return reject('Unsupported or incomplete L11 purchase order.');
  const party = (s: Seg, qualifier: string): string =>
    el(s, 1) === qualifier && name(el(s, 2)) && !extra(s, 3) ? el(s, 2) : '';
  const shipper = party(segments[4], 'SH'), consignee = party(segments[5], 'CN');
  if (!shipper || !consignee || shipper === consignee)
    return reject('Unsupported or incomplete N1 shipper/consignee.');
  const lines: NonNullable<PracticeEdiResult['billOfLadingCandidate']>['lines'] = [];
  for (let i = 6; i < segments.length - 1; i += 3) {
    const at1 = segments[i], at4 = segments[i + 1], at2 = segments[i + 2], line = lines.length + 1;
    const description = el(at4, 1), quantity = whole(el(at2, 1)), weightKg = whole(el(at2, 3)), freightClass = el(at2, 5);
    if (whole(el(at1, 1)) !== line || extra(at1, 2) || !name(description) || extra(at4, 2)
      || lines.some(l => l.description === description)
      || !quantity || el(at2, 2) !== 'CT' || !weightKg || el(at2, 4) !== 'K'
      || !/^\d{2,3}$/.test(freightClass) || extra(at2, 6))
      return reject('Unsupported or incomplete AT1/AT4/AT2 detail line.');
    lines.push({ line, description, quantity, packageType: 'CT', weightKg, freightClass });
  }
  const totalQuantity = lines.reduce((sum, l) => sum + l.quantity, 0);
  const totalWeightKg = lines.reduce((sum, l) => sum + l.weightKg, 0);
  if (!Number.isSafeInteger(totalQuantity) || !Number.isSafeInteger(totalWeightKg))
    return reject('AT2 quantities overflow the totals.');
  return {
    format: 'X12 211', status: 'ok', events: [], staging: null,
    counts: { milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 },
    billOfLadingCandidate: {
      carrierCode, paymentMethod: 'PP', billOfLading,
      date: `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}`, time,
      carrierReference, purchaseOrder, shipper, consignee, lines, totalQuantity, totalWeightKg, simulated: true,
    },
  };
}


/**
 * A narrow synthetic IFTSAI: BGM schedule header, document DTM, TDT main carriage by sea,
 * NAD carrier, LOC load/discharge ports and DTM departure/arrival dates. Only the codes in
 * the sample are read; every other segment, element, component or code is refused. The
 * result is a candidate for a person: no schedule, event, staging item or booking is produced.
 */
function readPracticeIftsai(segments: Seg[]): PracticeEdiResult {
  const reject = (reason: string): PracticeEdiResult => ({ format: 'IFTSAI', status: 'rejected', reason, events: [], staging: null, counts: { milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 } });
  if (segments.map(tag).join(',') !== 'UNH,BGM,DTM,TDT,NAD,LOC,LOC,DTM,DTM,UNT')
    return reject('Practice IFTSAI supports only UNH, BGM, DTM, TDT, NAD, LOC and UNT; other segments need review.');
  const extra = (s: Seg, from: number) => s.slice(from).some(e => e.some(c => c.trim()));
  const whole = (v: string) => (/^[1-9]\d*$/.test(v) && Number.isSafeInteger(Number(v)) ? Number(v) : 0);
  const id = (v: string) => /^[A-Za-z0-9][A-Za-z0-9-]{0,29}$/.test(v);
  const name = (v: string) => /^[A-Za-z0-9][A-Za-z0-9 .&-]{0,59}$/.test(v);
  const plain = (s: Seg, i: number) => (s[i]?.length ?? 0) <= 1;
  const unh = segments[0];
  if (!id(el(unh, 1)) || el(unh, 2, 0) !== 'IFTSAI' || el(unh, 2, 1) !== 'D' || el(unh, 2, 2) !== '00B'
    || el(unh, 2, 3) !== 'UN' || (unh[2]?.length ?? 0) !== 4 || extra(unh, 3))
    return reject('Unsupported UNH message header.');
  const bgm = segments[1], documentId = el(bgm, 2);
  if (!plain(bgm, 1) || el(bgm, 1) !== '751' || !plain(bgm, 2) || !id(documentId)
    || !plain(bgm, 3) || el(bgm, 3) !== '9' || extra(bgm, 4))
    return reject('Unsupported or incomplete BGM schedule header.');
  const dateOf = (s: Seg, qualifier: string): string => {
    const date = el(s, 1, 1);
    const day = /^(\d{4})(\d{2})(\d{2})$/.exec(date);
    const when = day ? new Date(Date.UTC(Number(day[1]), Number(day[2]) - 1, Number(day[3]))) : null;
    return el(s, 1, 0) === qualifier && el(s, 1, 2) === '102' && (s[1]?.length ?? 0) === 3 && !extra(s, 2)
      && when && when.getUTCFullYear() === Number(day![1]) && when.getUTCMonth() === Number(day![2]) - 1
      && when.getUTCDate() === Number(day![3]) ? date : '';
  };
  const documentDate = dateOf(segments[2], '137');
  const departureDate = dateOf(segments[7], '133'), arrivalDate = dateOf(segments[8], '132');
  if (!documentDate || !departureDate || !arrivalDate || departureDate < documentDate || arrivalDate < departureDate)
    return reject('Unsupported, incomplete or backwards DTM document/departure/arrival dates.');
  const tdt = segments[3], voyage = el(tdt, 2);
  if (!plain(tdt, 1) || el(tdt, 1) !== '20' || !plain(tdt, 2) || !id(voyage)
    || voyage === documentId || !plain(tdt, 3) || el(tdt, 3) !== '1' || extra(tdt, 4))
    return reject('Unsupported or incomplete TDT main carriage by sea.');
  const nad = segments[4], carrier = el(nad, 4);
  if (!plain(nad, 1) || el(nad, 1) !== 'CA' || el(nad, 2) || el(nad, 3) || !plain(nad, 4)
    || !name(carrier) || extra(nad, 5))
    return reject('Unsupported or incomplete NAD carrier.');
  const place = (s: Seg, qualifier: string): { code: string; name: string } | null => {
    const code = el(s, 2, 0), placeName = el(s, 2, 3);
    return plain(s, 1) && el(s, 1) === qualifier && /^[A-Z]{5}$/.test(code)
      && !el(s, 2, 1) && !el(s, 2, 2) && name(placeName) && (s[2]?.length ?? 0) === 4 && !extra(s, 3)
      ? { code, name: placeName } : null;
  };
  const loadPort = place(segments[5], '9'), dischargePort = place(segments[6], '11');
  if (!loadPort || !dischargePort || loadPort.code === dischargePort.code)
    return reject('Unsupported or incomplete LOC load/discharge ports.');
  const unt = segments[9];
  if (!plain(unt, 1) || whole(el(unt, 1)) !== segments.length || !plain(unt, 2)
    || el(unt, 2) !== el(unh, 1) || extra(unt, 3))
    return reject('Unsupported or incomplete UNT trailer.');
  const iso = (date: string) => `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}`;
  return {
    format: 'IFTSAI', status: 'ok', events: [], staging: null,
    counts: { milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 },
    scheduleCandidate: {
      documentId, documentDate: iso(documentDate), voyage, mode: 'maritime', carrier,
      loadPort, dischargePort, departureDate: iso(departureDate), arrivalDate: iso(arrivalDate), simulated: true,
    },
  };
}

/**
 * A narrow synthetic COPARN container announcement (invented sample, not a COPARN
 * specification): BGM announcement header, document DTM, booking RFF, NAD carrier,
 * LOC release/return depots, DTM release/return dates, one or more EQD containers
 * and a CNT count. Only the codes in the sample are read; every other segment,
 * element, component or code is refused. The result is a candidate for a person:
 * no release, return, event, staging item or booking is produced.
 */
function readPracticeCoparn(segments: Seg[]): PracticeEdiResult {
  const reject = (reason: string): PracticeEdiResult => ({ format: 'COPARN', status: 'rejected', reason, events: [], staging: null, counts: { milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 } });
  if (!/^UNH,BGM,DTM,RFF,NAD,LOC,LOC,DTM,DTM,(EQD,)+CNT,UNT$/.test(segments.map(tag).join(',')))
    return reject('Practice COPARN supports only UNH, BGM, DTM, RFF, NAD, LOC, EQD, CNT and UNT; other segments need review.');
  const extra = (s: Seg, from: number) => s.slice(from).some(e => e.some(c => c.trim()));
  const whole = (v: string) => (/^[1-9]\d*$/.test(v) && Number.isSafeInteger(Number(v)) ? Number(v) : 0);
  const id = (v: string) => /^[A-Za-z0-9][A-Za-z0-9-]{0,29}$/.test(v);
  const name = (v: string) => /^[A-Za-z0-9][A-Za-z0-9 .&-]{0,59}$/.test(v);
  const plain = (s: Seg, i: number) => (s[i]?.length ?? 0) <= 1;
  const unh = segments[0];
  if (!id(el(unh, 1)) || el(unh, 2, 0) !== 'COPARN' || el(unh, 2, 1) !== 'D' || el(unh, 2, 2) !== '95B'
    || el(unh, 2, 3) !== 'UN' || (unh[2]?.length ?? 0) !== 4 || extra(unh, 3))
    return reject('Unsupported UNH message header.');
  const bgm = segments[1], documentId = el(bgm, 2);
  if (!plain(bgm, 1) || el(bgm, 1) !== '610' || !plain(bgm, 2) || !id(documentId)
    || !plain(bgm, 3) || el(bgm, 3) !== '9' || extra(bgm, 4))
    return reject('Unsupported or incomplete BGM announcement header.');
  const dateOf = (s: Seg, qualifier: string): string => {
    const date = el(s, 1, 1);
    const day = /^(\d{4})(\d{2})(\d{2})$/.exec(date);
    const when = day ? new Date(Date.UTC(Number(day[1]), Number(day[2]) - 1, Number(day[3]))) : null;
    return el(s, 1, 0) === qualifier && el(s, 1, 2) === '102' && (s[1]?.length ?? 0) === 3 && !extra(s, 2)
      && when && when.getUTCFullYear() === Number(day![1]) && when.getUTCMonth() === Number(day![2]) - 1
      && when.getUTCDate() === Number(day![3]) ? date : '';
  };
  const documentDate = dateOf(segments[2], '137');
  const releaseDate = dateOf(segments[7], '10'), returnDate = dateOf(segments[8], '2');
  if (!documentDate || !releaseDate || !returnDate || releaseDate < documentDate || returnDate < releaseDate)
    return reject('Unsupported, incomplete or backwards DTM document/release/return dates.');
  const rff = segments[3], booking = el(rff, 1, 1);
  if (el(rff, 1, 0) !== 'BN' || !id(booking) || booking === documentId || (rff[1]?.length ?? 0) !== 2 || extra(rff, 2))
    return reject('Unsupported or incomplete RFF booking reference.');
  const nad = segments[4], carrier = el(nad, 4);
  if (!plain(nad, 1) || el(nad, 1) !== 'CA' || el(nad, 2) || el(nad, 3) || !plain(nad, 4)
    || !name(carrier) || extra(nad, 5))
    return reject('Unsupported or incomplete NAD carrier.');
  const place = (s: Seg, qualifier: string): { code: string; name: string } | null => {
    const code = el(s, 2, 0), placeName = el(s, 2, 3);
    return plain(s, 1) && el(s, 1) === qualifier && /^[A-Z]{5}$/.test(code)
      && !el(s, 2, 1) && !el(s, 2, 2) && name(placeName) && (s[2]?.length ?? 0) === 4 && !extra(s, 3)
      ? { code, name: placeName } : null;
  };
  const releasePlace = place(segments[5], '9'), returnPlace = place(segments[6], '11');
  if (!releasePlace || !returnPlace || releasePlace.code === returnPlace.code)
    return reject('Unsupported or incomplete LOC release/return depots.');
  const eqds = segments.slice(9, -2);
  const containers = eqds.map(s => ({ id: el(s, 2), type: el(s, 3) }));
  if (!eqds.length || eqds.length > 8 || eqds.some(s => !plain(s, 1) || el(s, 1) !== 'CN'
    || !plain(s, 2) || !/^[A-Z]{4}\d{7}$/.test(el(s, 2)) || !plain(s, 3)
    || !['22G1', '45G1'].includes(el(s, 3)) || extra(s, 4))
    || new Set(containers.map(c => c.id)).size !== containers.length)
    return reject('Unsupported, duplicated or incomplete EQD containers.');
  const cnt = segments[segments.length - 2];
  if (el(cnt, 1, 0) !== '2' || whole(el(cnt, 1, 1)) !== containers.length || (cnt[1]?.length ?? 0) !== 2 || extra(cnt, 2))
    return reject('Unsupported or incomplete CNT container count.');
  const unt = segments[segments.length - 1];
  if (!plain(unt, 1) || whole(el(unt, 1)) !== segments.length || !plain(unt, 2)
    || el(unt, 2) !== el(unh, 1) || extra(unt, 3))
    return reject('Unsupported or incomplete UNT trailer.');
  const iso = (date: string) => `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}`;
  return {
    format: 'COPARN', status: 'ok', events: [], staging: null,
    counts: { milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 },
    announcementCandidate: {
      documentId, documentDate: iso(documentDate), booking, carrier,
      releasePlace, returnPlace, releaseDate: iso(releaseDate), returnDate: iso(returnDate),
      containers, simulated: true,
    },
  };
}


/**
 * A narrow synthetic 300 ocean booking request (invented sample, not an X12 300
 * specification): ST, B2 made-up carrier/booking/prepaid, N9 purchase order, N1
 * shipper/consignee, R4 load/discharge ports, DTM requested ship/delivery dates, one or
 * more N7 made-up equipment lines, SE, and nothing else. Only made-up identifiers are
 * read (SIM- booking and purchase order, SIMU equipment, SIMULATED parties and ports);
 * every other segment, element or code is refused. The result is a candidate for a
 * person: no booking, event, staging item or acknowledgement is recorded.
 */
function readPractice300(segments: Seg[]): PracticeEdiResult {
  const reject = (reason: string): PracticeEdiResult => ({ format: 'X12 300', status: 'rejected', reason, events: [], staging: null, counts: { milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 } });
  const tags = segments.map(tag);
  if (tags.slice(0, 9).join(',') !== 'ST,B2,N9,N1,N1,R4,R4,DTM,DTM' || tags[tags.length - 1] !== 'SE'
    || tags.length < 12 || tags.slice(9, -1).some(t => t !== 'N7'))
    return reject('Practice 300 supports only ST, B2, N9, N1, R4, DTM, N7 and SE; other segments need review.');
  if (segments.some(s => s.some(e => e.length > 1 && e.slice(1).some(c => c.trim()))))
    return reject('Practice 300 does not support component elements; they need review.');
  const extra = (s: Seg, from: number) => s.slice(from).some(e => e.some(c => c.trim()));
  const simId = (v: string) => /^SIM-[A-Z0-9][A-Z0-9-]{0,29}$/.test(v);
  const simName = (v: string) => /^SIMULATED [A-Z][A-Z -]{0,49}$/.test(v);
  const validDay = (date: string) => {
    const day = /^(\d{4})(\d{2})(\d{2})$/.exec(date);
    const when = day ? new Date(Date.UTC(Number(day[1]), Number(day[2]) - 1, Number(day[3]))) : null;
    return !!when && when.getUTCFullYear() === Number(day![1]) && when.getUTCMonth() === Number(day![2]) - 1 && when.getUTCDate() === Number(day![3]);
  };
  const iso = (date: string) => `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}`;
  const b2 = segments[1], carrierCode = el(b2, 2), booking = el(b2, 4);
  if (el(b2, 1) || !/^SIM[A-Z]$/.test(carrierCode) || el(b2, 3) || !simId(booking) || el(b2, 5) || el(b2, 6) !== 'PP' || extra(b2, 7))
    return reject('Unsupported or incomplete B2 booking header.');
  const n9 = segments[2], purchaseOrder = el(n9, 2);
  if (el(n9, 1) !== 'PO' || !simId(purchaseOrder) || purchaseOrder === booking || extra(n9, 3))
    return reject('Unsupported or incomplete N9 purchase order.');
  const party = (s: Seg, role: string) => el(s, 1) === role && simName(el(s, 2)) && !extra(s, 3) ? el(s, 2) : '';
  const shipper = party(segments[3], 'SH'), consignee = party(segments[4], 'CN');
  if (!shipper || !consignee || shipper === consignee)
    return reject('Unsupported or incomplete N1 shipper/consignee.');
  const port = (s: Seg, role: string) => {
    const code = el(s, 3), name = el(s, 4), country = el(s, 5);
    return el(s, 1) === role && el(s, 2) === 'UN' && /^[A-Z]{5}$/.test(code) && simName(name)
      && /^[A-Z]{2}$/.test(country) && country === code.slice(0, 2) && !extra(s, 6) ? { code, name, country } : null;
  };
  const loadPort = port(segments[5], 'L'), dischargePort = port(segments[6], 'D');
  if (!loadPort || !dischargePort || loadPort.code === dischargePort.code)
    return reject('Unsupported or incomplete R4 load/discharge ports.');
  const shipDate = el(segments[7], 2), deliveryDate = el(segments[8], 2);
  if (el(segments[7], 1) !== '010' || el(segments[8], 1) !== '002' || !validDay(shipDate) || !validDay(deliveryDate)
    || deliveryDate < shipDate || extra(segments[7], 3) || extra(segments[8], 3))
    return reject('Unsupported, incomplete or backwards DTM requested dates.');
  const equipment = segments.slice(9, -1).map(s => ({ id: el(s, 1), type: el(s, 2), count: /^[1-9]\d?$/.test(el(s, 3)) ? Number(el(s, 3)) : 0, ok: !extra(s, 4) }));
  if (equipment.some(e => !/^SIMU\d{7}$/.test(e.id) || !/^\d{2}[A-Z]\d$/.test(e.type) || !e.count || !e.ok)
    || new Set(equipment.map(e => e.id)).size !== equipment.length)
    return reject('Unsupported, duplicated or incomplete N7 equipment.');
  return {
    format: 'X12 300', status: 'ok', events: [], staging: null,
    counts: { milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 },
    bookingRequestCandidate: {
      carrierCode, paymentMethod: 'PP', booking, purchaseOrder, shipper, consignee,
      loadPort, dischargePort, requestedShipDate: iso(shipDate), requestedDeliveryDate: iso(deliveryDate),
      equipment: equipment.map(({ id, type, count }) => ({ id, type, count })),
      totalEquipment: equipment.reduce((n, e) => n + e.count, 0), simulated: true,
    },
  };
}

/** Reuse the server's validated parser and matching rules; nothing is stored or sent here. */
export function readPracticeEdi(workspace: Workspace, name: string, text: string, ships: Map<string, ShipmentState>, now: number, loads: readonly LoadState[] = []): PracticeEdiResult {
  requireSandbox(workspace);
  if (sniff(text) === 'edifact') {
    try {
      const interchange = readEdifact(text);
      if (interchange.messages.some(m => m.type === 'DESADV')) {
        if (interchange.messages.length !== 1)
          return { format: 'DESADV', status: 'rejected', reason: 'Practice DESADV requires exactly one message.', events: [], staging: null, counts: { milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 } };
        return readPracticeDesadv(interchange.messages[0].segs);
      }
      if (interchange.messages.some(m => m.type === 'APERAK')) {
        if (interchange.messages.length !== 1)
          return { format: 'APERAK', status: 'rejected', reason: 'Practice APERAK requires exactly one message.', events: [], staging: null, counts: { milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 } };
        return readPracticeAperak(interchange.messages[0].segs);
      }
      if (interchange.messages.some(m => m.type === 'IFCSUM')) {
        if (interchange.messages.length !== 1)
          return { format: 'IFCSUM', status: 'rejected', reason: 'Practice IFCSUM requires exactly one message.', events: [], staging: null, counts: { milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 } };
        return readPracticeIfcsum(interchange.messages[0].segs);
      }
      if (interchange.messages.some(m => m.type === 'IFTSAI')) {
        if (interchange.messages.length !== 1)
          return { format: 'IFTSAI', status: 'rejected', reason: 'Practice IFTSAI requires exactly one message.', events: [], staging: null, counts: { milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 } };
        return readPracticeIftsai(interchange.messages[0].segs);
      }
      if (interchange.messages.some(m => m.type === 'COPARN')) {
        if (interchange.messages.length !== 1)
          return { format: 'COPARN', status: 'rejected', reason: 'Practice COPARN requires exactly one message.', events: [], staging: null, counts: { milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 } };
        return readPracticeCoparn(interchange.messages[0].segs);
      }
      if (interchange.messages.some(m => m.type === 'IFTMIN')) {
        if (interchange.messages.length !== 1)
          return { format: 'IFTMIN', status: 'rejected', reason: 'Practice IFTMIN requires exactly one message.', events: [], staging: null, counts: { milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 } };
        return readPracticeIftmin(interchange.messages[0].segs);
      }
    } catch { /* Let the shared parser report malformed envelope details below. */ }
  }
  if (sniff(text) === 'x12') {
    try {
      const interchange = readX12(text);
      if (interchange.messages.some(m => m.type === '990')) {
        const reject = (reason: string): PracticeEdiResult => ({ format: 'X12 990', status: 'rejected', reason, events: [], staging: null, counts: { milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 } });
        if (interchange.messages.length !== 1) return reject('Practice 990 requires exactly one transaction.');
        const segments = interchange.messages[0].segs;
        if (segments.length !== 3 || segments.map(tag).join(',') !== 'ST,B1,SE') return reject('Practice 990 supports only ST, B1 and SE; other terms need review.');
        const b1 = segments[1], carrier = el(b1, 1), reference = el(b1, 2), code = el(b1, 4);
        if (!carrier || !reference || (code !== 'A' && code !== 'D') || el(b1, 3) || b1.slice(5).some(e => e.some(c => c.trim()))) return reject('Unsupported or incomplete B1 response.');
        const matchingLoads = loads.filter(l => l.ref === reference);
        if (matchingLoads.length !== 1 || !matchingLoads[0].simulated || matchingLoads[0].status !== 'Tendering') return reject('Reference does not uniquely match a tendering simulated load.');
        const load = matchingLoads[0];
        const matches = load.legs.flatMap(l => l.tenders).filter(t => PARTY[t.partyId]?.code === carrier && t.loadId === load.id && t.status === 'sent' && t.expiresAt > now);
        if (matches.length !== 1) return reject('Carrier does not uniquely match an unexpired open tender.');
        const tender = matches[0];
        return { format: 'X12 990', status: 'ok', events: [], staging: null, counts: { milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 }, tenderCandidate: { loadId: load.id, tenderId: tender.id, partyId: tender.partyId, response: code === 'A' ? 'accepted' : 'rejected', simulated: true } };
      }
      if (interchange.messages.some(m => m.type === '945')) {
        if (interchange.messages.length !== 1)
          return { format: 'X12 945', status: 'rejected', reason: 'Practice 945 requires exactly one transaction.', events: [], staging: null, counts: { milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 } };
        return readPractice945(interchange.messages[0].segs);
      }
      if (interchange.messages.some(m => m.type === '856')) {
        if (interchange.messages.length !== 1)
          return { format: 'X12 856', status: 'rejected', reason: 'Practice 856 requires exactly one transaction.', events: [], staging: null, counts: { milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 } };
        return readPractice856(interchange.messages[0].segs);
      }
      if (interchange.messages.some(m => m.type === '940')) {
        if (interchange.messages.length !== 1)
          return { format: 'X12 940', status: 'rejected', reason: 'Practice 940 requires exactly one transaction.', events: [], staging: null, counts: { milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 } };
        return readPractice940(interchange.messages[0].segs);
      }
      if (interchange.messages.some(m => m.type === '997')) {
        if (interchange.messages.length !== 1)
          return { format: 'X12 997', status: 'rejected', reason: 'Practice 997 requires exactly one transaction.', events: [], staging: null, counts: { milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 } };
        return readPractice997(interchange.messages[0].segs);
      }
      if (interchange.messages.some(m => m.type === '315')) {
        if (interchange.messages.length !== 1)
          return { format: 'X12 315', status: 'rejected', reason: 'Practice 315 requires exactly one transaction.', events: [], staging: null, counts: { milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 } };
        return readPractice315(interchange.messages[0].segs);
      }
      if (interchange.messages.some(m => m.type === '211')) {
        if (interchange.messages.length !== 1)
          return { format: 'X12 211', status: 'rejected', reason: 'Practice 211 requires exactly one transaction.', events: [], staging: null, counts: { milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 } };
        return readPractice211(interchange.messages[0].segs);
      }
      if (interchange.messages.some(m => m.type === '300')) {
        if (interchange.messages.length !== 1)
          return { format: 'X12 300', status: 'rejected', reason: 'Practice 300 requires exactly one transaction.', events: [], staging: null, counts: { milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 } };
        return readPractice300(interchange.messages[0].segs);
      }
      if (interchange.messages.some(m => m.type === '204')) {
        if (interchange.messages.length !== 1)
          return { format: 'X12 204', status: 'rejected', reason: 'Practice 204 requires exactly one transaction.', events: [], staging: null, counts: { milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 } };
        return readPractice204(interchange.messages[0].segs);
      }
    } catch { /* Let the shared parser report malformed envelope details below. */ }
  }
  const result = ingest(name, text, ships, now);
  if (result.status === 'ok' && (result.format === 'INVOIC' || result.format === 'X12 210')) {
    const invoices = result.events.filter((e): e is Extract<KernelEvent, { type: 'INVOICE_RECEIVED' }> => e.type === 'INVOICE_RECEIVED');
    // Audit matches references case-insensitively and ignores spaces and hyphens. Use the same
    // normalization and include leg references, so an apparently unique match cannot resolve to
    // another shipment when the invoice is projected into audit.
    const norm = (s: string) => s.toUpperCase().replace(/[\s-]/g, '');
    const events: KernelEvent[] = [];
    for (const e of invoices) {
      const matched = new Set<string>();
      for (const line of e.invoice.lines) {
        const ref = norm(line.ref || '');
        const hits = [...ships.values()].filter(s => ref && [s.plan.ref, ...Object.values(s.plan.refs), ...s.legs.flatMap(l => [l.details.container, l.details.lr, l.details.ewayBill])].some(r => (typeof r === 'string' || typeof r === 'number') && norm(String(r)) === ref));
        if (hits.length !== 1 || !hits[0].plan.sim || hits[0].events.some(x => x.ws === 'live'))
          return { ...result, status: 'rejected', reason: `Invoice reference ${ref || '(missing)'} does not uniquely match a sandbox shipment.`, events: [], counts: { milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 } };
        matched.add(hits[0].id);
      }
      if (matched.size !== 1) return { ...result, status: 'rejected', reason: 'Each practice invoice must refer to one sandbox shipment.', events: [], counts: { milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 } };
      const { ws: _ws, ...sandboxEvent } = e;
      events.push({ ...sandboxEvent, shipmentId: [...matched][0], source: 'sim', actor: 'sim' });
    }
    return { ...result, events };
  }
  if (result.format !== 'IFTSTA' && result.format !== 'X12 214')
    return { format: result.format, status: 'rejected', reason: result.reason ?? 'Only IFTSTA, X12 214, INVOIC, X12 210, X12 990, X12 945, X12 856, X12 940, X12 204, DESADV, IFTMIN, X12 997, X12 315, APERAK, IFCSUM, X12 211, IFTSAI, COPARN and X12 300 files are supported in this practice reader.', events: [], staging: null, counts: { milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 } };
  const events = result.events.filter((e) => e.type === 'MILESTONE').map((e) => {
    const { ws: _ws, ...sandboxEvent } = e;
    return { ...sandboxEvent, source: 'sim' as const, note: `Simulated practice EDI: ${e.note ?? name}` } as KernelEvent;
  });
  const staging: StagingItem | null = result.staging ? (() => {
    const { ws: _ws, ...sandboxItem } = result.staging;
    return { ...sandboxItem, source: 'sim', label: `Simulated practice: ${sandboxItem.label}` };
  })() : null;
  return { ...result, events, staging };
}

