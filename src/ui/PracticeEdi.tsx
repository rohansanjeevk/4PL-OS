import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { projectPracticeEdiRejections } from '@/kernel/edi/practice';
import { practiceEdiTenders } from '@/kernel/practiceeditenders';
import * as tm from '@/kernel/timemachine';
import { sources } from '@/kernel/sources';
import { PARTY } from '@/kernel/ref';
import { Btn } from './bits';

/** Only built-in, synthetic messages can be run here. Nothing is sent to a partner. */
export function PracticeEdi() {
  const k = useKernel();
  const [shipment, setShipment] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [selectedTender, setSelectedTender] = useState('');
  const [tenderMessage, setTenderMessage] = useState('');
  const [warehouseMessage, setWarehouseMessage] = useState('');
  const [statusMessage, setStatusMessage] = useState('');
  const [loadTenderMessage, setLoadTenderMessage] = useState('');
  const [despatchMessage, setDespatchMessage] = useState('');
  const [instructionMessage, setInstructionMessage] = useState('');
  const [invoiceMessage, setInvoiceMessage] = useState('');
  const [ackMessage, setAckMessage] = useState('');
  const [oceanMessage, setOceanMessage] = useState('');
  const [aperakMessage, setAperakMessage] = useState('');
  const [ifcsumMessage, setIfcsumMessage] = useState('');
  const [bolMessage, setBolMessage] = useState('');
  const [scheduleMessage, setScheduleMessage] = useState('');
  const [announcementMessage, setAnnouncementMessage] = useState('');
  const [bookingMessage, setBookingMessage] = useState('');
  const rejections = useMemo(() => projectPracticeEdiRejections(k.events), [k.events]);
  if (!k.canSimulate) return null;
  const options = [...k.shipments.values()].filter(s => !!s.plan.sim && s.events.every(e => e.ws !== 'live'));
  const tenders = practiceEdiTenders(k.loads.values(), k.now, k.canSimulate);
  const preview990 = async (response: 'accepted' | 'rejected') => {
    setTenderMessage('');
    try {
      const edi = await sources.practiceEdi.load();
      const choice = tenders.find(t => t.key === selectedTender);
      if (!choice) throw new Error('Choose a current practice tender.');
      const file = edi.practiceEdi990Sample(k.workspace, choice.load.ref, PARTY[choice.tender.partyId].code, response);
      const result = edi.readPracticeEdi(k.workspace, file.name, file.text, k.shipments, tm.viewNow(), [...k.loads.values()]);
      if (result.status !== 'ok' || result.tenderCandidate?.tenderId !== choice.tender.id) throw new Error(result.reason ?? 'The sample does not uniquely match this tender.');
      setTenderMessage(`Simulated X12 990: ${PARTY[choice.tender.partyId].name} ${response === 'accepted' ? 'accepts' : 'declines'} ${choice.load.ref}. Review only: no response was recorded and no load was booked.`);
    } catch (e) { setTenderMessage(`Sample refused: ${(e as Error).message}`); }
  };
  const previewWarehouse = async (kind: 'x12-945' | 'x12-856' | 'x12-940') => {
    setWarehouseMessage('');
    try {
      const edi = await sources.practiceEdi.load();
      const file = edi.practiceEdiSample(k.workspace, kind);
      const result = edi.readPracticeEdi(k.workspace, file.name, file.text, k.shipments, tm.viewNow(), [...k.loads.values()]);
      const candidate = result.dispatchCandidate ?? result.shipNoticeCandidate ?? result.shippingOrderCandidate;
      const items = candidate?.items.map(item => `${'quantityShipped' in item ? item.quantityShipped : item.quantityOrdered} ${item.unit} of ${item.productId}`).join(', ');
      if (result.status !== 'ok' || !candidate?.simulated || result.events.length || result.staging
        || candidate.totalUnits !== candidate.items.reduce((sum, item) => sum + ('quantityShipped' in item ? item.quantityShipped : item.quantityOrdered), 0))
        throw new Error(result.reason ?? 'The sample does not read as a review candidate.');
      if (result.dispatchCandidate) {
        const c = result.dispatchCandidate;
        setWarehouseMessage(`Simulated X12 945 warehouse shipping advice: order ${c.depositorOrder}, warehouse shipment ${c.warehouseShipmentId}, shipped ${c.shippedDate} to ${c.shipTo}. Items: ${items}. Total ${c.totalUnits} EA. Review only: nothing was recorded and no stock movement was recorded.`);
      } else if (result.shipNoticeCandidate) {
        const c = result.shipNoticeCandidate;
        setWarehouseMessage(`Simulated X12 856 ship notice: shipment ${c.shipmentId}, purchase order ${c.purchaseOrder}, shipped ${c.shippedDate} from ${c.shipFrom} to ${c.shipTo}. Items: ${items}. Total ${c.totalUnits} EA. Review only: nothing was recorded and no receipt was recorded.`);
      } else if (result.shippingOrderCandidate) {
        const c = result.shippingOrderCandidate;
        setWarehouseMessage(`Simulated X12 940 warehouse shipping order: order ${c.orderId}, purchase order ${c.purchaseOrder}, requested ship date ${c.requestedShipDate}, ship to ${c.shipTo}. Items: ${items}. Total ${c.totalUnits} EA. Review only: nothing was recorded, no shipping order was recorded and no stock was moved.`);
      }
    } catch (e) { setWarehouseMessage(`Sample refused: ${(e as Error).message}`); }
  };
  const previewStatus = async (kind: 'x12-214' | 'iftsta') => {
    setStatusMessage('');
    try {
      const edi = await sources.practiceEdi.load();
      const file = edi.practiceEdiSample(k.workspace, kind);
      const result = edi.readPracticeEdi(k.workspace, file.name, file.text, k.shipments, tm.viewNow(), [...k.loads.values()]);
      const expectedFormat = kind === 'x12-214' ? 'X12 214' : 'IFTSTA';
      const candidate = result.staging?.candidates[0];
      const milestone = result.events[0];
      // The reader may return a milestone event or a staging candidate; either is shown and discarded, never recorded.
      if (result.status !== 'ok' || result.format !== expectedFormat || result.counts.invoices !== 0
        || result.counts.milestones + result.counts.staged !== 1
        || result.events.length !== result.counts.milestones
        || (result.staging ? result.counts.staged !== 1 || result.staging.source !== 'sim' || result.staging.candidates.length !== 1 : result.counts.staged !== 0)
        || (milestone && (milestone.type !== 'MILESTONE' || milestone.source !== 'sim')))
        throw new Error(result.reason ?? 'The sample does not read as one review candidate.');
      const code = (candidate?.code ?? (milestone?.type === 'MILESTONE' ? milestone.code : '')).toLowerCase().replaceAll('_', ' ');
      const reference = candidate?.ref;
      const location = candidate?.location ?? (milestone?.type === 'MILESTONE' ? milestone.locationId : undefined);
      if (!code || !location) throw new Error('The sample does not read as one review candidate.');
      setStatusMessage(`Simulated ${expectedFormat} status${reference ? `: reference ${reference},` : ':'} status ${code} at ${location}. Review only: nothing was recorded, and no milestone or staging item was recorded.`);
    } catch (e) { setStatusMessage(`Sample refused: ${(e as Error).message}`); }
  };
  const preview204 = async () => {
    setLoadTenderMessage('');
    try {
      const edi = await sources.practiceEdi.load();
      const file = edi.practiceEdiSample(k.workspace, 'x12-204');
      const result = edi.readPracticeEdi(k.workspace, file.name, file.text, k.shipments, tm.viewNow(), [...k.loads.values()]);
      const c = result.loadTenderCandidate;
      const sum = (role: 'load' | 'unload', field: 'weight' | 'pieces') => c?.stops.filter(s => s.role === role).reduce((total, s) => total + s[field], 0);
      if (result.status !== 'ok' || result.format !== 'X12 204' || !c?.simulated || result.events.length || result.staging
        || result.counts.milestones || result.counts.staged || result.counts.invoices
        || c.stops.length < 2 || c.stops[0].role !== 'load' || c.stops[c.stops.length - 1].role !== 'unload'
        || c.stops.some((s, i) => s.sequence !== i + 1 || (i > 0 && s.date < c.stops[i - 1].date))
        || sum('load', 'weight') !== c.totalWeight || sum('unload', 'weight') !== c.totalWeight
        || sum('load', 'pieces') !== c.totalPieces || sum('unload', 'pieces') !== c.totalPieces)
        throw new Error(result.reason ?? 'The sample does not read as one review candidate.');
      const stops = c.stops.map(s => `${s.role} at ${s.party} on ${s.date} (${s.weight} ${s.weightUnit}, ${s.pieces} pieces)`).join('; ');
      setLoadTenderMessage(`Simulated X12 204 load tender: load ${c.loadId}, purchase order ${c.purchaseOrder}, carrier ${c.carrierCode}, payment ${c.paymentMethod}. Stops: ${stops}. Total ${c.totalWeight} L, ${c.totalPieces} pieces. Review only: nothing was recorded, and no booking, award or staging item was recorded.`);
    } catch (e) { setLoadTenderMessage(`Sample refused: ${(e as Error).message}`); }
  };
  const previewDesadv = async () => {
    setDespatchMessage('');
    try {
      const edi = await sources.practiceEdi.load();
      const file = edi.practiceEdiSample(k.workspace, 'desadv');
      const result = edi.readPracticeEdi(k.workspace, file.name, file.text, k.shipments, tm.viewNow(), [...k.loads.values()]);
      const c = result.despatchAdviceCandidate;
      const isoDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
      if (result.status !== 'ok' || result.format !== 'DESADV' || !c?.simulated || result.events.length || result.staging
        || result.tenderCandidate || result.dispatchCandidate || result.shipNoticeCandidate || result.shippingOrderCandidate || result.loadTenderCandidate || result.transportInstructionCandidate || result.functionalAckCandidate || result.oceanStatusCandidate
        || result.counts.milestones || result.counts.staged || result.counts.ignored || result.counts.known || result.counts.invoices
        || !c.documentId || !c.purchaseOrder || c.documentId === c.purchaseOrder || !c.shipFrom || !c.shipTo
        || !isoDate(c.documentDate) || !isoDate(c.despatchedDate) || c.despatchedDate < c.documentDate
        || !c.items.length
        || c.items.some((item, i) => item.line !== i + 1 || !item.productId || item.unit !== 'PCE'
          || !Number.isSafeInteger(item.quantityDespatched) || item.quantityDespatched <= 0
          || c.items.some((other, j) => j < i && other.productId === item.productId))
        || !Number.isSafeInteger(c.totalUnits)
        || c.totalUnits !== c.items.reduce((total, item) => total + item.quantityDespatched, 0))
        throw new Error(result.reason ?? 'The sample does not read as one review candidate.');
      const items = c.items.map(item => `${item.quantityDespatched} ${item.unit} of ${item.productId}`).join(', ');
      setDespatchMessage(`Simulated EDIFACT DESADV despatch advice: document ${c.documentId}, purchase order ${c.purchaseOrder}, despatched ${c.despatchedDate} from ${c.shipFrom} to ${c.shipTo}. Items: ${items}. Total ${c.totalUnits} PCE. Review only: nothing was recorded, and no receipt, stock movement, staging item or booking was recorded.`);
    } catch (e) { setDespatchMessage(`Sample refused: ${(e as Error).message}`); }
  };
  const previewIftmin = async () => {
    setInstructionMessage('');
    try {
      const edi = await sources.practiceEdi.load();
      const file = edi.practiceEdiSample(k.workspace, 'iftmin');
      const result = edi.readPracticeEdi(k.workspace, file.name, file.text, k.shipments, tm.viewNow(), [...k.loads.values()]);
      const c = result.transportInstructionCandidate;
      const isoDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
      if (result.status !== 'ok' || result.format !== 'IFTMIN' || !c?.simulated || result.events.length || result.staging
        || result.tenderCandidate || result.dispatchCandidate || result.shipNoticeCandidate || result.shippingOrderCandidate || result.loadTenderCandidate || result.despatchAdviceCandidate || result.functionalAckCandidate || result.oceanStatusCandidate
        || result.counts.milestones || result.counts.staged || result.counts.ignored || result.counts.known || result.counts.invoices
        || !c.instructionId || !c.purchaseOrder || !c.journeyId
        || c.instructionId === c.purchaseOrder || c.instructionId === c.journeyId || c.purchaseOrder === c.journeyId
        || c.mode !== 'road' || !c.consignor || !c.consignee || c.consignor === c.consignee
        || !c.loadPlace.code || !c.loadPlace.name || !c.dischargePlace.code || !c.dischargePlace.name
        || c.loadPlace.code === c.dischargePlace.code || !c.equipment.id || !c.equipment.type
        || !isoDate(c.documentDate) || !isoDate(c.shipmentDate) || !isoDate(c.deliveryDate)
        || c.shipmentDate < c.documentDate || c.deliveryDate < c.shipmentDate
        || !c.items.length
        || c.items.some((item, i) => item.line !== i + 1 || item.packageType !== 'CT'
          || !Number.isSafeInteger(item.packages) || item.packages <= 0
          || !Number.isSafeInteger(item.grossWeightKg) || item.grossWeightKg <= 0)
        || !Number.isSafeInteger(c.totalPackages) || !Number.isSafeInteger(c.totalGrossWeightKg)
        || c.totalPackages !== c.items.reduce((total, item) => total + item.packages, 0)
        || c.totalGrossWeightKg !== c.items.reduce((total, item) => total + item.grossWeightKg, 0))
        throw new Error(result.reason ?? 'The sample does not read as one review candidate.');
      const items = c.items.map(item => `${item.packages} ${item.packageType} (${item.grossWeightKg} kg)`).join(', ');
      setInstructionMessage(`Simulated EDIFACT IFTMIN transport instruction: instruction ${c.instructionId}, purchase order ${c.purchaseOrder}, journey ${c.journeyId}, by ${c.mode}. Shipment ${c.shipmentDate} from ${c.consignor} (${c.loadPlace.code} ${c.loadPlace.name}) to ${c.consignee} (${c.dischargePlace.code} ${c.dischargePlace.name}), delivery ${c.deliveryDate}. Equipment ${c.equipment.id} (${c.equipment.type}). Goods: ${items}. Total ${c.totalPackages} CT, ${c.totalGrossWeightKg} kg. Review only: nothing was recorded, and no booking, award or staging item was recorded.`);
    } catch (e) { setInstructionMessage(`Sample refused: ${(e as Error).message}`); }
  };
  const previewInvoice = async (kind: 'x12-210' | 'invoic') => {
    setInvoiceMessage('');
    try {
      const ship = options.find(s => s.id === shipment);
      if (!ship) throw new Error('Choose a practice shipment.');
      const ref = ship.plan.ref.trim();
      if (!/^[A-Za-z0-9-]{1,80}$/.test(ref)) throw new Error('This sample needs an alphanumeric shipment reference.');
      const edi = await sources.practiceEdi.load();
      const file = edi.practiceEdiSample(k.workspace, kind);
      const result = edi.readPracticeEdi(k.workspace, file.name, file.text.replaceAll('SAMPLE-REF', ref), k.shipments, tm.viewNow(), [...k.loads.values()]);
      const expectedFormat = kind === 'x12-210' ? 'X12 210' : 'INVOIC';
      const event = result.events[0];
      const invoice = event?.type === 'INVOICE_RECEIVED' ? event.invoice : undefined;
      // The reader returns an invoice event; it is shown and discarded, never recorded.
      if (result.status !== 'ok' || result.format !== expectedFormat || result.staging
        || result.tenderCandidate || result.dispatchCandidate || result.shipNoticeCandidate || result.shippingOrderCandidate || result.loadTenderCandidate || result.despatchAdviceCandidate || result.transportInstructionCandidate || result.functionalAckCandidate || result.oceanStatusCandidate
        || result.counts.milestones || result.counts.staged || result.counts.ignored || result.counts.known || result.counts.invoices !== 1
        || result.events.length !== 1 || event?.type !== 'INVOICE_RECEIVED' || event.shipmentId !== ship.id
        || event.source !== 'sim' || event.ws === 'live' || !invoice
        || invoice.number !== (kind === 'x12-210' ? 'SIMINV210' : 'SIMINV001') || invoice.ccy !== 'USD'
        || !invoice.lines.length
        || invoice.lines.some((line, i) => line.n !== i + 1 || line.ref !== ref || !line.description
          || !Number.isFinite(line.amount) || line.amount <= 0)
        || !Number.isFinite(invoice.total) || invoice.total <= 0
        || Math.abs(invoice.total - invoice.lines.reduce((total, line) => total + line.amount, 0)) > 0.005)
        throw new Error(result.reason ?? 'The sample does not read as one review candidate.');
      const lines = invoice.lines.map(line => `${line.description} ${invoice.ccy} ${line.amount}`).join(', ');
      setInvoiceMessage(`Simulated ${expectedFormat} freight invoice ${invoice.number} for ${ref}: ${lines}. Total ${invoice.ccy} ${invoice.total}. Review only: nothing was recorded, and no invoice was added to Freight audit.`);
    } catch (e) { setInvoiceMessage(`Sample refused: ${(e as Error).message}`); }
  };
  const preview997 = async () => {
    setAckMessage('');
    try {
      const edi = await sources.practiceEdi.load();
      const file = edi.practiceEdiSample(k.workspace, 'x12-997');
      const result = edi.readPracticeEdi(k.workspace, file.name, file.text, k.shipments, tm.viewNow(), [...k.loads.values()]);
      const c = result.functionalAckCandidate;
      if (result.status !== 'ok' || result.format !== 'X12 997' || !c?.simulated || result.events.length || result.staging
        || result.tenderCandidate || result.dispatchCandidate || result.shipNoticeCandidate || result.shippingOrderCandidate || result.loadTenderCandidate || result.despatchAdviceCandidate || result.transportInstructionCandidate || result.oceanStatusCandidate
        || result.counts.milestones || result.counts.staged || result.counts.ignored || result.counts.known || result.counts.invoices
        || !/^[A-Z]{2}$/.test(c.functionalGroup) || !/^[1-9]\d{0,8}$/.test(c.groupControlNumber)
        || !['accepted', 'accepted-with-errors', 'partially-accepted', 'rejected'].includes(c.acknowledgement)
        || ![c.transactionSetsIncluded, c.transactionSetsReceived, c.transactionSetsAccepted].every(n => Number.isSafeInteger(n) && n >= 0)
        || c.transactionSetsIncluded < 1 || c.transactionSetsReceived < 1
        || c.transactionSetsReceived > c.transactionSetsIncluded || c.transactionSetsAccepted > c.transactionSetsReceived
        || (c.acknowledgement === 'accepted' && (c.transactionSetsReceived !== c.transactionSetsIncluded || c.transactionSetsAccepted !== c.transactionSetsIncluded))
        || (c.acknowledgement === 'accepted-with-errors' && c.transactionSetsAccepted !== c.transactionSetsReceived)
        || (c.acknowledgement === 'partially-accepted' && (c.transactionSetsAccepted === 0 || c.transactionSetsAccepted === c.transactionSetsReceived))
        || (c.acknowledgement === 'rejected' && c.transactionSetsAccepted !== 0))
        throw new Error(result.reason ?? 'The sample does not read as one review candidate.');
      setAckMessage(`Simulated X12 997 functional acknowledgement: group ${c.functionalGroup}, group control ${c.groupControlNumber}, ${c.acknowledgement.replaceAll('-', ' ')}. Transaction sets included ${c.transactionSetsIncluded}, received ${c.transactionSetsReceived}, accepted ${c.transactionSetsAccepted}. Review only: nothing was recorded, and no acknowledgement was accepted or rejected.`);
    } catch (e) { setAckMessage(`Sample refused: ${(e as Error).message}`); }
  };
  const preview315 = async () => {
    setOceanMessage('');
    try {
      const edi = await sources.practiceEdi.load();
      const file = edi.practiceEdiSample(k.workspace, 'x12-315');
      const result = edi.readPracticeEdi(k.workspace, file.name, file.text, k.shipments, tm.viewNow(), [...k.loads.values()]);
      const c = result.oceanStatusCandidate;
      const isoDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
      if (result.status !== 'ok' || result.format !== 'X12 315' || !c?.simulated || result.events.length || result.staging
        || result.tenderCandidate || result.dispatchCandidate || result.shipNoticeCandidate || result.shippingOrderCandidate || result.loadTenderCandidate || result.despatchAdviceCandidate || result.transportInstructionCandidate || result.functionalAckCandidate
        || result.counts.milestones || result.counts.staged || result.counts.ignored || result.counts.known || result.counts.invoices
        || c.status !== 'loaded-on-vessel' || !isoDate(c.statusDate) || !/^([01]\d|2[0-3])[0-5]\d$/.test(c.statusTime)
        || !/^[A-Z]{4}\d{7}$/.test(c.equipment.id) || !/^\d{2}[A-Z]\d$/.test(c.equipment.type) || c.equipment.condition !== 'laden'
        || !/^[A-Z]{5}$/.test(c.location) || !c.billOfLading || !c.booking || c.billOfLading === c.booking
        || !c.vessel.code || !/^[A-Z]{2}$/.test(c.vessel.country) || !c.vessel.voyage || !c.vessel.name
        || c.loadPort.code !== c.location || !c.loadPort.name || c.loadPort.country !== c.location.slice(0, 2)
        || c.loadedDate !== c.statusDate || c.loadedTime !== c.statusTime)
        throw new Error(result.reason ?? 'The sample does not read as one review candidate.');
      setOceanMessage(`Simulated X12 315 ocean status: ${c.status.replaceAll('-', ' ')} at ${c.loadPort.code} ${c.loadPort.name} on ${c.loadedDate} ${c.loadedTime}. Equipment ${c.equipment.id} (${c.equipment.type}, ${c.equipment.condition}), bill of lading ${c.billOfLading}, booking ${c.booking}, vessel ${c.vessel.name} (${c.vessel.code}, voyage ${c.vessel.voyage}). Review only: nothing was recorded, and no milestone or staging item was recorded.`);
    } catch (e) { setOceanMessage(`Sample refused: ${(e as Error).message}`); }
  };
  const previewAperak = async () => {
    setAperakMessage('');
    try {
      const edi = await sources.practiceEdi.load();
      const file = edi.practiceEdiSample(k.workspace, 'aperak');
      const result = edi.readPracticeEdi(k.workspace, file.name, file.text, k.shipments, tm.viewNow(), [...k.loads.values()]);
      const c = result.applicationErrorCandidate;
      if (result.status !== 'ok' || result.format !== 'APERAK' || !c?.simulated || result.events.length || result.staging
        || result.tenderCandidate || result.dispatchCandidate || result.shipNoticeCandidate || result.shippingOrderCandidate || result.loadTenderCandidate || result.despatchAdviceCandidate || result.transportInstructionCandidate || result.functionalAckCandidate || result.oceanStatusCandidate
        || result.counts.milestones || result.counts.staged || result.counts.ignored || result.counts.known || result.counts.invoices
        || !c.documentId || !/^\d{4}-\d{2}-\d{2}$/.test(c.documentDate) || new Date(`${c.documentDate}T00:00:00Z`).toISOString().slice(0, 10) !== c.documentDate
        || c.outcome !== 'application-error' || c.originalReference.qualifier !== 'ON' || !c.originalReference.id || c.originalReference.id === c.documentId
        || !c.sender || !c.error.code || !c.error.description || !Number.isSafeInteger(c.error.line) || c.error.line < 1)
        throw new Error(result.reason ?? 'The sample does not read as one review candidate.');
      setAperakMessage(`Simulated EDIFACT APERAK application error: document ${c.documentId} dated ${c.documentDate}, original order ${c.originalReference.id}, sender ${c.sender}. Error ${c.error.code} on line ${c.error.line}: ${c.error.description}. Review only: nothing was recorded, and no error or acknowledgement was recorded.`);
    } catch (e) { setAperakMessage(`Sample refused: ${(e as Error).message}`); }
  };
  const previewIfcsum = async () => {
    setIfcsumMessage('');
    try {
      const edi = await sources.practiceEdi.load();
      const file = edi.practiceEdiSample(k.workspace, 'ifcsum');
      const result = edi.readPracticeEdi(k.workspace, file.name, file.text, k.shipments, tm.viewNow(), [...k.loads.values()]);
      const c = result.consolidationSummaryCandidate;
      if (result.status !== 'ok' || result.format !== 'IFCSUM' || !c?.simulated || result.events.length || result.staging
        || result.tenderCandidate || result.dispatchCandidate || result.shipNoticeCandidate || result.shippingOrderCandidate || result.loadTenderCandidate || result.despatchAdviceCandidate || result.transportInstructionCandidate || result.functionalAckCandidate || result.oceanStatusCandidate || result.applicationErrorCandidate
        || result.counts.milestones || result.counts.staged || result.counts.ignored || result.counts.known || result.counts.invoices
        || !c.documentId || !/^\d{4}-\d{2}-\d{2}$/.test(c.documentDate) || new Date(`${c.documentDate}T00:00:00Z`).toISOString().slice(0, 10) !== c.documentDate
        || !c.journeyId || c.journeyId === c.documentId || c.mode !== 'road'
        || !/^[A-Z]{4}\d{7}$/.test(c.equipment.id) || !/^\d{2}[A-Z]\d$/.test(c.equipment.type)
        || !c.consignments.length || c.consignments.some((x, i) => x.line !== i + 1 || !x.id || x.packageType !== 'CT'
          || !Number.isSafeInteger(x.packages) || x.packages < 1 || !Number.isSafeInteger(x.grossWeightKg) || x.grossWeightKg < 1)
        || new Set(c.consignments.map(x => x.id)).size !== c.consignments.length
        || c.totalPackages !== c.consignments.reduce((sum, x) => sum + x.packages, 0)
        || c.totalGrossWeightKg !== c.consignments.reduce((sum, x) => sum + x.grossWeightKg, 0))
        throw new Error(result.reason ?? 'The sample does not read as one review candidate.');
      const items = c.consignments.map(x => `${x.id}: ${x.packages} CT, ${x.grossWeightKg} kg`).join('; ');
      setIfcsumMessage(`Simulated EDIFACT IFCSUM consolidation summary: document ${c.documentId} dated ${c.documentDate}, journey ${c.journeyId} by ${c.mode}, equipment ${c.equipment.id} (${c.equipment.type}). Consignments: ${items}. Total ${c.totalPackages} CT, ${c.totalGrossWeightKg} kg. Review only: nothing was recorded, and no consolidation or staging item was recorded.`);
    } catch (e) { setIfcsumMessage(`Sample refused: ${(e as Error).message}`); }
  };
  const preview211 = async () => {
    setBolMessage('');
    try {
      const edi = await sources.practiceEdi.load();
      const file = edi.practiceEdiSample(k.workspace, 'x12-211');
      const result = edi.readPracticeEdi(k.workspace, file.name, file.text, k.shipments, tm.viewNow(), [...k.loads.values()]);
      const c = result.billOfLadingCandidate;
      if (result.status !== 'ok' || result.format !== 'X12 211' || !c?.simulated || result.events.length || result.staging
        || result.tenderCandidate || result.dispatchCandidate || result.shipNoticeCandidate || result.shippingOrderCandidate || result.loadTenderCandidate || result.despatchAdviceCandidate || result.transportInstructionCandidate || result.functionalAckCandidate || result.oceanStatusCandidate || result.applicationErrorCandidate || result.consolidationSummaryCandidate
        || result.counts.milestones || result.counts.staged || result.counts.ignored || result.counts.known || result.counts.invoices
        || !/^[A-Z]{2,4}$/.test(c.carrierCode) || c.paymentMethod !== 'PP' || !c.billOfLading
        || !/^\d{4}-\d{2}-\d{2}$/.test(c.date) || new Date(`${c.date}T00:00:00Z`).toISOString().slice(0, 10) !== c.date
        || !/^([01]\d|2[0-3])[0-5]\d$/.test(c.time) || !c.carrierReference || c.carrierReference === c.billOfLading
        || !c.purchaseOrder || c.purchaseOrder === c.billOfLading || c.purchaseOrder === c.carrierReference
        || !c.shipper || !c.consignee || c.shipper === c.consignee
        || !c.lines.length || c.lines.some((x, i) => x.line !== i + 1 || !x.description || x.packageType !== 'CT'
          || !Number.isSafeInteger(x.quantity) || x.quantity < 1 || !Number.isSafeInteger(x.weightKg) || x.weightKg < 1
          || !/^\d{2,3}$/.test(x.freightClass))
        || new Set(c.lines.map(x => x.description)).size !== c.lines.length
        || c.totalQuantity !== c.lines.reduce((sum, x) => sum + x.quantity, 0)
        || c.totalWeightKg !== c.lines.reduce((sum, x) => sum + x.weightKg, 0))
        throw new Error(result.reason ?? 'The sample does not read as one review candidate.');
      const items = c.lines.map(x => `${x.description}: ${x.quantity} CT, ${x.weightKg} kg, class ${x.freightClass}`).join('; ');
      setBolMessage(`Simulated X12 211 bill of lading: ${c.billOfLading} dated ${c.date} ${c.time}, carrier ${c.carrierCode}, prepaid, carrier reference ${c.carrierReference}, purchase order ${c.purchaseOrder}, shipper ${c.shipper}, consignee ${c.consignee}. Lines: ${items}. Total ${c.totalQuantity} CT, ${c.totalWeightKg} kg. Review only: nothing was recorded, and no bill of lading or booking was recorded.`);
    } catch (e) { setBolMessage(`Sample refused: ${(e as Error).message}`); }
  };
  const previewIftsai = async () => {
    setScheduleMessage('');
    try {
      const edi = await sources.practiceEdi.load();
      const file = edi.practiceEdiSample(k.workspace, 'iftsai');
      const result = edi.readPracticeEdi(k.workspace, file.name, file.text, k.shipments, tm.viewNow(), [...k.loads.values()]);
      const c = result.scheduleCandidate;
      const isoDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
      if (result.status !== 'ok' || result.format !== 'IFTSAI' || !c?.simulated || result.events.length || result.staging
        || result.tenderCandidate || result.dispatchCandidate || result.shipNoticeCandidate || result.shippingOrderCandidate || result.loadTenderCandidate || result.despatchAdviceCandidate || result.transportInstructionCandidate || result.functionalAckCandidate || result.oceanStatusCandidate || result.applicationErrorCandidate || result.consolidationSummaryCandidate || result.billOfLadingCandidate
        || result.counts.milestones || result.counts.staged || result.counts.ignored || result.counts.known || result.counts.invoices
        || !c.documentId || !isoDate(c.documentDate) || !c.voyage || c.voyage === c.documentId || c.mode !== 'maritime' || !c.carrier
        || !/^[A-Z]{5}$/.test(c.loadPort.code) || !c.loadPort.name || !/^[A-Z]{5}$/.test(c.dischargePort.code) || !c.dischargePort.name
        || c.loadPort.code === c.dischargePort.code || !isoDate(c.departureDate) || !isoDate(c.arrivalDate)
        || c.departureDate < c.documentDate || c.arrivalDate < c.departureDate)
        throw new Error(result.reason ?? 'The sample does not read as one review candidate.');
      setScheduleMessage(`Simulated EDIFACT IFTSAI forwarding schedule: document ${c.documentId} dated ${c.documentDate}, voyage ${c.voyage} by ${c.mode}, carrier ${c.carrier}, ${c.loadPort.name} (${c.loadPort.code}) to ${c.dischargePort.name} (${c.dischargePort.code}), departing ${c.departureDate}, arriving ${c.arrivalDate}. Review only: nothing was recorded, and no schedule or booking was recorded.`);
    } catch (e) { setScheduleMessage(`Sample refused: ${(e as Error).message}`); }
  };
  const previewCoparn = async () => {
    setAnnouncementMessage('');
    try {
      const edi = await sources.practiceEdi.load();
      const file = edi.practiceEdiSample(k.workspace, 'coparn');
      const result = edi.readPracticeEdi(k.workspace, file.name, file.text, k.shipments, tm.viewNow(), [...k.loads.values()]);
      const c = result.announcementCandidate;
      const isoDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
      if (result.status !== 'ok' || result.format !== 'COPARN' || !c?.simulated || result.events.length || result.staging
        || result.tenderCandidate || result.dispatchCandidate || result.shipNoticeCandidate || result.shippingOrderCandidate || result.loadTenderCandidate || result.despatchAdviceCandidate || result.transportInstructionCandidate || result.functionalAckCandidate || result.oceanStatusCandidate || result.applicationErrorCandidate || result.consolidationSummaryCandidate || result.billOfLadingCandidate || result.scheduleCandidate
        || result.counts.milestones || result.counts.staged || result.counts.ignored || result.counts.known || result.counts.invoices
        || !c.documentId || !isoDate(c.documentDate) || !c.booking || c.booking === c.documentId || !c.carrier
        || !/^[A-Z]{5}$/.test(c.releasePlace.code) || !c.releasePlace.name || !/^[A-Z]{5}$/.test(c.returnPlace.code) || !c.returnPlace.name
        || c.releasePlace.code === c.returnPlace.code || !isoDate(c.releaseDate) || !isoDate(c.returnDate)
        || c.releaseDate < c.documentDate || c.returnDate < c.releaseDate
        || !c.containers.length || c.containers.length > 8
        || c.containers.some(x => !/^[A-Z]{4}\d{7}$/.test(x.id) || !['22G1', '45G1'].includes(x.type))
        || new Set(c.containers.map(x => x.id)).size !== c.containers.length)
        throw new Error(result.reason ?? 'The sample does not read as one review candidate.');
      const containers = c.containers.map(x => `${x.id} (${x.type})`).join(', ');
      setAnnouncementMessage(`Simulated EDIFACT COPARN container announcement: document ${c.documentId} dated ${c.documentDate}, booking ${c.booking}, carrier ${c.carrier}. Release empty containers at ${c.releasePlace.name} (${c.releasePlace.code}) on ${c.releaseDate}, return to ${c.returnPlace.name} (${c.returnPlace.code}) by ${c.returnDate}. Containers: ${containers}. Review only: nothing was recorded, and no container release, return or booking was recorded.`);
    } catch (e) { setAnnouncementMessage(`Sample refused: ${(e as Error).message}`); }
  };
  const preview300 = async () => {
    setBookingMessage('');
    try {
      const edi = await sources.practiceEdi.load();
      const file = edi.practiceEdiSample(k.workspace, 'x12-300');
      const result = edi.readPracticeEdi(k.workspace, file.name, file.text, k.shipments, tm.viewNow(), [...k.loads.values()]);
      const c = result.bookingRequestCandidate;
      const isoDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
      if (result.status !== 'ok' || result.format !== 'X12 300' || !c?.simulated || result.events.length || result.staging
        || result.tenderCandidate || result.dispatchCandidate || result.shipNoticeCandidate || result.shippingOrderCandidate || result.loadTenderCandidate || result.despatchAdviceCandidate || result.transportInstructionCandidate || result.functionalAckCandidate || result.oceanStatusCandidate || result.applicationErrorCandidate || result.consolidationSummaryCandidate || result.billOfLadingCandidate || result.scheduleCandidate || result.announcementCandidate
        || result.counts.milestones || result.counts.staged || result.counts.ignored || result.counts.known || result.counts.invoices
        || !c.carrierCode || c.paymentMethod !== 'PP' || !c.booking || !c.purchaseOrder || c.booking === c.purchaseOrder || !c.shipper || !c.consignee || c.shipper === c.consignee
        || !/^[A-Z]{5}$/.test(c.loadPort.code) || !c.loadPort.name || !/^[A-Z]{5}$/.test(c.dischargePort.code) || !c.dischargePort.name
        || c.loadPort.code === c.dischargePort.code || !isoDate(c.requestedShipDate) || !isoDate(c.requestedDeliveryDate)
        || c.requestedDeliveryDate < c.requestedShipDate
        || !c.equipment.length || c.equipment.length > 8
        || c.equipment.some(x => !/^[A-Z]{4}\d{7}$/.test(x.id) || !['22G1', '45G1'].includes(x.type) || !Number.isInteger(x.count) || x.count < 1)
        || new Set(c.equipment.map(x => x.id)).size !== c.equipment.length
        || c.totalEquipment !== c.equipment.reduce((sum, x) => sum + x.count, 0))
        throw new Error(result.reason ?? 'The sample does not read as one review candidate.');
      const equipment = c.equipment.map(x => `${x.count} × ${x.id} (${x.type})`).join(', ');
      setBookingMessage(`Simulated X12 300 ocean booking request: booking ${c.booking}, purchase order ${c.purchaseOrder}, carrier ${c.carrierCode}, prepaid, shipper ${c.shipper}, consignee ${c.consignee}, ${c.loadPort.name} (${c.loadPort.code}) to ${c.dischargePort.name} (${c.dischargePort.code}), requested ship ${c.requestedShipDate}, requested delivery ${c.requestedDeliveryDate}. Equipment: ${equipment}. Total ${c.totalEquipment}. Review only: nothing was recorded, and no booking was recorded.`);
    } catch (e) { setBookingMessage(`Sample refused: ${(e as Error).message}`); }
  };
  const run = async (kind: 'x12-210' | 'invoic', broken = false) => {
    setBusy(true); setMessage('');
    try {
      const r = await k.practiceEdiInvoice(kind, shipment, broken);
      setMessage(r.status === 'ok' ? 'Simulated carrier invoice added to Freight audit for review.' : `Sample refused: ${r.reason}`);
    } catch (e) { setMessage((e as Error).message); }
    finally { setBusy(false); }
  };
  return <section aria-label="Practice EDI examples" className="space-y-2 border-b border-line p-5">
    <h2 className="font-semibold">Practice EDI examples (simulated)</h2>
    <p>Choose a practice shipment and run a synthetic freight invoice. Nothing is sent to a carrier; invoices wait in Freight audit for review.</p>
    <label>Practice shipment <select aria-label="Practice EDI shipment" value={shipment} onChange={e => { setShipment(e.target.value); setInvoiceMessage(''); }}><option value="">Choose</option>{options.map(s => <option key={s.id} value={s.id}>{s.plan.ref}</option>)}</select></label>
    <div className="flex flex-wrap gap-2">
      <Btn kind="line" disabled={!k.canWrite || !shipment || busy} onClick={() => void run('x12-210')}>Run X12 210 sample</Btn>
      <Btn kind="line" disabled={!k.canWrite || !shipment || busy} onClick={() => void run('invoic')}>Run INVOIC sample</Btn>
      <Btn kind="line" disabled={!k.canWrite || !shipment || busy} onClick={() => void run('x12-210', true)}>Try a refused sample</Btn>
    </div>
    {message && <p role="status">{message}</p>}
    <h3 className="font-medium">Practice tender response (X12 990)</h3>
    <p>Choose an open practice tender to inspect a simulated carrier response. No response is recorded.</p>
    <label>Practice tender <select aria-label="Practice EDI tender" value={selectedTender} onChange={e => { setSelectedTender(e.target.value); setTenderMessage(''); }}><option value="">Choose</option>{tenders.map(({ key, load, tender }) => <option key={key} value={key}>{load.ref} · {PARTY[tender.partyId].name}</option>)}</select></label>
    {!tenders.length && <p>No open practice tender. Send a simulated tender first.</p>}
    <div className="flex flex-wrap gap-2"><Btn kind="line" disabled={!selectedTender} onClick={() => preview990('accepted')}>Preview 990 acceptance</Btn><Btn kind="line" disabled={!selectedTender} onClick={() => preview990('rejected')}>Preview 990 decline</Btn></div>
    {tenderMessage && <p role="status">{tenderMessage}</p>}
    <section aria-label="Practice warehouse EDI previews" className="space-y-2">
      <h3 className="font-medium">Practice warehouse messages (X12 945, 856 and 940)</h3>
      <p>Preview a simulated warehouse shipping advice, ship notice or warehouse shipping order. Review only: nothing is recorded, and no stock movement, receipt or shipping order is recorded.</p>
      <div className="flex flex-wrap gap-2">
        <Btn kind="line" onClick={() => previewWarehouse('x12-945')}>Preview 945 sample</Btn>
        <Btn kind="line" onClick={() => previewWarehouse('x12-856')}>Preview 856 sample</Btn>
        <Btn kind="line" onClick={() => previewWarehouse('x12-940')}>Preview 940 sample</Btn>
      </div>
      {warehouseMessage && <p role="status">{warehouseMessage}</p>}
    </section>
    <section aria-label="Practice status EDI previews" className="space-y-2">
      <h3 className="font-medium">Practice status messages (X12 214 and EDIFACT IFTSTA)</h3>
      <p>Preview a simulated carrier status message. Review only: nothing is recorded, and no milestone or staging item is recorded.</p>
      <div className="flex flex-wrap gap-2">
        <Btn kind="line" onClick={() => previewStatus('x12-214')}>Preview 214 sample</Btn>
        <Btn kind="line" onClick={() => previewStatus('iftsta')}>Preview IFTSTA sample</Btn>
      </div>
      {statusMessage && <p role="status">{statusMessage}</p>}
    </section>
    <section aria-label="Practice load tender EDI preview" className="space-y-2">
      <h3 className="font-medium">Practice load tender message (X12 204)</h3>
      <p>Preview a simulated motor carrier load tender. Review only: nothing is recorded, and no booking, award or staging item is recorded.</p>
      <div className="flex flex-wrap gap-2">
        <Btn kind="line" onClick={() => preview204()}>Preview 204 sample</Btn>
      </div>
      {loadTenderMessage && <p role="status">{loadTenderMessage}</p>}
    </section>
    <section aria-label="Practice despatch advice EDI preview" className="space-y-2">
      <h3 className="font-medium">Practice despatch advice message (EDIFACT DESADV)</h3>
      <p>Preview a simulated despatch advice. Review only: nothing is recorded, and no receipt, stock movement, staging item or booking is recorded.</p>
      <div className="flex flex-wrap gap-2">
        <Btn kind="line" onClick={() => previewDesadv()}>Preview DESADV sample</Btn>
      </div>
      {despatchMessage && <p role="status">{despatchMessage}</p>}
    </section>
    <section aria-label="Practice transport instruction EDI preview" className="space-y-2">
      <h3 className="font-medium">Practice transport instruction message (EDIFACT IFTMIN)</h3>
      <p>Preview a simulated transport instruction. Review only: nothing is recorded, and no booking, award or staging item is recorded.</p>
      <div className="flex flex-wrap gap-2">
        <Btn kind="line" onClick={() => previewIftmin()}>Preview IFTMIN sample</Btn>
      </div>
      {instructionMessage && <p role="status">{instructionMessage}</p>}
    </section>
    <section aria-label="Practice invoice EDI previews" className="space-y-2">
      <h3 className="font-medium">Practice freight invoices (X12 210 and EDIFACT INVOIC)</h3>
      <p>Preview a simulated freight invoice for the practice shipment chosen above. Review only: nothing is recorded, and no invoice is added to Freight audit.</p>
      <div className="flex flex-wrap gap-2">
        <Btn kind="line" disabled={!shipment} onClick={() => previewInvoice('x12-210')}>Preview 210 sample</Btn>
        <Btn kind="line" disabled={!shipment} onClick={() => previewInvoice('invoic')}>Preview INVOIC sample</Btn>
      </div>
      {invoiceMessage && <p role="status">{invoiceMessage}</p>}
    </section>
    <section aria-label="Practice functional acknowledgement EDI preview" className="space-y-2">
      <h3 className="font-medium">Practice functional acknowledgement message (X12 997)</h3>
      <p>Preview a simulated functional acknowledgement. Review only: nothing is recorded, and no acknowledgement is accepted or rejected.</p>
      <div className="flex flex-wrap gap-2">
        <Btn kind="line" onClick={() => preview997()}>Preview 997 sample</Btn>
      </div>
      {ackMessage && <p role="status">{ackMessage}</p>}
    </section>
    <section aria-label="Practice ocean status EDI preview" className="space-y-2">
      <h3 className="font-medium">Practice ocean status message (X12 315)</h3>
      <p>Preview a simulated ocean shipment status. Review only: nothing is recorded, and no milestone or staging item is recorded.</p>
      <div className="flex flex-wrap gap-2">
        <Btn kind="line" onClick={() => preview315()}>Preview 315 sample</Btn>
      </div>
      {oceanMessage && <p role="status">{oceanMessage}</p>}
    </section>
    <section aria-label="Practice application error EDI preview" className="space-y-2">
      <h3 className="font-medium">Practice application error message (EDIFACT APERAK)</h3>
      <p>Preview a simulated application error. Review only: nothing is recorded, and no error or acknowledgement is recorded.</p>
      <div className="flex flex-wrap gap-2">
        <Btn kind="line" onClick={() => previewAperak()}>Preview APERAK sample</Btn>
      </div>
      {aperakMessage && <p role="status">{aperakMessage}</p>}
    </section>
    <section aria-label="Practice consolidation summary EDI preview" className="space-y-2">
      <h3 className="font-medium">Practice consolidation summary message (EDIFACT IFCSUM)</h3>
      <p>Preview a simulated consolidation summary. Review only: nothing is recorded, and no consolidation or staging item is recorded.</p>
      <div className="flex flex-wrap gap-2">
        <Btn kind="line" onClick={() => previewIfcsum()}>Preview IFCSUM sample</Btn>
      </div>
      {ifcsumMessage && <p role="status">{ifcsumMessage}</p>}
    </section>
    <section aria-label="Practice bill of lading EDI preview" className="space-y-2">
      <h3 className="font-medium">Practice bill of lading message (X12 211)</h3>
      <p>Preview a simulated bill of lading. Review only: nothing is recorded, and no bill of lading or booking is recorded.</p>
      <div className="flex flex-wrap gap-2">
        <Btn kind="line" onClick={() => preview211()}>Preview 211 sample</Btn>
      </div>
      {bolMessage && <p role="status">{bolMessage}</p>}
    </section>
    <section aria-label="Practice forwarding schedule EDI preview" className="space-y-2">
      <h3 className="font-medium">Practice forwarding schedule message (EDIFACT IFTSAI)</h3>
      <p>Preview a simulated forwarding schedule. Review only: nothing is recorded, and no schedule or booking is recorded.</p>
      <div className="flex flex-wrap gap-2">
        <Btn kind="line" onClick={() => previewIftsai()}>Preview IFTSAI sample</Btn>
      </div>
      {scheduleMessage && <p role="status">{scheduleMessage}</p>}
    </section>
    <section aria-label="Practice container announcement EDI preview" className="space-y-2">
      <h3 className="font-medium">Practice container announcement message (EDIFACT COPARN)</h3>
      <p>Preview a simulated container announcement (invented sample, not a COPARN specification). Review only: nothing is recorded, and no container release, return or booking is recorded.</p>
      <div className="flex flex-wrap gap-2">
        <Btn kind="line" onClick={() => previewCoparn()}>Preview COPARN sample</Btn>
      </div>
      {announcementMessage && <p role="status">{announcementMessage}</p>}
    </section>
    <section aria-label="Practice ocean booking request EDI preview" className="space-y-2">
      <h3 className="font-medium">Practice ocean booking request message (X12 300)</h3>
      <p>Preview a simulated ocean booking request (invented sample, not an X12 300 specification). Review only: nothing is recorded, and no booking is recorded.</p>
      <div className="flex flex-wrap gap-2">
        <Btn kind="line" onClick={() => preview300()}>Preview 300 sample</Btn>
      </div>
      {bookingMessage && <p role="status">{bookingMessage}</p>}
    </section>
    <h3 className="font-medium">Refused practice messages</h3>
    {rejections.length ? <ul>{rejections.map(e => <li key={e.id}>{e.name}: {e.reason}</li>)}</ul> : <p>No practice messages refused.</p>}
  </section>;
}
