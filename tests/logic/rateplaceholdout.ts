// Existing synthetic PDF answer keys, written before this change. Repeated place mentions are counted separately.
import { readFileSync } from 'node:fs';
const truth = JSON.parse(readFileSync('tests/fixtures/rates/truth.json', 'utf8')) as Record<string, { rows: { lane: string }[] }>;
const known: Record<string, string> = { BOM: 'BOM', DEL: 'DEL', DXB: 'DXB', FRA: 'FRA', JFK: 'JFK', MAA: 'MAA', 'Bengaluru DC': 'BLR', Bengaluru: 'BLR', Bhiwandi: 'BHW', 'Chennai port': 'INMAA', Delhi: 'DEL', Dubai: 'DXB', Frankfurt: 'FRA', Gurugram: 'GGN', Hamburg: 'DEHAM', 'Jebel Ali': 'AEJEA', 'Mumbai airport': 'BOM', Mundra: 'INMUN', 'New York JFK': 'JFK', 'Nhava Sheva': 'INNSA', Pune: 'PNQ', Rotterdam: 'NLRTM', Singapore: 'SGSIN', 'Sriperumbudur plant': 'CHN' };
export const ratePlaces = Object.values(truth).flatMap(x => x.rows.flatMap(r => r.lane === '*' ? [] : r.lane.split('>').map(raw => ({ raw, expected: known[raw] }))));
