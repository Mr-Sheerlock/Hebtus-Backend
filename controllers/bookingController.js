const QRCode = require('qrcode');
const Ticket = require('../models/ticketModel');
const Booking = require('../models/bookingModel');
const PromoCode = require('../models/promoCodeModel');
const Notification = require('../models/notificationModel');
const Event = require('../models/eventModel');
const User = require('../models/userModel');
const catchAsync = require('../utils/catchAsync');
const getPagination = require('../utils/pagination');
const sendEmail = require('../utils/email');
const AppError = require('../utils/appError');
const { cloudinary } = require('../utils/cloudinary');
const { sendCsv } = require('../utils/csv');

/**
 * The Controller responsible for handling requests regarding Bookings
 * @module Controllers/bookingController
 */

const QR_CODE_OPTIONS = {
  errorCorrectionLevel: 'H',
  type: 'image/jpeg',
  quality: 0.3,
  margin: 1,
};

/**
@function
@description Notifies a registered attendee that a creator added them to an event.
Does nothing if the guest email doesn't belong to a registered user.
@async
@name createNotification
@param {object} info
@param {string} info.eventName
@param {ObjectId} info.creatorID
@param {string} info.guestEmail
*/
const createNotification = async ({ eventName, creatorID, guestEmail }) => {
  const attendee = await User.findOne({ email: guestEmail });
  if (!attendee) return;

  const creator = await User.findById(creatorID);
  await Notification.create({
    attendeeID: attendee._id,
    attendeeName: attendee.name,
    creatorName: creator.name,
    eventName,
  });
};

/**
@function
@description Generates a QR code linking to the event page and emails it to the attendee.
@async
@name sendEmailWithQRcode
@param {object} req - Express request object (used to build the event URL in development).
@param {string} eventID
@param {string} guestEmail
*/
const sendEmailWithQRcode = async (req, eventID, guestEmail) => {
  const eventURL =
    process.env.NODE_ENV === 'development'
      ? `${req.protocol}://${req.get('host')}/api/v1/events/${eventID}`
      : `www.hebtus.me/events/${eventID}`;

  const dataURI = await QRCode.toDataURL(eventURL, QR_CODE_OPTIONS);
  const { secure_url: qrCodeURL } = await cloudinary.uploader.upload(dataURI, {
    folder: 'QRCodes',
  });

  await sendEmail({
    email: guestEmail,
    subject: 'Event reservation',
    html: `<!DOCTYPE html>
        <p>You Successfully booked the tickets you ordered.</p>
        <p>To access event page kindly, scan the attached QR code.</p>
        <p>Here is your QR code:</p><img src="${qrCodeURL}">
        <p>Thanks.</p>
        <p>Hebtus team.</p>`,
  });
};

/**
 * Runs a side effect that must not affect the response (emails, notifications)
 * and logs it if it fails.
 * @param {Promise} promise
 * @param {string} description
 */
const runInBackground = (promise, description) => {
  promise.catch((err) => console.error(`Failed to ${description}:`, err));
};

/**
@function
@description Applies a promo code to the bookings' prices.
@name applyPromocode
@param {object} promoCode - The promo code document (validated by its model to have the matching discount field).
@param {object[]} bookings - Bookings with `price` (per ticket) and `quantity`; their prices are updated in place.
@returns {number} The total price after the discount.
*/
const applyPromocode = (promoCode, bookings) => {
  const totalPrice = bookings.reduce(
    (sum, booking) => sum + booking.price * booking.quantity,
    0
  );
  if (totalPrice === 0) return 0;

  // discountOrPercentage: true means a fixed amount, false means a percentage
  const discountedTotal = Math.max(
    promoCode.discountOrPercentage
      ? totalPrice - promoCode.discountAmount
      : totalPrice * (1 - promoCode.percentage / 100),
    0
  );
  // Spread the discount across the bookings proportionally to their price
  bookings.forEach((booking) => {
    booking.price *= discountedTotal / totalPrice;
  });
  return discountedTotal;
};

/**
@function
@description Lets the creator of an event add an attendee to it.
@async
@name addAttendee
@param {object} req - Express request object.
@param {object} res - Express response object.
@param {function} next - Express next middleware function.
*/
exports.addAttendee = catchAsync(async (req, res, next) => {
  const event = await Event.findById(req.body.eventID);
  if (!event) return next(new AppError('No event found with that ID', 404));
  if (!event.isCreatedBy(req.user))
    return next(new AppError('You are not the creator of this event', 403));
  if (event.draft)
    return next(new AppError('You can not add attendee to draft event', 403));

  const attendee = new Booking(req.body);
  attendee.userID = req.user._id;
  try {
    await attendee.save();
  } catch (err) {
    return res.status(404).json({
      status: 'fail',
      message: err.message,
    });
  }

  runInBackground(
    createNotification({
      eventName: event.name,
      creatorID: req.user._id,
      guestEmail: req.body.guestEmail,
    }),
    'create the attendee notification'
  );

  res.status(200).json({
    status: 'success',
    data: attendee,
  });
});

