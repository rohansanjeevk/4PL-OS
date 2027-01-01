// What only a server can do for a feed (#1206), in its own file (#2123): sources.ts registers the off
// seam below, and importing it from kernel/datafeeds.ts pulled the whole feed list into the first screen
// although only the Connect screens show it.
/** What only a server can do for a feed (#1206): hold a key, own a mail address, fetch a file on a schedule. The page
 *  asks through this seam and never sees a key. Off everywhere until that lands. */
export interface FeedServer {
  enabled: boolean;
  /** what it waits for, in words, while it is off */
  waits: string;
}
export const noFeedServer: FeedServer = { enabled: false, waits: 'It needs the standalone site’s server, which is being built.' };
