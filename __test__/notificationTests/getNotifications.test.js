const request = require('supertest');
const dotenv = require('dotenv');
const mongoose = require('mongoose');
const User = require('../../models/userModel');
const app = require('../../app');
const Event = require('../../models/eventModel');
const Ticket = require('../../models/ticketModel');
const Booking = require('../../models/bookingModel');
const Notification = require('../../models/notificationModel');
const loginConfirmedUser = require('../testutils/loginConfirmedUser');
const createConfirmedUser = require('../testutils/createConfirmedUser');

dotenv.config({ path: './config.env' });

const DBstring = process.env.TEST_DATABASE;

beforeAll(async () => {
  // Connect to the test database
  await mongoose.connect(DBstring);
  // Start from an empty database so data left by other suites can't collide
  await mongoose.connection.db.dropDatabase();
  await mongoose.connection.syncIndexes(); // dropping also removed the indexes (e.g. 2dsphere)
});

test('Check correct returned not', async () => {
  const testUser = await createConfirmedUser.createTestUser();
  const jwtToken = await loginConfirmedUser.loginUser();

  const newNotification = await Notification.create({
    attendeeID: testUser._id,
    attendeeName: { firstName: 'Yasmin', lastName: 'Hashem' },
    creatorName: { firstName: 'YasminaBrdo', lastName: 'Hashem' },
    eventName: 'Atalanta Party 1',
  });
  await newNotification.save();
  await request(app)
    .get(`/api/v1/notifications`)
    .set('authorization', `Bearer ${jwtToken}`)
    .expect(200);
});

afterAll(async () => {
  // Delete all test data and close the database connection
  await User.deleteMany();
  await Event.deleteMany();
  await Ticket.deleteMany();
  await Booking.deleteMany();
  await Notification.deleteMany();
  await mongoose.connection.close();
});
