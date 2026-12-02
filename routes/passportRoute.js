/** Express router providing OAuth (Google / Facebook) routes
 * @module Routers/passportRouter
 * @requires express
 */
const express = require('express');
const passport = require('passport');
const fetch = require('node-fetch');
const { OAuth2Client } = require('google-auth-library');
const googlePassportAuth = require('../passport/googlepassportAuth');
const facebookPassportAuth = require('../passport/facebookpassportAuth');
const User = require('../models/userModel');
const authenticationController = require('../controllers/authenticationController');
const catchAsync = require('../utils/catchAsync');
const { randomPassword, splitDisplayName } = require('../utils/oauthUser');

const FACEBOOK_GRAPH_URL = 'https://graph.facebook.com';
const googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);

googlePassportAuth.googleAuth(passport);
facebookPassportAuth.facebookAuth(passport);

/**
 * Express router to mount OAuth related functions on.
 * @type {object}
 * @const
 * @namespace PassportRouter
 */
const router = express.Router();

router.use(passport.initialize());

/**
 * Redirects the web front end to its token page with a JWT for the user passport authenticated.
 * @param {object} req
 * @param {object} res
 */
const redirectWithToken = (req, res) => {
  authenticationController.createToken(req.user, res);
  res.redirect(
    `${process.env.FRONTEND_URL}/google-facebook-token/${res.token}`
  );
};

////////////////////////////// Web front end //////////////////////////////

/**
 * Route serving Front End facebook authentication.
 * @name get/login/facebook
 * @function
 * @memberof module:Routers/passportRouter
 * @inner
 * @param {string} path - Express path
 * @param {callback} middleware - Express middleware.
 */
router.get(
  '/login/facebook',
  passport.authenticate('facebook', { session: false })
);

router.get(
  '/login/facebook/callback',
  passport.authenticate('facebook', {
    failureRedirect: '/login/facebook',
    session: false,
  }),
  redirectWithToken
);

/**
 * Route serving Front End google authentication.
 * @name get/login/google
 * @function
 * @memberof module:Routers/passportRouter
 * @inner
 * @param {string} path - Express path
 * @param {callback} middleware - Express middleware.
 */
router.get(
  '/login/google',
  passport.authenticate('google', {
    scope: ['profile', 'email'],
    session: false,
  })
);

router.get(
  '/login/google/callback',
  passport.authenticate('google', { failureRedirect: '/', session: false }),
  redirectWithToken
);

/**
 * Route serving Front End's Redirect Page: exchanges the JWT from the redirect URL for the user's data.
 * @name post/login/googlefacebookverify/:token
 * @function
 * @memberof module:Routers/passportRouter
 * @inner
 * @param {string} path - Express path
 * @param {callback} middleware - Express middleware.
 */
router.post(
  '/login/googlefacebookverify/:token',
  catchAsync(async (req, res) => {
    const user = await authenticationController.getUserFromToken(
      req.params.token
    );
    authenticationController.createSendToken(user, 200, res);
  })
);

////////////////////////////// Cross platform //////////////////////////////

/**
 * @function
 * @description - Called by Cross Platform to authenticate google sign in and sign up with a Google ID token.
 * @param {object} req  -The request object
 * @param {object} res  -The response object
 * @returns {object} - Returns the response object
 */
const authenticateGoogle = catchAsync(async (req, res) => {
  if (!req.body.tokenId) {
    return res.status(400).send('You must provide Google tokenId');
  }

  const ticket = await googleClient.verifyIdToken({
    idToken: req.body.tokenId,
    audience: process.env.GOOGLE_CLIENT_ID,
  });
  const { name, email, sub } = ticket.getPayload();

  let user = await User.findOne({ email });
  if (!user) {
    user = await User.create({
      name: splitDisplayName(name),
      email,
      GoogleID: sub,
      password: randomPassword(),
      accountConfirmation: true,
    });
  }
  authenticationController.createSendToken(user, 201, res);
});

/**
 * Route serving Cross Platform google authentication.
 * @name post/login/google
 * @function
 * @memberof module:Routers/passportRouter
 * @inner
 * @param {string} path - Express path
 * @param {callback} middleware - Express middleware.
 */
router.post('/login/google', authenticateGoogle);

/**
 * Verifies a Facebook user access token with the Graph API and returns the profile it belongs to.
 * The token must be valid and issued for this app.
 * @param {string} userAccessToken
 * @returns {Promise<object|null>} `{ id, email }`, or null if the token can't be trusted.
 */
const verifyFacebookToken = async (userAccessToken) => {
  const appAccessToken = `${process.env.FACEBOOK_CLIENT_ID}|${process.env.FACEBOOK_CLIENT_SECRET}`;
  const debugResponse = await fetch(
    `${FACEBOOK_GRAPH_URL}/debug_token?input_token=${encodeURIComponent(
      userAccessToken
    )}&access_token=${encodeURIComponent(appAccessToken)}`
  );
  const { data } = await debugResponse.json();
  if (!data || !data.is_valid || data.app_id !== process.env.FACEBOOK_CLIENT_ID)
    return null;

  const profileResponse = await fetch(
    `${FACEBOOK_GRAPH_URL}/me?fields=id,email&access_token=${encodeURIComponent(
      userAccessToken
    )}`
  );
  const profile = await profileResponse.json();
  return profile.error ? null : profile;
};

/**
 * Route serving Cross Platform facebook authentication.
 * Expects the Facebook user access token in `idToken`, and the account's `email` (and `name` for new users).
 * @name post/login/facebook
 * @function
 * @memberof module:Routers/passportRouter
 * @inner
 * @param {string} path - Express path
 * @param {callback} middleware - Express middleware.
 */
router.post(
  '/login/facebook',
  catchAsync(async (req, res) => {
    if (!req.body.idToken)
      return res.status(400).send('request body lacks idToken');
    if (!req.body.email)
      return res.status(400).send('request body lacks email');

    // The token must belong to the account being logged in to
    const profile = await verifyFacebookToken(req.body.idToken);
    if (
      !profile ||
      !profile.email ||
      profile.email.toLowerCase() !== req.body.email.toLowerCase()
    )
      return res.status(400).send('invalid facebook token');

    let user = await User.findOne({ email: req.body.email });
    if (!user) {
      user = await User.create({
        name: req.body.name,
        email: req.body.email,
        FacebookID: profile.id,
        password: randomPassword(),
        accountConfirmation: true,
      });
    }

    authenticationController.createSendToken(user, 201, res);
  })
);

module.exports = router;
