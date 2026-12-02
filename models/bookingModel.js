const mongoose = require('mongoose');
const validator = require('validator');
const nameSchema = require('./shared/nameModel');
const Ticket = require('./ticketModel');
const Event = require('./eventModel');
const AppError = require('../utils/appError');

const bookingsSchema = new mongoose.Schema({
  // Attendee name
  name: nameSchema,
  prefix: {
    type: String,
    trim: true,
    enum: {
      values: ['Mr', 'Ms', 'Miss', 'Mrs'],
      message: '{VALUE} is not supported as a prefix',
    },
  },
  gender: {
    type: String,
    trim: true,
    required: [true, 'Gender type is required'],
    enum: {
      values: ['Male', 'Female'],
      message: '{VALUE} is not supported as a gender ',
    },
  },
  phoneNumber: {
    type: String,
    required: [true, 'Please provide your phone number'],
    validate: {
      validator: (val) => val.toString().length === 11,
      message: 'Phone number has to be 11 digits only',
    },
  },
  guestEmail: {
    type: String,
    trim: true,
    required: [true, 'Please enter your email address'],
    validate: [validator.isEmail, 'Provided Email address is not valid '],
  },
  homeAdress: String,
  shippingAdress: String,
  // Price of a single ticket in this booking (after any promo code)
  price: {
    type: Number,
    required: [true, 'Booking must have a price'],
    min: 0,
  },
  purchasedOn: {
    type: Date,
    default: Date.now,
    validate: [validator.isDate, 'Must be right date format.'],
  },
  quantity: {
    type: Number,
    required: [true, 'Booking must have a quantity'],
    default: 1,
    min: [1, 'Cannot have quantity less than 1'],
  },
  // The attendee, or the creator when the booking was made through add-attendee
  userID: {
    type: mongoose.Schema.ObjectId,
    ref: 'User',
    required: [true, 'The booked seat must belong to user ID'],
  },
  ticketID: {
    type: mongoose.Schema.ObjectId,
    ref: 'Ticket',
    required: [true, 'The booked seat must belong to a ticket'],
  },
  eventID: {
    type: mongoose.Schema.ObjectId,
    ref: 'Event',
    required: [true, 'The booked ticket must belong to an event'],
  },
});

// Reserves the seats on the ticket and counts them as sold on the event.
//
// The capacity check and the increment happen in ONE atomic MongoDB operation: the update only
// matches the ticket if the seats still fit. Reading the ticket, adding in memory and saving it
// back would let concurrent bookings all see the same old count and overwrite each other
// (overselling, plus a wrong counter).
bookingsSchema.pre('save', async function () {
  if (!this.isNew) return;

  const reserved = await Ticket.findOneAndUpdate(
    {
      _id: this.ticketID,
      $expr: {
        $lte: [{ $add: ['$currentReservations', this.quantity] }, '$capacity'],
      },
    },
    { $inc: { currentReservations: this.quantity } }
  );
  if (!reserved) {
    // Either the ticket doesn't exist or there aren't enough seats left
    const ticketExists = await Ticket.exists({ _id: this.ticketID });
    throw ticketExists
      ? new AppError(
          'Current reservation count exceeds the ticket capacity',
          404
        )
      : new AppError('This ticket type is not available', 404);
  }

  await Event.updateOne(
    { _id: this.eventID },
    { $inc: { ticketsSold: this.quantity } }
  );
});

bookingsSchema.pre(/^find/, function (next) {
  this.select({
    __v: 0,
    'name._id': 0,
  });
  next();
});

const Booking = mongoose.model('Booking', bookingsSchema);
module.exports = Booking;
