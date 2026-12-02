const GoogleStrategy = require('passport-google-oauth20').Strategy;
const User = require('../models/userModel');
const { randomPassword, splitDisplayName } = require('../utils/oauthUser');

/**
 * The Function responsible for handling requests made by Users to login using Google
 * @module passport/googlepassportAuth
 */

/**
 * @description - Registers the Google strategy. Users are matched by Google ID or email, and created on their first login.
 * @param {object} passport -parameter passed from passportRoute
 */
exports.googleAuth = function (passport) {
  passport.use(
    new GoogleStrategy(
      {
        clientID: process.env.GOOGLE_CLIENT_ID,
        clientSecret: process.env.GOOGLE_CLIENT_SECRET,
        // Must match the redirect URI registered in the Google console
        callbackURL: '/api/v1/oauth/login/google/callback',
      },
      /**
       * @param {string} accessToken
       * @param {string} refreshToken
       * @param {object} profile - The Google profile.
       * @param {Function} done - Passport callback.
       */
      async (accessToken, refreshToken, profile, done) => {
        const email = profile.emails[0].value;
        try {
          let user = await User.findOne({
            $or: [{ GoogleID: profile.id }, { email }],
          });
          if (user) {
            user.GoogleID = profile.id;
            user.email = email;
            await user.save();
          } else {
            user = await User.create({
              GoogleID: profile.id,
              name: splitDisplayName(profile.displayName),
              img_url: profile.photos[0].value,
              password: randomPassword(),
              email,
              accountConfirmation: true,
            });
          }
          done(null, user);
        } catch (err) {
          done(err);
        }
      }
    )
  );
};
