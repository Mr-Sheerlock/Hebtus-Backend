const FacebookStrategy = require('passport-facebook').Strategy;
const User = require('../models/userModel');
const { randomPassword, splitDisplayName } = require('../utils/oauthUser');

/**
 * The Function responsible for handling requests made by Users to login using Facebook
 * @module passport/facebookpassportAuth
 */

/**
 * @description - Registers the Facebook strategy. Users are matched by Facebook ID and created on their first login.
 * @param {object} passport -parameter passed from passportRoute
 */
exports.facebookAuth = function (passport) {
  passport.use(
    new FacebookStrategy(
      {
        clientID: process.env.FACEBOOK_CLIENT_ID,
        clientSecret: process.env.FACEBOOK_CLIENT_SECRET,
        callbackURL: 'https://hebtus.me/api/v1/oauth/login/facebook/callback',
        profileFields: ['id', 'displayName', 'emails', 'photos'],
      },
      /**
       * @param {string} accessToken
       * @param {string} refreshToken
       * @param {object} profile - The Facebook profile.
       * @param {Function} done - Passport callback.
       */
      async (accessToken, refreshToken, profile, done) => {
        try {
          const user =
            (await User.findOne({ FacebookID: profile.id })) ||
            (await User.create({
              FacebookID: profile.id,
              name: splitDisplayName(profile.displayName),
              password: randomPassword(),
              // The email scope isn't requested, so a unique placeholder is used
              email: `${profile.id}@facebook.com`,
              accountConfirmation: true,
            }));
          done(null, user);
        } catch (err) {
          done(err);
        }
      }
    )
  );
};
