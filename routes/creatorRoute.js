/** Express router providing the creator's event management routes
 * @module Routers/creatorRouter
 * @requires express
 */
const express = require('express');
const creatorController = require('../controllers/creatorController');
const authController = require('../controllers/authenticationController');

const router = express.Router();

router.use(authController.protect);

/**
 * Route serving the creator to get Events
 * @name get/
 * @function
 * @memberof module:Routers/creatorRouter
 * @inner
 * @param {string} path - Express path
 * @param {callback} middleware - Express middleware.
 */
router.get('/', creatorController.getEvents);

/**
 * Route serving the creator to get an Event by ID (GET) or delete it (DELETE)
 * @name get|delete/:id
 * @function
 * @memberof module:Routers/creatorRouter
 * @inner
 * @param {string} path - Express path
 * @param {callback} middleware - Express middleware.
 */
router
  .route('/:id')
  .get(creatorController.getEvent)
  .delete(creatorController.deleteEvent);

/**
 * Route serving the creator to get Event Tickets
 * @name get/:id/tickets
 * @function
 * @memberof module:Routers/creatorRouter
 * @inner
 * @param {string} path - Express path
 * @param {callback} middleware - Express middleware.
 */
router.get('/:id/tickets', creatorController.getEventTicketsByCreator);

module.exports = router;
