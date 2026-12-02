const Event = require('../models/eventModel');
const Ticket = require('../models/ticketModel');
const Booking = require('../models/bookingModel');
const PromoCode = require('../models/promoCodeModel');
const catchAsync = require('../utils/catchAsync');
const getPagination = require('../utils/pagination');
const { sendCsv } = require('../utils/csv');

/**
 * The Controller responsible for handling requests made by Creator to Manipulate Tickets and Events
 * @module Controllers/creatorController
 */

/**
 * @function
 * @description - Adds to each event whether it still has tickets on sale (`ticketsAvailable`: '1' or '0')
 * and the total revenue of its bookings (`totalprice`).
 * @param {object[]} events - Event documents.
 * @returns {Promise<object[]>} Plain event objects with the extra fields.
 */
const addSalesSummary = async (events) => {
  const eventIDs = events.map((event) => event._id);
  const [eventsWithAvailableTickets, revenues] = await Promise.all([
    Ticket.aggregate([
      {
        $match: {
          eventID: { $in: eventIDs },
          sellingEndTime: { $gt: new Date() },
          $expr: { $lt: ['$currentReservations', '$capacity'] },
        },
      },
      { $group: { _id: '$eventID' } },
    ]),
    Booking.aggregate([
      { $match: { eventID: { $in: eventIDs } } },
      {
        $group: {
          _id: '$eventID',
          totalprice: { $sum: { $multiply: ['$price', '$quantity'] } },
        },
      },
    ]),
  ]);

  const available = new Set(
    eventsWithAvailableTickets.map(({ _id }) => _id.toString())
  );
  const revenueByEvent = new Map(
    revenues.map(({ _id, totalprice }) => [_id.toString(), totalprice])
  );

  return events.map((event) => ({
    ...event.toObject(),
    ticketsAvailable: available.has(event.id) ? '1' : '0',
    totalprice: revenueByEvent.get(event.id) || 0,
  }));
};

/**
 * Sends all the creator's events as a CSV file.
 * @param {object} req
 * @param {object} res
 */
const sendEventsCsv = async (req, res) => {
  const events = await Event.find({ creatorID: req.user._id })
    .select(['-creatorID'])
    .sort({ startDate: 1 });

  const capacities = await Ticket.aggregate([
    { $match: { eventID: { $in: events.map((event) => event._id) } } },
    { $group: { _id: '$eventID', capacity: { $sum: '$capacity' } } },
  ]);
  const capacityByEvent = new Map(
    capacities.map(({ _id, capacity }) => [_id.toString(), capacity])
  );

  const headers = [
    'Event',
    'Date',
    'Status',
    'Tickets Sold',
    'Tickets Available',
  ];
  const rows = events.map((event) => {
    const capacity = capacityByEvent.get(event.id);
    return [
      event.name,
      event.startDate,
      event.draft ? 'draft' : 'live',
      event.ticketsSold,
      capacity === undefined ? '0' : capacity - event.ticketsSold,
    ];
  });

  return sendCsv(res, 'YourEvents.csv', headers, rows);
};

/**
 * @function
 * @description - Returns the creator's events for Manage Events, paginated and optionally filtered by `?time=past|future`.
 * With `?csv=true` all events are exported as CSV instead.
 * @param {object} req  -The request object
 * @param {object} res  -The response object
 * @returns {object} - Returns the response object
 */
exports.getEvents = catchAsync(async (req, res) => {
  await Event.makeDuePrivateEventsPublic();

  if (req.query.csv === 'true') return sendEventsCsv(req, res);

  const { skip, limit } = getPagination(req.query, 20);
  const filter = { creatorID: req.user._id };
  if (req.query.time === 'past') filter.endDate = { $lt: Date.now() };
  else if (req.query.time === 'future') filter.startDate = { $gt: Date.now() };

  const events = await Event.find(filter)
    .select(['-creatorID'])
    .skip(skip)
    .limit(limit)
    .sort({ startDate: 1 });

  return res.status(200).json({
    status: 'success',
    data: { events: await addSalesSummary(events) },
  });
});

/**
 * @description -Returns one of the creator's events by its id.
 * @param {object} req -the request object
 * @param {object} res -the response object
 * @returns {object} -returns the res object
 */
exports.getEvent = catchAsync(async (req, res) => {
  await Event.makeDuePrivateEventsPublic();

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
      message: 'You cannot access events that are not yours ',
    });
  }

  res.status(200).json({
    status: 'success',
    data: event,
  });
});

/**
 * @function
 * @description - Delete an Event and all its associated Tickets, Bookings and Promo Codes. Accessible Only by Creator.
 * @param {object} req  -The request object
 * @param {object} res  -The response object
 * @returns {object} - Returns the response object
 */
exports.deleteEvent = catchAsync(async (req, res) => {
  const event = await Event.findById(req.params.id);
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

  const ticketIDs = await Ticket.distinct('_id', { eventID: req.params.id });
  await Booking.deleteMany({ ticketID: { $in: ticketIDs } });
  await Ticket.deleteMany({ eventID: req.params.id });
  await PromoCode.deleteMany({ eventID: req.params.id });
  await Event.deleteOne({ _id: req.params.id });

  res.status(200).json({
    status: 'success',
    message: 'Event deleted successfully',
  });
});

/**
 * @function
 * @description -Returns all of an event's tickets for its creator (paginated), without the on-sale time restrictions applied to attendees.
 * @param {object} req  -The request object
 * @param {object} res  -The response object
 * @returns {object} - Returns the response object
 */
exports.getEventTicketsByCreator = catchAsync(async (req, res) => {
  const { skip, limit } = getPagination(req.query, 10);

  const event = await Event.findById(req.params.id);
  if (!event) {
    return res.status(404).json({
      status: 'fail',
      message: 'invalid event',
    });
  }
  if (!event.isCreatedBy(req.user)) {
    return res.status(404).json({
      status: 'fail',
      message: 'this ticket event is not associated with this creator',
    });
  }

  const tickets = await Ticket.find({ eventID: req.params.id })
    .skip(skip)
    .limit(limit);

  return res.status(200).json({
    status: 'success',
    data: { tickets },
  });
});
