// Stress test: logins. Each login hashes a password with bcrypt (cost 12) on the server's single
// Node process, so expect a low ceiling. Run browse.js at the same time to see logins slow down
// every other request too.
//   k6 run stress/k6/auth.js
import { login, randomItem, users, requireServer } from './common.js';

const PEAK = Number(__ENV.PEAK_RATE) || 40;

export const options = {
  scenarios: {
    logins: {
      executor: 'ramping-arrival-rate',
      startRate: 1,
      timeUnit: '1s',
      preAllocatedVUs: 20,
      maxVUs: 500,
      stages: [
        { duration: '1m', target: Math.round(PEAK / 8) },
        { duration: '1m', target: Math.round(PEAK / 4) },
        { duration: '1m', target: Math.round(PEAK / 2) },
        { duration: '1m', target: PEAK },
        { duration: '30s', target: 0 },
      ],
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    // Logins are expected to be slower than reads, but should stay under a second
    'http_req_duration{name:login}': ['p(95)<1000'],
  },
};

export function setup() {
  requireServer();
}

export default function () {
  login(randomItem(users));
}