/**
@function
@description Books tickets for the logged in user, applying an optional promo code, then emails a QR code to the guest.
Ticket prices are always taken from the database, never from the request.
@async
@name createBookings
@param {object} req - Express request object.
@param {object} res - Express response object.
@param {function} next - Express next middleware function.
*/
exports.createBookings = catchAsync(async (req, res, next) => {
  const { eventID, guestEmail } = req.body;
  const requestedBookings = req.body.bookings;
  if (!Array.isArray(requestedBookings) || requestedBookings.length === 0) {
    return next(new AppError('Please provide at least one booking', 400));
  }

  const tickets = await Ticket.find({
    _id: { $in: requestedBookings.map((booking) => booking.ticketID) },
  });
  const ticketsByID = new Map(tickets.map((ticket) => [ticket.id, ticket]));

  const bookings = [];
  // eslint-disable-next-line no-restricted-syntax
  for (const { ticketID, quantity } of requestedBookings) {
    const ticket = ticketsByID.get(String(ticketID));
    if (!ticket || !ticket.eventID.equals(eventID)) {
      return next(new AppError('This ticket type is not available', 404));
    }
    bookings.push({
      ticketID,
      quantity,
      price: ticket.price,
      eventID,
      userID: req.user._id,
      name: req.body.name,
      guestEmail,
      gender: req.body.gender,
      phoneNumber: req.body.phoneNumber,
    });
  }

  let promoCode;
  if (req.body.promoCode) {
    promoCode = await PromoCode.findOne({
      codeName: req.body.promoCode,
      eventID,
    });
    if (!promoCode) {
      return res.status(404).json({
        status: 'fail',
        message: 'Invalid promo code provided!',
      });
    }
    if (promoCode.uses >= promoCode.limits) {
      return next(
        new AppError('This promo code has reached its usage limit', 400)
      );
    }
  }

  const totalPrice = promoCode
    ? applyPromocode(promoCode, bookings)
    : bookings.reduce((sum, b) => sum + b.price * b.quantity, 0);

  try {
    await Booking.create(bookings);
  } catch (err) {
    return res.status(400).json({
      status: 'fail',
      message: err.message,
    });
  }
  if (promoCode) {
    await PromoCode.updateOne({ _id: promoCode._id }, { $inc: { uses: 1 } });
  }

  res.status(200).json({
    status: 'success',
    totalPrice,
    data: bookings,
  });

  runInBackground(
    sendEmailWithQRcode(req, eventID, guestEmail),
    'send the booking QR code email'
  );
});

/**
@function
@description Exports the bookings of the event given in the parameters as CSV. Accessible only by the event's creator.
@async
@name getBookingsCSV
@param {object} req - Express request object.
@param {object} res - Express response object.
@param {function} next - Express next middleware function.
@returns {object} - Returns the response object in CSV format
*/
exports.getBookingsCSV = catchAsync(async (req, res, next) => {
  const event = await Event.findById(req.params.id);
  if (!event) return next(new AppError('No event found with this id', 404));
  if (!event.isCreatedBy(req.user)) {
    return next(
      new AppError('You cannot access events that are not yours', 401)
    );
  }

  const bookings = await Booking.find({ eventID: req.params.id });
  const headers = [
    'First Name',
    'Last Name',
    'Gender',
    'PhoneNumber',
    'GuestEmail',
    'HomeAdress',
    'Shipping Adress',
    'Price',
    'Purchased On',
    'Quantity',
    'UserID',
    'TicketID',
  ];
  const rows = bookings.map((booking) => [
    booking.name && booking.name.firstName,
    booking.name && booking.name.lastName,
    booking.gender,
    booking.phoneNumber,
    booking.guestEmail,
    booking.homeAdress,
    booking.shippingAdress,
    booking.price,
    booking.purchasedOn,
    booking.quantity,
    booking.userID,
    booking.ticketID,
  ]);

  return sendCsv(res, 'YourBookings.csv', headers, rows);
});

/**
 * @function
 * @description - Called by creator to get a certain event's bookings with pagination and limit
 * @param {object} req  -The request object
 * @param {object} res  -The response object
 * @returns {object} - Returns the response object
 */
exports.getEventBookings = catchAsync(async (req, res) => {
  const { skip, limit } = getPagination(req.query, 20);
  const eventId = req.params.id;

  const event = await Event.findById(eventId);
  if (!event) {
    return res.status(404).json({
      status: 'fail',
      message: 'No event found with this id ',
    });
  }
  if (!event.isCreatedBy(req.user)) {
    return res.status(401).json({
      status: 'fail',
      message: 'You cannot access events that are not yours ',
    });
  }

  const bookings = await Booking.find({ eventID: eventId })
    .skip(skip)
    .limit(limit);

  res.status(200).json({
    status: 'success',
    data: {
      bookings,
    },
  });
});
