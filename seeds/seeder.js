/* eslint-disable no-restricted-syntax, no-await-in-loop */
/**
 * Seeds the database with fake users, events, tickets, bookings and promo codes, or deletes them.
 *
 * Usage:
 *   npm run seed          # node seeds/seeder.js --import
 *   npm run seed:delete   # node seeds/seeder.js --delete
 *
 * Uses the same database as the server (DATABASE_LOCAL in development, DATABASE_DEPLOY otherwise).
 */
const mongoose = require('mongoose');
const dotenv = require('dotenv');
const userSeeds = require('./data/userSeeds');
const eventSeeds = require('./data/eventSeeds');
const ticketSeeds = require('./data/ticketSeeds');
const bookingSeeds = require('./data/bookingSeeds');
const promoCodeSeeds = require('./data/promoCodeSeeds');
const User = require('../models/userModel');
const Event = require('../models/eventModel');
const Ticket = require('../models/ticketModel');
const PromoCode = require('../models/promoCodeModel');
const Booking = require('../models/bookingModel');

const NO_VALIDATION = { validateBeforeSave: false };

const createTicketsFor = async (events) => {
  const tickets = [];
  for (const event of events) {
    tickets.push(
      ...(await Ticket.create(ticketSeeds.seedTickets(event), NO_VALIDATION))
    );
  }
  return tickets;
};

const createBookingsFor = async (tickets, users) => {
  for (const ticket of tickets) {
    for (const userNum of [0, 1]) {
      await Booking.create(
        bookingSeeds.seedBookings(users, ticket, userNum),
        NO_VALIDATION
      );
    }
  }
};

/**
 * Creates the seed data that doesn't exist yet. Expects an open mongoose connection.
 */
exports.seed = async () => {
  //************ Users **********************//
  let users = await User.find({ email: { $regex: 'fake' } });
  if (users.length === 0) {
    users = await User.create(userSeeds(), NO_VALIDATION);
  }
  const userIDs = users.map((user) => user._id);

  //************ Events **********************//
  let mainEvents = await Event.find({ name: { $regex: 'RealEvent' } });
  let pastEvents = await Event.find({ name: { $regex: 'PastEvent' } });
  let futureEvents = await Event.find({ name: { $regex: 'FutureEvent' } });
  let awayEvents = await Event.find({ name: { $regex: 'AwayEvent' } });
  if (mainEvents.length === 0) {
    console.log('seeding events');
    mainEvents = await Event.create(
      eventSeeds.seedEvents(userIDs),
      NO_VALIDATION
    );
    pastEvents = await Event.create(
      eventSeeds.seedPastEvents(userIDs),
      NO_VALIDATION
    );
    futureEvents = await Event.create(
      eventSeeds.seedFutureEvents(userIDs),
      NO_VALIDATION
    );
    awayEvents = await Event.create(
      eventSeeds.seedAwayEvents(userIDs),
      NO_VALIDATION
    );
  }

  //************ Tickets **********************//
  let mainEventsTickets = await Ticket.find({ name: { $regex: 'RealEvent' } });
  let pastEventsTickets = await Ticket.find({ name: { $regex: 'PastEvent' } });
  if (mainEventsTickets.length === 0) {
    console.log('seeding tickets');
    mainEventsTickets = await createTicketsFor(mainEvents);
    pastEventsTickets = await createTicketsFor(pastEvents);
    await createTicketsFor(futureEvents);
    await createTicketsFor(awayEvents);
  }

  //************ Bookings **********************//
  const existingBookings = await Booking.find({
    'name.firstName': { $regex: 'user' },
  });
  if (existingBookings.length === 0) {
    console.log('seeding bookings');
    await createBookingsFor(mainEventsTickets, users);
    await createBookingsFor(pastEventsTickets, users);
  }

  //************ Promo Codes **********************//
  const existingPromoCodes = await PromoCode.find({
    codeName: { $regex: 'RealEvent' },
  });
  if (existingPromoCodes.length === 0) {
    console.log('seeding promo codes');
    for (const event of mainEvents) {
      await PromoCode.create(
        promoCodeSeeds.seedPromocodes(event),
        NO_VALIDATION
      );
    }
  }

  console.log('Seeds executed successfully');
};

/**
 * Deletes all the seed data. Expects an open mongoose connection.
 */
exports.deleteSeeds = async () => {
  const seededNames = { $regex: 'RealEvent|PastEvent|FutureEvent|AwayEvent' };
  await User.deleteMany({ email: { $regex: 'fake' } });
  await Booking.deleteMany({ guestEmail: { $regex: 'fake' } });
  await Event.deleteMany({ name: seededNames });
  await Ticket.deleteMany({ name: seededNames });
  await PromoCode.deleteMany({ codeName: { $regex: 'RealEvent' } });
  console.log('Seeds deleted successfully');
};

if (require.main === module) {
  dotenv.config({ path: 'config.env' });
  const DBstring =
    process.env.NODE_ENV === 'development'
      ? process.env.DATABASE_LOCAL
      : process.env.DATABASE_DEPLOY;

  const action = process.argv.includes('--delete')
    ? exports.deleteSeeds
    : exports.seed;

  mongoose
    .connect(DBstring)
    .then(action)
    .catch((err) => {
      console.error(err);
      process.exitCode = 1;
    })
    .finally(() => mongoose.disconnect());
}
