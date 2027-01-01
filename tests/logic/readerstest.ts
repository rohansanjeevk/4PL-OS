// Document readers (#1368): Private is the default and fallback; With Claude only after consent, through a
// stand-in reply here (no live call); amounts not on the page are refused; each row says its reader.
import { ok, done } from './_ok';
import { amountOnPage, privateRead, projectReaderChoice, readWithReader } from '../../src/kernel/readers';
import type { KernelEvent } from '../../src/kernel/types';

const text = ['FREIGHT INVOICE', 'Invoice No: INV-9', 'Invoice date: 01-12-2026', 'Currency: USD', 'Ocean freight  1850.00', 'Documentation fee  45.00', 'Total amount: 1895.00'].join('\n');
const ev = (reader: string, at: number) => ({ id: `e${at}`, type: 'DOC_READER_SET', reader, actor: 'a', recordedAt: at }) as unknown as KernelEvent;
ok('Private is the default', projectReaderChoice([]) === 'private');
ok('the latest valid choice wins', projectReaderChoice([ev('claude', 1), ev('bogus', 2)]) === 'claude' && projectReaderChoice([ev('claude', 1), ev('private', 2)]) === 'private');

const priv = privateRead({ text, via: 'pdf-text' });
ok('Private rows are labelled', priv.fields.every((f) => f.reader === 'private') && priv.lines.every((l) => l.reader === 'private'));
ok('amounts on the page are recognised in written forms', amountOnPage(1850, text) && amountOnPage(1895.0, text) && !amountOnPage(9999, text));

let calls = 0;
const standIn = async () => {
  calls++;
  return {
    fields: [
      { key: 'total', value: '1895.00', quote: 'Total amount: 1895.00', confidence: 0.95 },
      { key: 'total', value: '9999.00', quote: 'Total amount: 9999.00', confidence: 0.99 },
    ],
    lines: [
      { description: 'Documentation fee', amount: 45, quote: 'Documentation fee  45.00', confidence: 0.9 },
      { description: 'Invented charge', amount: 777, quote: 'Invented charge  777.00', confidence: 0.9 },
    ],
  };
};
const noConsent = await readWithReader('claude', { text }, { askHaiku: standIn });
ok('without consent nothing is sent and Private stands', calls === 0 && noConsent.reader === 'private' && !!noConsent.fellBack);
const withClaude = await readWithReader('claude', { text }, { consent: true, askHaiku: standIn });
ok('With Claude labels its rows', withClaude.reader === 'claude' && withClaude.reading.fields.find((f) => f.key === 'total')?.reader === 'claude');
ok('an amount not on the page is refused, field and line', withClaude.refused.length === 2 && withClaude.reading.fields.find((f) => f.key === 'total')?.value === '1895.00' && !withClaude.reading.lines.some((l) => l.description === 'Invented charge'));
const down = await readWithReader('claude', { text }, { consent: true, askHaiku: async () => { throw new Error('budget'); } });
ok('Claude unavailable or budget spent falls back to Private', down.reader === 'private' && !!down.fellBack && down.reading.fields.length === priv.fields.length);
const privChoice = await readWithReader('private', { text }, { consent: true, askHaiku: standIn });
ok('Private choice never calls Claude', privChoice.reader === 'private' && calls === 1);
done();
