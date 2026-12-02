/**
 * Bulk seeder for stress testing. Generates a realistic volume of users, events, tickets and bookings,
 * plus a capacity-1 "race" ticket, and writes stress/fixtures.json (pre-signed JWTs and IDs) for the k6 scripts.
 *
 * Usage:
 *   npm run stress:seed                      # drop + reseed the stress DB
 *   npm run stress:reset-race                # only reset the race ticket (after booking-race.js)
 *
 * Configuration (environment variables):
 *   STRESS_DATABASE   default mongodb://127.0.0.1:27017/hebtus_stress (the DB name must contain "stress")
 *   STRESS_USERS      default 500     (the first 10% are event creators)
 *   STRESS_EVENTS     default 5000
 *   STRESS_BOOKINGS   default 100000  (approximate)
 *   JWT_SECRET        must match the server's (read from config.env if present)
 *
 * Documents are inserted with the raw driver (`Model.collection.insertMany`) for speed, so Mongoose
 * validation and hooks are skipped; the generator produces data that is consistent by construction
 * (ticket reservations and event ticketsSold match the bookings).
 */
const fs = require('fs');
const path = require('path');
const dotenv = require('dotenv');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/userModel');
const Event = require('../models/eventModel');
const Ticket = require('../models/ticketModel');
const Booking = require('../models/bookingModel');
const PromoCode = require('../models/promoCodeModel');
const Notification = require('../models/notificationModel');

dotenv.config({ path: 'config.env' });

const DB =
  process.env.STRESS_DATABASE || 'mongodb://127.0.0.1:27017/hebtus_stress';
const USERS = Number(process.env.STRESS_USERS) || 500;
const EVENTS = Number(process.env.STRESS_EVENTS) || 5000;
const BOOKINGS = Number(process.env.STRESS_BOOKINGS) || 100000;
const PASSWORD = 'password123';
const FIXTURES_PATH = path.join(__dirname, 'fixtures.json');
const BATCH_SIZE = 10000;

const DAY_MS = 24 * 60 * 60 * 1000;
const CAIRO = [31.2107164, 30.0246686]; // [longitude, latitude], the API's default search point
const CATEGORIES = ['Music', 'Food & Drink', 'Charity & Causes'];
const { ObjectId } = mongoose.Types;

// ------------------------------ random helpers ------------------------------
const randInt = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;
const pick = (array) => array[randInt(0, array.length - 1)];
const chance = (probability) => Math.random() < probability;
const daysFromNow = (days) => new Date(Date.now() + days * DAY_MS);

/** 85% of events within ~20 km of Cairo (inside the API's 50 km search radius), the rest far away. */
const randomCoordinates = () =>
  chance(0.85)
    ? [
        CAIRO[0] + (Math.random() - 0.5) * 0.4,
        CAIRO[1] + (Math.random() - 0.5) * 0.4,
      ]
    : [randInt(-170, 170) + Math.random(), randInt(-60, 60) + Math.random()];

/** 40% ongoing, 30% upcoming, 30% finished. */
const randomEventDates = () => {
  const roll = Math.random();
  if (roll < 0.4)
    return {
      startDate: daysFromNow(-randInt(0, 60)),
      endDate: daysFromNow(randInt(1, 90)),
    };
  if (roll < 0.7) {
    const startDate = daysFromNow(randInt(1, 180));
    return {
      startDate,
      endDate: new Date(startDate.getTime() + randInt(1, 7) * DAY_MS),
    };
  }
  const endDate = daysFromNow(-randInt(1, 365));
  return {
    startDate: new Date(endDate.getTime() - randInt(1, 7) * DAY_MS),
    endDate,
  };
};

const insertInBatches = async (Model, docs) => {
  for (let i = 0; i < docs.length; i += BATCH_SIZE) {
    // eslint-disable-next-line no-await-in-loop
    await Model.collection.insertMany(docs.slice(i, i + BATCH_SIZE), {
      ordered: false,
    });
  }
};

const signToken = (id) =>
  jwt.sign({ id }, process.env.JWT_SECRET, { expiresIn: '7d' });

