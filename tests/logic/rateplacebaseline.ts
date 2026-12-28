import { resolveLocation } from '../../src/kernel/intake';
import { ratePlaces } from './rateplaceholdout';
console.log(JSON.stringify(ratePlaces.map(x => resolveLocation(x.raw) ?? null)));
