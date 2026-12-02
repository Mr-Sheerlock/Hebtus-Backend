const multer = require('multer');
const Event = require('../models/eventModel');
const PromoCode = require('../models/promoCodeModel');
const catchAsync = require('../utils/catchAsync');
const AppError = require('../utils/appError');
const filterObj = require('../utils/filterObj');
const getPagination = require('../utils/pagination');
const { parseCsv } = require('../utils/csv');

/**
 * The Controller responsible for handling requests relating to promocodes
 * @module Controllers/promoCodeController
 */

// Fields a creator may set on a promo code (`uses` is managed by the server)
const PROMO_CODE_FIELDS = [
  'codeName',
  'limits',
  'percentage',
  'discountAmount',
  'discountOrPercentage',
];

const csvFilter = (req, file, cb) => {
  if (
    file.mimetype.includes('csv') ||
    file.mimetype === 'application/octet-stream' //for cross platform compatibility
  ) {
    cb(null, true);
  } else {
    cb(new AppError('Please upload only CSV file type.', 400), false);
  }
};

exports.uploadCSV = multer({
  storage: multer.memoryStorage(),
  fileFilter: csvFilter,
  // 5MB, one field (eventID) and one file
  limits: { fileSize: 5 * 10 ** 6, fields: 1, files: 1 },
});

/**
 * Finds the event a promo code request is for and checks the user created it.
 * Sends the error response itself and returns null when the request can't proceed.
 * @param {object} req
 * @param {object} res
 * @param {number} notOwnerStatus - Status code to use when the user isn't the creator.
 * @returns {Promise<object|null>} The event.
 */
const findOwnEvent = async (req, res, notOwnerStatus) => {
  const event = await Event.findById(req.body.eventID).catch(() => null);
  if (!event) {
    res.status(400).json({
      status: 'fail',
      message: 'No event found with this id ',
    });
    return null;
  }
  if (!event.isCreatedBy(req.user)) {
    res.status(notOwnerStatus).json({
      status: 'fail',
      message: 'You cannot access events that are not yours ',
    });
    return null;
  }
  return event;
};

/**
 * @function
 * @description - Called by creator to create a promocode for one of their events.
 * @param {object} req  -The request object
 * @param {object} res  -The response object
 * @returns {object} - Returns the response object
 */
exports.createPromoCode = catchAsync(async (req, res) => {
  const event = await findOwnEvent(req, res, 404);
  if (!event) return;

  await PromoCode.create({
    ...filterObj(req.body, ...PROMO_CODE_FIELDS),
    eventID: event._id,
  });

  res.status(200).json({
    status: 'success',
    message: 'PromoCode created Successfully.',
  });
});

/**
 * @function
 * @description - Called by creator to create promocodes in bulk from an uploaded CSV file (field `csvFile`).
 * The first row holds the field names. Either all the promocodes are created, or none are.
 * @param {object} req  -The request object
 * @param {object} res  -The response object
 * @returns {object} - Returns the response object
 */
exports.createPromoCodeCSV = catchAsync(async (req, res) => {
  const event = await findOwnEvent(req, res, 401);
  if (!event) return;

  if (!req.file) {
    return res.status(400).send('Please upload a CSV file!');
  }

  // No need to check the CSV format: misplaced data fails the model validation
  const { headers, rows } = parseCsv(req.file.buffer);
  const promoCodes = rows.map((row) => ({
    ...filterObj(
      Object.fromEntries(headers.map((header, i) => [header, row[i]])),
      ...PROMO_CODE_FIELDS
    ),
    eventID: event._id,
  }));

  const createdIDs = [];
  // Created one at a time so a failure can be rolled back
  // eslint-disable-next-line no-restricted-syntax
  for (const promoCode of promoCodes) {
    try {
      // eslint-disable-next-line no-await-in-loop
      const created = await PromoCode.create(promoCode);
      createdIDs.push(created._id);
    } catch (err) {
      // eslint-disable-next-line no-await-in-loop
      await PromoCode.deleteMany({ _id: { $in: createdIDs } });
      return res.status(400).json({
        status: 'fail',
        message: 'Error creating promocodes',
      });
    }
  }

  res.status(200).json({
    status: 'success',
    message: 'PromoCodes created Successfully.',
  });
});

/**
 * @function
 * @description - Called by creator to get a certain event's promocodes with pagination and limit
 * @param {object} req  -The request object
 * @param {object} res  -The response object
 * @returns {object} - Returns the response object
 */
exports.getEventPromocodes = catchAsync(async (req, res) => {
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

  const promocodes = await PromoCode.find({ eventID: eventId })
    .skip(skip)
    .limit(limit);

  return res.status(200).json({
    status: 'success',
    data: { promocodes },
  });
});
