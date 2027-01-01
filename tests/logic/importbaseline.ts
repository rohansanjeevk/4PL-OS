import { resolveLocation } from '../../src/kernel/intake';
import { sheetDate } from '../../src/kernel/sheets';
import { places, dates } from './importholdout';
console.log(JSON.stringify({ places: places.map(x => resolveLocation(x.raw) ?? null), dates: dates.map(x => sheetDate(x, 'Asia/Kolkata') ?? null) }));