// ------------------------------ generators ------------------------------
const makeUsers = (passwordHash) =>
  Array.from({ length: USERS }, (_, i) => ({
    _id: new ObjectId(),
    name: { firstName: 'Stress', lastName: 'Tester' },
    email: `stress${i}@stress.test`,
    password: passwordHash,
    accountConfirmation: true,
    // Before the tokens' iat, so `protect` accepts them
    passwordChangedAt: daysFromNow(-1),
    location: { type: 'Point', coordinates: CAIRO },
    locationName: 'Faculty of Engineering, Cairo University',
  }));

const makeEvents = (creators) =>
  Array.from({ length: EVENTS }, (_, i) => {
    const isPrivate = chance(0.05);
    return {
      _id: new ObjectId(),
      name: `Stress Event ${i}`,
      ...randomEventDates(),
      img_url: '',
      location: { type: 'Point', coordinates: randomCoordinates() },
      locationName: `Venue ${i}`,
      category: pick(CATEGORIES),
      description: `Generated event number ${i} for load testing.`,
      tags: ['stress', pick(['music', 'food', 'charity', 'tech', 'party'])],
      online: chance(0.1),
      draft: chance(0.05),
      privacy: isPrivate,
      password: isPrivate ? Event.hashPassword(PASSWORD) : null,
      goPublicDate:
        isPrivate && chance(0.5) ? daysFromNow(randInt(1, 30)) : undefined,
      ticketsSold: 0,
      creatorID: creators[i % creators.length]._id,
    };
  });

const makeTickets = (events) =>
  events.flatMap((event) => {
    const types = [
      { name: 'Regular', type: 'Regular', price: randInt(100, 500) },
      { name: 'VIP', type: 'VIP', price: randInt(500, 2000) },
    ];
    if (chance(0.2))
      types.push({ name: 'Free Entry', type: 'Regular', price: 0 });
    return types.map((ticket) => ({
      _id: new ObjectId(),
      ...ticket,
      capacity: randInt(50, 500),
      currentReservations: 0,
      sellingStartTime: new Date(event.startDate.getTime() - 30 * DAY_MS),
      sellingEndTime: event.endDate,
      eventID: event._id,
    }));
  });

/** Spreads ~BOOKINGS bookings over the tickets, never exceeding a ticket's capacity. */
const makeBookings = (tickets, eventsById, users) => {
  const eligible = tickets.filter(
    (ticket) => !eventsById.get(String(ticket.eventID)).draft
  );
  const averagePerTicket = BOOKINGS / Math.max(eligible.length, 1);
  const bookings = [];

  eligible.forEach((ticket) => {
    const event = eventsById.get(String(ticket.eventID));
    const count = randInt(0, Math.round(averagePerTicket * 2));
    for (let i = 0; i < count; i += 1) {
      const quantity = randInt(1, 3);
      if (ticket.currentReservations + quantity > ticket.capacity) break;
      ticket.currentReservations += quantity;
      event.ticketsSold += quantity;
      const user = pick(users);
      bookings.push({
        name: user.name,
        gender: pick(['Male', 'Female']),
        phoneNumber: `010${randInt(10000000, 99999999)}`,
        guestEmail: user.email,
        price: ticket.price,
        purchasedOn: new Date(
          Math.min(
            Date.now(),
            ticket.sellingStartTime.getTime() + randInt(0, 30) * DAY_MS
          )
        ),
        quantity,
        userID: user._id,
        ticketID: ticket._id,
        eventID: event._id,
      });
    }
  });
  return bookings;
};

// ------------------------------ race fixture ------------------------------
const RACE_EVENT_NAME = 'Stress Race Event';

const createRaceFixture = async (creator) => {
  const event = {
    _id: new ObjectId(),
    name: RACE_EVENT_NAME,
    startDate: daysFromNow(-1),
    endDate: daysFromNow(30),
    img_url: '',
    location: { type: 'Point', coordinates: CAIRO },
    locationName: 'Race Venue',
    category: 'Music',
    tags: [],
    draft: false,
    privacy: false,
    password: null,
    ticketsSold: 0,
    creatorID: creator._id,
  };
  const ticket = {
    _id: new ObjectId(),
    name: 'Last Seat',
    type: 'Regular',
    price: 100,
    capacity: 1,
    currentReservations: 0,
    sellingStartTime: daysFromNow(-1),
    sellingEndTime: daysFromNow(30),
    eventID: event._id,
  };
  await Event.collection.insertOne(event);
  await Ticket.collection.insertOne(ticket);
  return {
    eventID: String(event._id),
    ticketID: String(ticket._id),
    capacity: ticket.capacity,
  };
};

