/** Express router providing ticket related routes
 * @module Routers/ticketRouter
 * @requires express
 */
const express = require('express');
const authController = require('../controllers/authenticationController');
const ticketController = require('../controllers/ticketController');

/**
 * Express router to mount ticket related functions on.
 * @type {object}
 * @const
 * @namespace ticketRouter
 */
const router = express.Router();

router.use(authController.protect);

router.post('/', ticketController.createTicket);
router.patch('/:id', ticketController.editTicket);

module.exports = router;
