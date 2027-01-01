// The market rate sources (#398, #406), read together and kept apart by name: today the event log
// (typed in, from a sheet) and answers to rate requests. A licensed feed (#400), the team's own
// prices (#405) and others are added here. This list lives apart from kernel/sources.ts (#2123):
// only the screens that show the market beside contracted rates read it, so registering it in
// sources pulled market.ts, raterequest.ts and spend.ts into the /?try first download.
import { logMarket, type MarketProvider } from './market';
import { rateRequestMarket } from './raterequest';

export const marketProviders: MarketProvider[] = [logMarket, rateRequestMarket];
