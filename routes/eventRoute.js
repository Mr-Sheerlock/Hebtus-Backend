/** Express router providing event related routes
 * @module Routers/eventRouter
 * @requires express
 */
const express = require('express');
const authController = require('../controllers/authenticationController');
const eventController = require('../controllers/eventController');
const ticketController = require('../controllers/ticketController');
const bookingController = require('../controllers/bookingController');
const promoCodeController = require('../controllers/promoCodeController');

const router = express.Router();

router.get('/', eventController.getEvents);
router
  .route('/:id')
  .get(eventController.getEvent)
  .post(eventController.getEventwithPassword);

//from here down are requests that are available after you are logged in only
router.use(authController.protect);

router.post('/', eventController.uploadEventPhoto, eventController.createEvent);
router.patch('/:id', eventController.editEvent);
router.get('/:id/bookings/csv', bookingController.getBookingsCSV);
router.get('/:id/bookings', bookingController.getEventBookings);
router.get('/:id/tickets', ticketController.getEventTickets);
router.get('/:id/sales', eventController.getEventSales);
router.get('/:id/promocodes', promoCodeController.getEventPromocodes);

module.exports = router;
