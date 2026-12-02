// Regression tests for bugs fixed during the code-quality cleanup.
const request = require('supertest');
const dotenv = require('dotenv');
const mongoose = require('mongoose');
const app = require('../../app');
const Event = require('../../models/eventModel');
const Ticket = require('../../models/ticketModel');
const PromoCode = require('../../models/promoCodeModel');
const createConfirmedUser = require('../testutils/createConfirmedUser');
const loginConfirmedUser = require('../testutils/loginConfirmedUser');

dotenv.config({ path: './config.env' });

const DAY_MS = 1000 * 60 * 60 * 24;

let creatorToken;
let otherUserToken;
let event;
let otherEvent;
let ticket;

const createEvent = (creatorID, extra = {}) =>
  Event.create({
    name: 'regression event',
    startDate: Date.now() - DAY_MS,
    endDate: Date.now() + DAY_MS * 10,
    category: 'Music',
    draft: false,
    creatorID,
    ...extra,
  });

beforeAll(async () => {
  await mongoose.connect(process.env.TEST_DATABASE);
  await mongoose.connection.db.dropDatabase();

  const creator = await createConfirmedUser.createTestUser();
  const otherUser = await createConfirmedUser.createTestUser2();
  creatorToken = await loginConfirmedUser.loginUser();
  otherUserToken = await loginConfirmedUser.loginUser2();

  event = await createEvent(creator._id);
  otherEvent = await createEvent(otherUser._id);
  ticket = await Ticket.create({
    name: 'regular',
    type: 'Regular',
    price: 100,
    capacity: 10,
    sellingStartTime: new Date(Date.now() + DAY_MS),
    sellingEndTime: new Date(Date.now() + DAY_MS * 5),
    eventID: event._id,
  });
});

test('Unknown /api/v1 routes return 404 instead of requiring a login', async () => {
  await request(app).get('/api/v1/does-not-exist').expect(404);
});

test('Only the creator can export an event bookings CSV', async () => {
  await request(app)
    .get(`/api/v1/events/${event._id}/bookings/csv`)
    .set('authorization', `Bearer ${otherUserToken}`)
    .expect(401);

  const res = await request(app)
    .get(`/api/v1/events/${event._id}/bookings/csv`)
    .set('authorization', `Bearer ${creatorToken}`)
    .expect(200);
  expect(res.headers['content-type']).toMatch('text/csv');
});

test('Editing an event keeps its password usable', async () => {
  const privateEvent = await createEvent(event.creatorID, {
    privacy: true,
    password: 'secretpass',
  });

  await request(app)
    .patch(`/api/v1/events/${privateEvent._id}`)
    .set('authorization', `Bearer ${creatorToken}`)
    .send({ description: 'updated description' })
    .expect(200);

  await request(app)
    .post(`/api/v1/events/${privateEvent._id}`)
    .send({ password: 'secretpass' })
    .expect(200);
});

describe('Bookings', () => {
  const bookingBody = (extra = {}) => ({
    eventID: event._id,
    name: { firstName: 'John', lastName: 'Smith' },
    guestEmail: 'guest@example.com',
    phoneNumber: '01030486357',
    gender: 'Male',
    bookings: [{ ticketID: ticket._id, quantity: 2, price: 0 }],
    ...extra,
  });

  test('use the ticket price from the database, not the request', async () => {
    const res = await request(app)
      .post('/api/v1/bookings/')
      .set('authorization', `Bearer ${creatorToken}`)
      .send(bookingBody())
      .expect(200);
    expect(res.body.totalPrice).toBe(200);
  });

  test('reject promo codes that belong to another event', async () => {
    await PromoCode.create({
      codeName: 'OTHER10',
      discountOrPercentage: false,
      percentage: 10,
      limits: 10,
      eventID: otherEvent._id,
    });

    await request(app)
      .post('/api/v1/bookings/')
      .set('authorization', `Bearer ${creatorToken}`)
      .send(bookingBody({ promoCode: 'OTHER10' }))
      .expect(404);
  });

  test('apply a promo code of the same event', async () => {
    await PromoCode.create({
      codeName: 'OWN10',
      discountOrPercentage: false,
      percentage: 10,
      limits: 10,
      eventID: event._id,
    });

    const res = await request(app)
      .post('/api/v1/bookings/')
      .set('authorization', `Bearer ${creatorToken}`)
      .send(bookingBody({ promoCode: 'OWN10' }))
      .expect(200);
    expect(res.body.totalPrice).toBe(180);
    expect((await PromoCode.findOne({ codeName: 'OWN10' })).uses).toBe(1);
  });
});

afterAll(async () => {
  await mongoose.connection.db.dropDatabase();
  await mongoose.disconnect();
});
