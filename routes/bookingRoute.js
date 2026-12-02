/** Express router providing booking related routes
 * @module Routers/bookingRouter
 * @requires express
 */
const express = require('express');
const authController = require('../controllers/authenticationController');
const bookingController = require('../controllers/bookingController');

const router = express.Router();

router.use(authController.protect);

/**
 * Route serving add-attendee form.
 * @name post/add-attendee
 * @function
 * @memberof module:Routers/bookingRouter
 * @inner
 * @param {string} path - Express path
 * @param {callback} middleware - Express middleware.
 */
router.post('/add-attendee/', bookingController.addAttendee);

/**
 * Route serving create Bookings form.
 * @name post/
 * @function
 * @memberof module:Routers/bookingRouter
 * @inner
 * @param {string} path - Express path
 * @param {callback} middleware - Express middleware.
 */
router.post('/', bookingController.createBookings);

module.exports = router;
