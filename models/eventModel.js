const mongoose = require('mongoose');
const validator = require('validator');
const locationSchema = require('./shared/locationModel');
const hashToken = require('../utils/hashToken');

const DEFAULT_COORDINATES = [31.2107164, 30.0246686]; // [longitude, latitude]

const eventSchema = new mongoose.Schema({
  // ---------------------------- Basic info ----------------------------
  name: {
    type: String,
    required: [true, 'An event must have a name.'],
    trim: true,
    maxlength: [40, 'An event name must be at most 40 characters'],
    minlength: [1, 'An event name must be at least 1 character'],
  },
  startDate: {
    type: Date,
    required: [true, 'An event must have a start date.'],
    validate: [validator.isDate, 'Must be right date format.'],
  },
  endDate: {
    type: Date,
    required: [true, 'An event must have an end date.'],
    validate: [validator.isDate, 'Must be right date format.'],
  },
  img_url: {
    type: String,
    default: '',
    validate: [
      // An empty string means "no image"
      (val) => val.length === 0 || validator.isURL(val),
      'The image URL must be valid.',
    ],
  },
  location: {
    type: locationSchema,
  },
  locationName: {
    type: String,
    required: true,
    maxlength: [100, 'A location name must have no more than 100 characters'],
    minlength: [1, 'A location name must have at least 1 character'],
    default: 'Faculty of Engineering, Cairo University',
  },
  category: {
    type: String,
    enum: {
      values: ['Music', 'Food & Drink', 'Charity & Causes'],
      message: '{VALUE} is not supported in event categories',
    },
    required: [true, 'An event must have a category.'],
  },
  // ------------------------- End of basic info -------------------------
  description: {
    type: String,
    trim: true,
    maxlength: [400, 'An event description must be at most 400 characters'],
  },
  tags: {
    type: [
      {
        type: String,
        trim: true,
        maxlength: [79, 'A tag must be at most 79 characters'],
      },
    ],
    default: [],
  },
  online: {
    type: Boolean,
  },
  draft: {
    type: Boolean,
    default: true,
    required: true,
  },
  goPublicDate: {
    type: Date,
    validate: [validator.isDate, 'Must be right date format.'],
  },
  // Stored as a SHA-256 hash (see the pre-save hook below)
  password: {
    type: String,
    minlength: 8,
    default: null,
  },
  privacy: {
    type: Boolean,
    default: false,
    required: true,
  },
  ticketsSold: {
    type: Number,
    min: [0, 'Tickets Sold can not be lower than zero.'],
    default: 0,
  },
  creatorID: {
    type: mongoose.Schema.ObjectId,
    ref: 'User',
  },
});
eventSchema.index({ location: '2dsphere' });

/**
 * Hashes a plain-text event password the same way it is stored.
 * @param {string} password
 * @returns {string}
 */
eventSchema.statics.hashPassword = hashToken;

/**
 * Makes private events public once their goPublicDate has passed.
 * @returns {Promise<object>} The update result.
 */
eventSchema.statics.makeDuePrivateEventsPublic = function () {
  return this.updateMany(
    { privacy: true, goPublicDate: { $lte: Date.now() } },
    { privacy: false }
  );
};

/**
 * Whether the given user created this event.
 * @param {object} user - A user document (or anything with an `_id`).
 * @returns {boolean}
 */
eventSchema.methods.isCreatedBy = function (user) {
  return Boolean(this.creatorID && user && this.creatorID.equals(user._id));
};

eventSchema.pre('save', function (next) {
  if (this.isNew && !this.location) {
    this.location = { coordinates: DEFAULT_COORDINATES };
  }
  // Only hash a newly set password, otherwise every save would re-hash the stored hash
  if (this.isModified('password') && this.password) {
    this.password = hashToken(this.password);
  }
  next();
});

eventSchema.pre(/^find/, function (next) {
  this.select({
    __v: 0,
    'location.type': 0,
    'location._id': 0,
  });
  next();
});

const Event = mongoose.model('Event', eventSchema);

module.exports = Event;
