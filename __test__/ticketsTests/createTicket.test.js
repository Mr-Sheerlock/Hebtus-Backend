const request = require('supertest');
const dotenv = require('dotenv');
const mongoose = require('mongoose');
const User = require('../../models/userModel');
const app = require('../../app');
const Event = require('../../models/eventModel');
const Ticket = require('../../models/ticketModel');
const Booking = require('../../models/bookingModel');
const loginConfirmedUser = require('../testutils/loginConfirmedUser');
const createConfirmedUser = require('../testutils/createConfirmedUser');

dotenv.config({ path: './config.env' });

const DBstring = process.env.TEST_DATABASE;
const DAY_MS = 1000 * 60 * 60 * 24;

let testEvent;
let jwtToken;

beforeAll(async () => {
  await mongoose.connect(DBstring);
  await mongoose.connection.db.dropDatabase();

  const testUser = await createConfirmedUser.createTestUser();
  jwtToken = await loginConfirmedUser.loginUser();
  testEvent = await Event.create({
    name: 'loleventxd',
    startDate: Date.now() - DAY_MS * 10,
    endDate: Date.now() + DAY_MS * 10,
    privacy: false,
    draft: false,
    category: 'Music',
    creatorID: testUser._id,
  });
});

test('Check creating a ticket without an event fails', async () => {
  const res = await request(app)
    .post('/api/v1/tickets')
    .set('authorization', `Bearer ${jwtToken}`)
    .send({
      name: 'msh premium awi',
      type: 'Regular',
      price: 100,
      capacity: 20,
      sellingStartTime: new Date(Date.now() + DAY_MS),
      sellingEndTime: new Date(Date.now() + DAY_MS * 5),
    })
    .expect(404);
  expect(res.body.message).toMatch('No event found with this id');
});

test('check ticket created successfully', async () => {
  const res = await request(app)
    .post('/api/v1/tickets')
    .set('authorization', `Bearer ${jwtToken}`)
    .send({
      eventID: testEvent._id,
      name: 'msh premium awi',
      type: 'Regular',
      price: 100,
      capacity: 20,
      // Relative dates: the model requires selling times in the future
      sellingStartTime: new Date(Date.now() + DAY_MS),
      sellingEndTime: new Date(Date.now() + DAY_MS * 5),
    })
    .expect(200);
  expect(res.body.message).toMatch('ticket created successfully');
});

test('Check that an invalid ticket is rejected with a validation error', async () => {
  const res = await request(app)
    .post('/api/v1/tickets')
    .set('authorization', `Bearer ${jwtToken}`)
    .send({
      eventID: testEvent._id,
      name: 'past ticket',
      type: 'Regular',
      price: 100,
      capacity: 20,
      sellingStartTime: new Date(Date.now() - DAY_MS * 5),
      sellingEndTime: new Date(Date.now() + DAY_MS * 5),
    })
    .expect(400);
  expect(res.body.message).toMatch('Date must be in the future');
});

afterAll(async () => {
  await User.deleteMany();
  await Event.deleteMany();
  await Ticket.deleteMany();
  await Booking.deleteMany();
  await mongoose.disconnect();
});
