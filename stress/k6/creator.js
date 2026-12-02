// Stress test: event creators using their dashboard (authenticated, heavier queries over
// tickets and bookings). Compare these latencies with browse.js: the difference is mostly indexes.
//   k6 run stress/k6/creator.js
import {
  creators,
  defaultThresholds,
  weightedPick,
  randomItem,
  creatorEvents,
  eventSales,
  eventBookings,
  requireServer,
} from './common.js';

const PEAK = Number(__ENV.PEAK_RATE) || 100;

export const options = {
  scenarios: {
    dashboards: {
      executor: 'ramping-arrival-rate',
      startRate: 2,
      timeUnit: '1s',
      preAllocatedVUs: 50,
      maxVUs: 1000,
      stages: [
        { duration: '1m', target: Math.round(PEAK / 4) },
        { duration: '2m', target: Math.round(PEAK / 2) },
        { duration: '2m', target: PEAK },
        { duration: '1m', target: 0 },
      ],
    },
  },
  thresholds: {
    ...defaultThresholds,
    'http_req_duration{name:creator_events}': ['p(95)<500'],
    'http_req_duration{name:event_sales}': ['p(95)<500'],
    'http_req_duration{name:event_bookings}': ['p(95)<500'],
  },
};

export function setup() {
  requireServer();
}

export default function () {
  const creator = randomItem(creators);
  weightedPick([
    [40, () => creatorEvents(creator)],
    [30, () => eventSales(creator)],
    [30, () => eventBookings(creator)],
  ]);
}
