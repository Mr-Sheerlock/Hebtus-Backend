const request = require('supertest');
const dotenv = require('dotenv');
const mongoose = require('mongoose');
const Booking = require('../../models/bookingModel');
const loginConfirmedUser = require('../testutils/loginConfirmedUser');
const createConfirmedUser = require('../testutils/createConfirmedUser');
const requestBodyTest = require('../testutils/createBookingsTestUtil');

const PromoCode = require('../../models/promoCodeModel');
const app = require('../../app');

dotenv.config({ path: './config.env' });
let reqBody1;
let reqBody2;
let reqBody3;

const DBstring = process.env.TEST_DATABASE;

beforeAll(async () => {
  await mongoose.connect(DBstring);
  await mongoose.connection.db.dropDatabase();

  ({ reqBody1, reqBody2, reqBody3 } = await requestBodyTest.requestBody());

  // Promo codes only apply to the event they were created for
  await PromoCode.create({
    codeName: 'mono',
    discountOrPercentage: 0,
    limits: 10,
    eventID: reqBody1.eventID,
    percentage: 10,
  });
});

test('Check bookings with valid data', async () => {
  await createConfirmedUser.createTestUser();
  const jwtToken = await loginConfirmedUser.loginUser();
  await request(app)
    .post('/api/v1/bookings/')
    .set('authorization', `Bearer ${jwtToken}`)
    .send(reqBody1)
    .expect(200);
});

test('Check that booking with an invalid gender fails', async () => {
  const jwtToken = await loginConfirmedUser.loginUser();
  await request(app)
    .post('/api/v1/bookings/')
    .set('authorization', `Bearer ${jwtToken}`)
    .send(reqBody2)
    .expect(400);
});

test('Check that promocode invalid', async () => {
  const jwtToken = await loginConfirmedUser.loginUser();
  const res = await request(app)
    .post('/api/v1/bookings/')
    .set('authorization', `Bearer ${jwtToken}`)
    .send(reqBody3)
    .expect(404);
  expect(res.body.message).toMatch('Invalid promo code provided');
});

afterAll(async () => {
  await PromoCode.deleteMany();
  await Booking.deleteMany();
  mongoose.disconnect();
});
