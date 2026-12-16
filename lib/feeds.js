// The school's private iCal feed links. The z= token in each link grants read access to
// the feed, so the links live in Vercel environment variables, not in this public repo.
//
//   FEED_URL_SCHOOL_EVENTS     school events
//   FEED_URL_SCHOOL_EVENTS_2   school events 2
//   FEED_URL_ROTATING_SCHEDULE rotating Day 1-7 schedule
//
// The order matters: callers read the two event feeds first and the schedule last.

export const FEEDS = [
  { name: 'Feed 1 (School Events)', url: process.env.FEED_URL_SCHOOL_EVENTS || '' },
  { name: 'Feed 2 (School Events 2)', url: process.env.FEED_URL_SCHOOL_EVENTS_2 || '' },
  { name: 'Feed 3 (Rotating Schedule)', url: process.env.FEED_URL_ROTATING_SCHEDULE || '' }
];
