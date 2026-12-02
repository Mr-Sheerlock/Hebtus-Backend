const multer = require('multer');
const Event = require('../models/eventModel');
const Ticket = require('../models/ticketModel');
const Booking = require('../models/bookingModel');
const catchAsync = require('../utils/catchAsync');
const AppError = require('../utils/appError');
const filterObj = require('../utils/filterObj');
const getPagination = require('../utils/pagination');
const { uploadBuffer } = require('../utils/cloudinary');

/**
 * The Controller responsible for handling event Requests
 * @module Controllers/eventController
 */

// Faculty of Engineering, Cairo University, as [longitude, latitude]
const DEFAULT_COORDINATES = [31.2107164, 30.0246686];
const SEARCH_RADIUS_METERS = 50 * 1000;
// Share of gross sales kept by the platform
const PLATFORM_FEE_RATE = 0.225;

// Fields that are never shown to the public
const PUBLIC_EVENT_PROJECTION = {
  creatorID: 0,
  ticketsSold: 0,
  password: 0,
  draft: 0,
  goPublicDate: 0,
};

// Accepts either an array (JSON bodies) or a comma-separated string (multipart forms)
const toList = (value) =>
  (Array.isArray(value) ? value : String(value).split(','))
    .map((item) => String(item).trim())
    .filter(Boolean);

//////////////////////////////// Multer ////////////////////////////////
const imageFilter = (req, file, callback) => {
  if (
    file.mimetype.startsWith('image') ||
    file.mimetype === 'application/octet-stream' //for cross platform compatibility
  ) {
    callback(null, true);
  } else {
    callback(
      new AppError('Not an image please upload only images', 400),
      false
    );
  }
};
const upload = multer({
  storage: multer.memoryStorage(),
  fileFilter: imageFilter,
});
exports.uploadEventPhoto = upload.single('image');
////////////////////////////////////////////////////////////////////////

/**
 * Builds a query for published, public events, newest first.
 * @param {object} filter - Extra conditions.
 * @param {{skip: number, limit: number}} pagination
 */
const findPublicEvents = (filter, { skip, limit }) =>
  Event.find({ privacy: false, draft: false, ...filter })
    .select(PUBLIC_EVENT_PROJECTION)
    .skip(skip)
    .limit(limit)
    .sort({ endDate: -1 });

const nearLocation = (coordinates) => ({
  $near: {
    $geometry: { type: 'Point', coordinates },
    $maxDistance: SEARCH_RADIUS_METERS,
  },
});

/**
 * Finds public events near a location that still have free tickets on sale.
 */
const findFreeEvents = (coordinates, { skip, limit }) => {
  const now = new Date();
  return Event.aggregate([
    // $geoNear must be the first stage
    {
      $geoNear: {
        near: { type: 'Point', coordinates },
        includeLocs: 'location',
        maxDistance: SEARCH_RADIUS_METERS,
        distanceField: 'distance',
        spherical: true,
      },
    },
    { $match: { privacy: false, draft: false } },
    // Attach the free tickets that are currently on sale and not sold out
    {
      $lookup: {
        from: 'tickets',
        localField: '_id',
        foreignField: 'eventID',
        as: 'tickets',
        pipeline: [
          {
            $match: {
              price: 0,
              sellingStartTime: { $lte: now },
              sellingEndTime: { $gte: now },
              $expr: { $lt: ['$currentReservations', '$capacity'] },
            },
          },
        ],
      },
    },
    { $match: { tickets: { $ne: [] } } },
    { $project: { ...PUBLIC_EVENT_PROJECTION, tickets: 0 } },
  ])
    .skip(skip)
    .limit(limit);
};

/**
 * @function
 * @description - Called by client to get all events in the main page or filter them according to Category and Time. The function also handles pagination and geoquery.
 * Only one filter is applied, in this order of priority: category, date range, free, online.
 * @param {object} req  -The request object
 * @param {object} res  -The response object
 * @returns {object} - Returns the response object
 */
exports.getEvents = catchAsync(async (req, res) => {
  await Event.makeDuePrivateEventsPublic();

  const pagination = getPagination(req.query, 20);
  const coordinates = req.query.location
    ? req.query.location.split(',').map(Number) // "longitude,latitude"
    : DEFAULT_COORDINATES;
  const { category, startDate, endDate, free, online } = req.query;

  let events;
  if (category) {
    events = await findPublicEvents(
      { category, location: nearLocation(coordinates) },
      pagination
    );
  } else if (startDate && endDate) {
    // Works with both ISO and UTC formats; other formats are not checked
    events = await findPublicEvents(
      {
        $or: [
          // The event starts or ends within the range
          { startDate: { $gte: startDate, $lte: endDate } },
          { endDate: { $gte: startDate, $lte: endDate } },
          // The range lies within the event's time limits
          { startDate: { $lte: startDate }, endDate: { $gte: endDate } },
        ],
        location: nearLocation(coordinates),
      },
      pagination
    );
  } else if (free) {
    events = await findFreeEvents(coordinates, pagination);
  } else if (online) {
    // Online events are exempt from the location restriction
    events = await findPublicEvents({ online: true }, pagination);
  } else {
    events = await findPublicEvents(
      { location: nearLocation(coordinates) },
      pagination
    );
  }

  return res.status(200).json({
    status: 'success',
    data: { events },
  });
});

/**
 * @function
 * @description -The Creator calls this function to create a new event. The event image (if any) is uploaded to Cloudinary and its URL is stored with the event.
 * @param {object} req -the request object
 * @param {object} res -the response object
 * @returns {object} -returns the res object
 */
