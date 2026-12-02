// Shared configuration, fixtures and request helpers for the k6 scenarios.
import http from 'k6/http';
import { check } from 'k6';
import { SharedArray } from 'k6/data';

export const BASE_URL = __ENV.BASE_URL || 'http://localhost:3000';
const API = `${BASE_URL}/api/v1`;
const DAY_MS = 24 * 60 * 60 * 1000;

// Written by `npm run stress:seed`. SharedArray keeps one copy in memory for all virtual users.
const loadFixtures = () =>
  JSON.parse(open(__ENV.FIXTURES || '../fixtures.json'));
export const users = new SharedArray('users', () => loadFixtures().users);
export const creators = new SharedArray('creators', () =>
  loadFixtures().creators.filter((creator) => creator.eventIDs.length > 0)
);
export const eventIDs = new SharedArray(
  'eventIDs',
  () => loadFixtures().eventIDs
);
const meta = new SharedArray('meta', () => {
  const { password, race } = loadFixtures();
  return [{ password, race }];
})[0];
// (k6 can't `export` a destructuring pattern, so these are separate declarations)
export const PASSWORD = meta.password;
export const RACE = meta.race;

/** Pass/fail criteria shared by every load scenario. */
export const defaultThresholds = {
  http_req_failed: ['rate<0.01'], // less than 1% errors
  http_req_duration: ['p(95)<500'], // 95% of requests under 500 ms
};

/**
 * Call from each scenario's `setup()`: stops the run with a clear message if the API isn't up,
 * or is up but connected to a different database than the one `npm run stress:seed` filled,
 * instead of producing a summary full of failed requests (or a misleading "passed" threshold).
 */
export const requireServer = () => {
  // A public endpoint for an event that only exists in the seeded stress database
  const res = http.get(`${API}/events/${RACE.eventID}`, {
    tags: { name: 'setup' },
    responseCallback: http.expectedStatuses(200, 404),
  });
  if (res.status === 404) {
    throw new Error(
      `The API at ${BASE_URL} is running but doesn't have the seeded data. It's probably connected to ` +
        `another database: start it with NODE_ENV=stress and DATABASE_DEPLOY pointing at the stress DB ` +
        `(its first log line should say "Connecting to the deployed DB"), or re-run npm run stress:seed.`
    );
  }
  if (res.status !== 200) {
    throw new Error(
      `The API isn't reachable at ${BASE_URL} (status ${res.status}${
        res.error ? `: ${res.error}` : ''
      }). Start it first (see stress/README.md), or pass -e BASE_URL=http://host:port`
    );
  }
};

export const randomInt = (min, max) =>
  Math.floor(Math.random() * (max - min + 1)) + min;
export const randomItem = (array) => array[randomInt(0, array.length - 1)];

/** Picks one of `[weight, fn]` pairs with probability proportional to its weight, and calls it. */
export const weightedPick = (choices) => {
  const total = choices.reduce((sum, [weight]) => sum + weight, 0);
  let roll = Math.random() * total;
  const choice = choices.find(([weight]) => {
    roll -= weight;
    return roll <= 0;
  });
  return choice[1]();
};

export const authParams = (token, extra = {}) => ({
  ...extra,
  headers: {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  },
});

/**
 * GET helper: tags the request with a readable name (so results are grouped per endpoint
 * instead of per unique URL) and checks the status.
 */
const get = (name, url, params = {}, okStatuses = [200]) => {
  const res = http.get(url, { ...params, tags: { name } });
  check(res, { [`${name} status ok`]: (r) => okStatuses.includes(r.status) });
  return res;
};

// ------------------------------ public endpoints ------------------------------
export const listEvents = () =>
  get('events_list', `${API}/events?page=${randomInt(1, 10)}`);

export const eventsByCategory = () =>
  get(
    'events_category',
    `${API}/events?category=${encodeURIComponent(
      randomItem(['Music', 'Food & Drink', 'Charity & Causes'])
    )}&page=${randomInt(1, 5)}`
  );

export const eventsByDateRange = () => {
  const start = Date.now() + randomInt(-180, 180) * DAY_MS;
  const startDate = new Date(start).toISOString();
  const endDate = new Date(start + 14 * DAY_MS).toISOString();
  return get(
    'events_date_range',
    `${API}/events?startDate=${startDate}&endDate=${endDate}`
  );
};

export const freeEvents = () => get('events_free', `${API}/events?free=true`);

export const onlineEvents = () =>
  get('events_online', `${API}/events?online=true`);

export const eventDetails = () =>
  get('event_details', `${API}/events/${randomItem(eventIDs)}`, {}, [200, 401]);

// ------------------------------ authenticated endpoints ------------------------------
export const creatorEvents = (creator) =>
  get(
    'creator_events',
    `${API}/creators/events?page=1`,
    authParams(creator.token)
  );

export const eventSales = (creator) =>
  get(
    'event_sales',
    `${API}/events/${randomItem(creator.eventIDs)}/sales?netsales=true`,
    authParams(creator.token),
    [200, 404] // 404: the event has no tickets
  );

export const eventBookings = (creator) =>
  get(
    'event_bookings',
    `${API}/events/${randomItem(creator.eventIDs)}/bookings`,
    authParams(creator.token)
  );

export const notifications = (user) =>
  get(
    'notifications',
    `${API}/notifications`,
    {
      ...authParams(user.token),
      // 404 means "no notifications" here, so don't count it as a failed request
      responseCallback: http.expectedStatuses(200, 404),
    },
    [200, 404]
  );

export const login = (user) => {
  const res = http.post(
    `${API}/login`,
    JSON.stringify({ email: user.email, password: PASSWORD }),
    { headers: { 'Content-Type': 'application/json' }, tags: { name: 'login' } }
  );
  check(res, { 'login status 200': (r) => r.status === 200 });
  return res;
};
