const mongoose = require('mongoose');
const crypto = require('crypto');
const hashToken = require('../utils/hashToken');

const CONFIRMATION_TOKEN_TTL_MS = 60 * 60 * 1000; // 1 hour

const emailConfirmSchema = new mongoose.Schema({
  userID: {
    type: mongoose.Schema.ObjectId,
    ref: 'User',
    required: true,
    unique: true,
  },
  confirmationToken: String,
  confirmationTokenExpiry: Date,
});

const deleteExpired = (model) =>
  model.deleteMany({ confirmationTokenExpiry: { $lt: Date.now() } });

// `this` is the document here
emailConfirmSchema.pre('save', async function () {
  await deleteExpired(this.constructor);
});

// `this` is the query here
emailConfirmSchema.pre(/^find/, async function () {
  this.select({ __v: 0 });
  await deleteExpired(this.model);
});

/**
 * Creates and stores (hashed) a new email confirmation token for the user.
 * @param {ObjectId} userID
 * @returns {Promise<string>} The plain token to send to the user.
 */
emailConfirmSchema.statics.createEmailConfirmToken = async function (userID) {
  const confirmToken = crypto.randomBytes(32).toString('hex');

  await this.create({
    userID,
    confirmationToken: hashToken(confirmToken),
    confirmationTokenExpiry: Date.now() + CONFIRMATION_TOKEN_TTL_MS,
  });

  return confirmToken;
};

const EmailConfirm = mongoose.model('EmailConfirmation', emailConfirmSchema);

module.exports = EmailConfirm;
