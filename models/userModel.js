/** @module Models/userModel */
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const validator = require('validator');
const locationSchema = require('./shared/locationModel');
const nameSchema = require('./shared/nameModel');

const userSchema = new mongoose.Schema({
  name: nameSchema,
  email: {
    type: String,
    required: [true, 'Please provide your email'],
    unique: true,
    lowercase: true,
    validate: [validator.isEmail, 'Please provide a valid email'],
  },
  location: {
    type: locationSchema,
    default: () => ({}), // applies the locationSchema defaults (otherwise there is no location by default)
  },
  locationName: {
    type: String,
    default: 'Faculty of Engineering, Cairo University',
    maxlength: [100, 'A location name must have no more than 100 characters'],
  },
  img_url: {
    type: String,
    validate: [validator.isURL, 'The URL must be valid.'],
  },
  password: {
    type: String,
    required: [true, 'Please provide a password'],
    minlength: [8, 'Minimum length for password is 8'],
    select: false, // never return passwords from queries unless explicitly requested
  },
  FacebookID: {
    type: String,
  },
  GoogleID: {
    type: String,
  },
  // Whether the account was verified through email
  accountConfirmation: {
    type: Boolean,
    default: false,
  },
  // Used to invalidate JWTs issued before the last password change
  passwordChangedAt: {
    type: Date,
    validate: [validator.isDate, 'Must be right date format.'],
    required: [true, 'Last Changed at is required'],
    default: Date.now,
  },
});

/**
 * @description - Pre middleware for find functions that removes unnecessary fields.
 */
userSchema.pre(/^find/, function (next) {
  this.select({
    __v: 0,
    'location.type': 0,
    'location._id': 0,
    'name._id': 0,
  });
  next();
});

/**
 * @description - Pre middleware for save function that hashes the password if it was modified.
 */
userSchema.pre('save', async function (next) {
  if (!this.isModified('password')) return next();

  this.password = await bcrypt.hash(this.password, 12);
  this.passwordChangedAt = Date.now();
  next();
});

/**
 * Compares a candidate password with the hashed password stored in the database.
 * @function
 * @memberof module:Models/userModel
 * @inner
 * @param {string} candidatePassword - Plain-text password to check.
 * @param {string} userPassword - Stored bcrypt hash.
 * @returns {Promise<boolean>} Whether the passwords match.
 */
userSchema.methods.correctPassword = async function (
  candidatePassword,
  userPassword
) {
  return await bcrypt.compare(candidatePassword, userPassword);
};

/**
 * Checks whether the password was changed after a JWT was issued.
 * @function
 * @memberof module:Models/userModel
 * @inner
 * @param {number} JWTTimestamp - The token's `iat` (seconds).
 * @returns {boolean} true if the password changed after the token was issued.
 */
userSchema.methods.changedPasswordAfter = function (JWTTimestamp) {
  if (!this.passwordChangedAt) return false;

  const changedTimestamp = Math.floor(this.passwordChangedAt.getTime() / 1000);
  return JWTTimestamp < changedTimestamp;
};

const User = mongoose.model('User', userSchema);

module.exports = User;
