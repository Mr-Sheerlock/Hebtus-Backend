const mongoose = require('mongoose');
const crypto = require('crypto');
const hashToken = require('../utils/hashToken');

const RESET_TOKEN_TTL_MS = 10 * 60 * 1000; // 10 minutes

const passwordResetSchema = new mongoose.Schema({
  userID: {
    type: mongoose.Schema.ObjectId,
    ref: 'User',
    required: true,
    unique: true,
  },
  passwordResetToken: String,
  passwordResetTokenExpiry: Date,
});

const deleteExpired = (model) =>
  model.deleteMany({ passwordResetTokenExpiry: { $lt: Date.now() } });

// `this` is the document here
passwordResetSchema.pre('save', async function () {
  await deleteExpired(this.constructor);
});

// `this` is the query here
passwordResetSchema.pre(/^find/, async function () {
  this.select({ __v: 0 });
  await deleteExpired(this.model);
});

/**
 * Generates a random password reset token and stores its hash for the user,
 * replacing any previous token.
 * @function
 * @async
 * @param {ObjectId} userID
 * @returns {Promise<string>} The plain token to send to the user.
 */
passwordResetSchema.statics.createResetPasswordToken = async function (userID) {
  const passwordResetToken = crypto.randomBytes(32).toString('hex');

  const passwordReset =
    (await this.findOne({ userID })) || new this({ userID });
  passwordReset.passwordResetToken = hashToken(passwordResetToken);
  passwordReset.passwordResetTokenExpiry = Date.now() + RESET_TOKEN_TTL_MS;
  await passwordReset.save();

  return passwordResetToken;
};

const PasswordReset = mongoose.model('PasswordReset', passwordResetSchema);

module.exports = PasswordReset;
