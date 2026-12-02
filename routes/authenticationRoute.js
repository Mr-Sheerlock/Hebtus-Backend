/** Express router providing user related routes
 * @module Routers/authenticationRouter
 * @requires express
 */
const express = require('express');
const authController = require('../controllers/authenticationController');

/**
 * Express router to mount user related functions on.
 * @type {object}
 * @const
 * @namespace authenticationRouter
 */
const router = express.Router();

/**
 * Route serving signup form.
 * @name post/signup
 * @function
 * @memberof module:Routers/authenticationRouter
 * @inner
 * @param {string} path - Express path
 * @param {callback} middleware - Express middleware.
 */
router.post('/signup', authController.signup);
/**
 * Route serving signup confirm.
 * @name get/signup
 * @function
 * @memberof module:Routers/authenticationRouter
 * @inner
 * @param {string} path - Express path
 * @param {callback} middleware - Express middleware.
 */
router.get('/signup-confirm/:confirmationToken', authController.confirmEmail);

/**
 * Route serving login form.
 * @name post/login
 * @function
 * @memberof module:Routers/authenticationRouter
 * @inner
 * @param {string} path - Express path
 * @param {callback} middleware - Express middleware.
 */
router.post('/login', authController.login);
/**
 * Route serving forgot Password form.
 * @name post/forgotpassword
 * @function
 * @memberof module:Routers/authenticationRouter
 * @inner
 * @param {string} path - Express path
 * @param {callback} middleware - Express middleware.
 */
router.post('/forgotpassword', authController.forgotPassword);
/**
 * Route serving reset Password form.
 * @name patch/resetpassword
 * @function
 * @memberof module:Routers/authenticationRouter
 * @inner
 * @param {string} path - Express path
 * @param {callback} middleware - Express middleware.
 */
router.patch('/resetpassword/', authController.resetPassword);

// The routes below require a logged in user (JWT as a Bearer token in the Authorization header).
// `protect` is applied per route, not with router.use(): this router is mounted at /api/v1,
// so a router-level middleware would also run for every other /api/v1 URL.

router.get('/logout', authController.protect, authController.logout);

/**
 * Route serving update Password form.
 * @name patch/updatepassword
 * @function
 * @memberof module:Routers/authenticationRouter
 * @inner
 * @param {string} path - Express path
 * @param {callback} middleware - Express middleware.
 */
router.patch(
  '/updatepassword',
  authController.protect,
  authController.updatePassword
);

module.exports = router;