const resetRace = async () => {
  const event = await Event.findOne({ name: RACE_EVENT_NAME });
  if (!event)
    throw new Error('No race event found: run `npm run stress:seed` first.');
  const { deletedCount } = await Booking.deleteMany({ eventID: event._id });
  await Ticket.updateMany({ eventID: event._id }, { currentReservations: 0 });
  await Event.updateOne({ _id: event._id }, { ticketsSold: 0 });
  console.log(`Race ticket reset (removed ${deletedCount} bookings).`);
};

// ------------------------------ main ------------------------------
const seed = async () => {
  const started = Date.now();
  await mongoose.connection.db.dropDatabase();
  await Promise.all(
    [User, Event, Ticket, Booking, PromoCode, Notification].map((Model) =>
      Model.init()
    )
  );

  console.log(
    `Generating ${USERS} users, ${EVENTS} events, ~${BOOKINGS} bookings...`
  );
  // Hashing once and reusing the hash keeps seeding fast (bcrypt is deliberately slow)
  const users = makeUsers(await bcrypt.hash(PASSWORD, 12));
  const creators = users.slice(0, Math.max(1, Math.floor(USERS / 10)));
  const events = makeEvents(creators);
  const eventsById = new Map(events.map((event) => [String(event._id), event]));
  const tickets = makeTickets(events);
  const bookings = makeBookings(tickets, eventsById, users);

  await insertInBatches(User, users);
  await insertInBatches(Event, events);
  await insertInBatches(Ticket, tickets);
  await insertInBatches(Booking, bookings);
  const race = await createRaceFixture(creators[0]);

  const publicEventIDs = events
    .filter((event) => !event.draft && !event.privacy)
    .map((event) => String(event._id));
  const eventsByCreator = new Map();
  events
    .filter((event) => !event.draft)
    .forEach((event) => {
      const key = String(event.creatorID);
      if (!eventsByCreator.has(key)) eventsByCreator.set(key, []);
      eventsByCreator.get(key).push(String(event._id));
    });

  const fixtures = {
    generatedAt: new Date().toISOString(),
    password: PASSWORD,
    users: users.map((user) => ({
      email: user.email,
      token: signToken(user._id),
    })),
    creators: creators.map((creator) => ({
      email: creator.email,
      token: signToken(creator._id),
      eventIDs: (eventsByCreator.get(String(creator._id)) || []).slice(0, 20),
    })),
    eventIDs: publicEventIDs.slice(0, 1000),
    race: { ...race, creatorToken: signToken(creators[0]._id) },
  };
  fs.writeFileSync(FIXTURES_PATH, JSON.stringify(fixtures, null, 2));

  console.log(
    `Inserted ${users.length} users, ${events.length} events, ${tickets.length} tickets, ` +
      `${bookings.length} bookings in ${((Date.now() - started) / 1000).toFixed(
        1
      )}s.`
  );
  console.log(
    `Fixtures written to ${path.relative(process.cwd(), FIXTURES_PATH)}`
  );
};

if (require.main === module) {
  const dbName = new URL(DB).pathname.slice(1);
  if (!/stress/i.test(dbName)) {
    console.error(
      `Refusing to run: the database name "${dbName}" must contain "stress" (it gets dropped).`
    );
    process.exit(1);
  }
  const resetOnly = process.argv.includes('--reset-race');
  // Only seeding signs tokens
  if (!resetOnly && !process.env.JWT_SECRET) {
    console.error(
      'JWT_SECRET is not set: it must match the one the server uses.'
    );
    process.exit(1);
  }

  mongoose
    .connect(DB)
    .then(() => (resetOnly ? resetRace() : seed()))
    .catch((err) => {
      console.error(err);
      process.exitCode = 1;
    })
    .finally(() => mongoose.disconnect());
}
