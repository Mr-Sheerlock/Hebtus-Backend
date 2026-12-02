// Correctness test under concurrency: 50 users try to buy the same last seat (capacity 1)
// at the same moment. Exactly one should succeed. Reset before each run:
//   npm run stress:reset-race && k6 run stress/k6/booking-race.js
import http from 'k6/http';
import { check } from 'k6';
import { Counter, Rate } from 'k6/metrics';
import { BASE_URL, RACE, authParams, requireServer, users } from './common.js';

const successfulBookings = new Counter('successful_bookings');
// Every purchase must end as "booked" (200) or "sold out" (400). Anything else (e.g. no server,
// 500s) means the test didn't really run, so it must not count as a pass.
const answeredPurchases = new Rate('answered_purchases');
const BUYERS = Number(__ENV.BUYERS) || 50;

export const options = {
  scenarios: {
    race: {
      // Every virtual user starts at once and makes exactly one purchase
      executor: 'per-vu-iterations',
      vus: BUYERS,
      iterations: 1,
      maxDuration: '1m',
    },
  },
  thresholds: {
    // The point of the test: no more seats sold than exist
    successful_bookings: [`count<=${RACE.capacity}`],
    answered_purchases: ['rate==1'],
  },
};

export function setup() {
  requireServer();
}

export default function () {
  const user = users[(__VU - 1) % users.length];
  const res = http.post(
    `${BASE_URL}/api/v1/bookings`,
    JSON.stringify({
      eventID: RACE.eventID,
      name: { firstName: 'Race', lastName: 'Buyer' },
      guestEmail: user.email,
      phoneNumber: '01012345678',
      gender: 'Male',
      bookings: [{ ticketID: RACE.ticketID, quantity: 1 }],
    }),
    authParams(user.token, { tags: { name: 'booking' } })
  );

  if (res.status === 200) successfulBookings.add(1);
  // 400 = sold out (rejected by the capacity check), which is the expected outcome for all but one buyer
  const answered = res.status === 200 || res.status === 400;
  answeredPurchases.add(answered);
  check(res, { 'booked or sold out': () => answered });
}

// Runs once after all purchases: compare what was actually sold with the ticket's counter.
// Count the bookings themselves: under a race, the counter can be wrong too (lost updates),
// so `currentReservations <= capacity` alone can pass while seats are oversold.
export function teardown() {
  const creator = authParams(RACE.creatorToken);
  const ticketRes = http.get(
    `${BASE_URL}/api/v1/creators/events/${RACE.eventID}/tickets`,
    creator
  );
  const bookingsRes = http.get(
    `${BASE_URL}/api/v1/events/${RACE.eventID}/bookings?limit=1000`,
    creator
  );
  if (ticketRes.status !== 200 || bookingsRes.status !== 200) {
    console.error(
      `Couldn't read the race results (status ${ticketRes.status} / ${bookingsRes.status}).`
    );
    return;
  }
  const ticket = ticketRes.json('data.tickets.0');
  const bookings = bookingsRes.json('data.bookings');
  const seatsSold = bookings.reduce(
    (sum, booking) => sum + booking.quantity,
    0
  );

  console.log(
    `capacity=${ticket.capacity}, seats actually booked=${seatsSold}, ` +
      `ticket.currentReservations=${ticket.currentReservations}`
  );
  check(null, {
    'not oversold (bookings <= capacity)': () => seatsSold <= ticket.capacity,
    'counter matches bookings (no lost updates)': () =>
      ticket.currentReservations === seatsSold,
  });
}