exports.createEvent = catchAsync(async (req, res) => {
  const {
    name,
    startDate,
    endDate,
    locationName,
    category,
    privacy,
    password,
    tags,
    location,
  } = req.body;

  let imgURL = '';
  if (req.file) {
    const uploadResult = await uploadBuffer(req.file.buffer, {
      folder: 'events',
    });
    imgURL = uploadResult.secure_url;
  }

  try {
    const event = await Event.create({
      name,
      privacy,
      password,
      category,
      creatorID: req.user.id,
      img_url: imgURL,
      startDate,
      endDate,
      locationName,
      tags: tags ? toList(tags) : undefined,
      // "longitude,latitude"; the model applies a default when omitted
      location: location ? { coordinates: toList(location) } : undefined,
    });

    return res.status(200).json({
      status: 'success',
      data: { event },
    });
  } catch (err) {
    if (err.name !== 'ValidationError') throw err;
    return res.status(400).json({
      status: 'fail',
      message: err.message,
    });
  }
});

/**
 * @function
 * @description -Returns a published event by its id. Password-protected private events require getEventwithPassword instead.
 * @param {object} req -the request object
 * @param {object} res -the response object
 * @returns {object} -returns the res object
 */
exports.getEvent = catchAsync(async (req, res) => {
  await Event.makeDuePrivateEventsPublic();

  // These fields are not hidden in the find middleware because some
  // queries (e.g. the creator's) need them.
  const event = await Event.findById(req.params.id).select({
    creatorID: 0,
    ticketsSold: 0,
    draft: 0,
    goPublicDate: 0,
  });
  if (!event) {
    return res.status(404).json({
      status: 'fail',
      message: 'No such event found with id',
    });
  }
  if (event.privacy && event.password) {
    return res.status(401).json({
      status: 'Unauthorized',
      message: 'You must enter the event password',
    });
  }

  const { privacy, password, ...publicEvent } = event.toObject();
  return res.status(200).json({
    status: 'success',
    data: publicEvent,
  });
});

/**
 * @function
 * @description -Returns a password-protected event if the given password is correct.
 * @param {object} req -the request object
 * @param {object} res -the response object
 * @returns {object} -returns the res object
 */
exports.getEventwithPassword = catchAsync(async (req, res) => {
  if (!req.body.password) {
    return res.status(400).json({
      status: 'fail',
      message: 'Please provide the event password',
    });
  }

  const event = await Event.findById(req.params.id).select({
    creatorID: 0,
    ticketsSold: 0,
    privacy: 0,
    draft: 0,
    goPublicDate: 0,
  });
  if (!event) {
    return res.status(404).json({
      status: 'fail',
      message: 'No such event found with id',
    });
  }
  if (event.password !== Event.hashPassword(req.body.password)) {
    return res.status(404).json({
      status: 'fail',
      message: 'Invalid password',
    });
  }

  event.password = undefined;
  return res.status(200).json({
    status: 'success',
    data: event,
  });
});

/**
 * @description -Lets the event's creator edit a whitelisted set of fields. Publishing (draft: false) requires the event to have tickets, and a published event can't go back to being a draft.
 * @param {object} req -The request object
 * @param {object} res -The response object
 * @returns {object} -returns the response object
 */
exports.editEvent = catchAsync(async (req, res) => {
  const filteredBody = filterObj(
    req.body,
    'description',
    'tags',
    'privacy',
    'goPublicDate',
    'draft',
    'password'
  );
  const event = await Event.findById(req.params.id);
  if (!event) {
    return res.status(404).json({
      status: 'fail',
      message: 'No event found with this id ',
    });
  }
  if (!event.isCreatedBy(req.user)) {
    return res.status(404).json({
      status: 'fail',
      message: 'You cannot edit events that are not yours ',
    });
  }
  if (filteredBody.draft === false) {
    const hasTickets = await Ticket.exists({ eventID: req.params.id });
    if (!hasTickets) {
      return res.status(400).json({
        status: 'fail',
        message: 'You cannot publish an event if it has no tickets ',
      });
    }
  }
  // A published event can't be set back to being a draft
  if (event.draft === false) filteredBody.draft = false;

  event.set(filteredBody);
  await event.save();

  event.password = undefined;
  return res.status(200).json({
    status: 'success',
    data: event,
  });
});

/**
 * @function
 * @description -Returns the event's tickets (paginated) for its creator. With `?netsales=true` it also returns the gross and net sales over all the event's bookings.
 * @param {object} req  -The request object
 * @param {object} res  -The response object
 * @returns {object} - Returns the response object
 */
exports.getEventSales = catchAsync(async (req, res) => {
  const { skip, limit } = getPagination(req.query, 10);

  const event = await Event.findOne({
    _id: req.params.id,
    creatorID: req.user._id,
  });
  if (!event) {
    return res.status(404).json({
      status: 'fail',
      message: 'Invalid event or creator',
    });
  }

  const salesByType = await Ticket.find({ eventID: req.params.id })
    .skip(skip)
    .limit(limit);

  if (!req.query.netsales) {
    return res.status(200).json({
      status: 'success',
      data: { salesByType },
    });
  }

  const ticketIDs = await Ticket.distinct('_id', { eventID: req.params.id });
  if (!ticketIDs.length) {
    return res.status(404).json({
      status: 'fail',
      message: 'No tickets found for this event',
    });
  }

  const [sales] = await Booking.aggregate([
    { $match: { ticketID: { $in: ticketIDs } } },
    {
      $group: {
        _id: null,
        total: { $sum: { $multiply: ['$price', '$quantity'] } },
      },
    },
  ]);
  const totalGrossSales = sales ? sales.total : 0;

  return res.status(200).json({
    status: 'success',
    data: {
      totalGrossSales,
      totalNetSales: totalGrossSales * (1 - PLATFORM_FEE_RATE),
      salesByType,
    },
  });
});
