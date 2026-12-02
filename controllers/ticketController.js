const Ticket = require('../models/ticketModel');
const Event = require('../models/eventModel');
const catchAsync = require('../utils/catchAsync');
const AppError = require('../utils/appError');
const filterObj = require('../utils/filterObj');
const getPagination = require('../utils/pagination');

/**
 * The Controller responsible for dealing with tickets
 * @module Controllers/ticketController
 */

/**
 * @function
 * @description -Creates a new ticket type for an event (given by `eventID` in the body). Accessible only by the event's creator.
 * @param {object} req  -The request object
 * @param {object} res  -The response object
 * @param {object} next -The next object for express middleware
 * @returns {object} - Returns the response object
 */
exports.createTicket = catchAsync(async (req, res, next) => {
  const event = await Event.findById(req.body.eventID);
  if (!event) return next(new AppError('No event found with this id', 404));
  if (!event.isCreatedBy(req.user)) {
    return res.status(401).json({
      status: 'fail',
      message: 'You cannot access events that are not yours ',
    });
  }

  await Ticket.create(
    filterObj(
      req.body,
      'name',
      'eventID',
      'type',
      'price',
      'capacity',
      'sellingStartTime',
      'sellingEndTime'
    )
  );

  res.status(200).json({
    status: 'success',
    message: 'ticket created successfully',
  });
});

/**
 * @function
 * @description -Returns the event's tickets that are currently on sale and not sold out.
 * @param {object} req  -The request object
 * @param {object} res  -The response object
 * @returns {object} - Returns the response object
 */
exports.getEventTickets = catchAsync(async (req, res) => {
  const { skip, limit } = getPagination(req.query, 20);
  const eventId = req.params.id;

  if (!(await Event.exists({ _id: eventId }))) {
    return res.status(404).json({ status: 'fail', message: 'invalid eventID' });
  }

  const now = Date.now();
  const tickets = await Ticket.find({
    eventID: eventId,
    sellingStartTime: { $lte: now },
    sellingEndTime: { $gt: now },
    $expr: { $lt: ['$currentReservations', '$capacity'] },
  })
    .skip(skip)
    .limit(limit);

  res.status(200).json({
    status: 'success',
    data: { tickets },
  });
});

/**
@function
@description Edits a ticket. Accessible only by the creator of the ticket's event.
@async
@param {object} req - Express request object.
@param {object} res - Express response object.
*/
exports.editTicket = catchAsync(async (req, res) => {
  const filteredBody = filterObj(
    req.body,
    'capacity',
    'currentReservations',
    'sellingEndTime',
    'sellingStartTime',
    'name',
    'price',
    'type'
  );

  const ticket = await Ticket.findById(req.params.id);
  if (!ticket) {
    return res.status(404).json({
      status: 'fail',
      message: "Couldn't find ticket with this id",
    });
  }

  const event = await Event.findById(ticket.eventID);
  if (!event || !event.isCreatedBy(req.user)) {
    return res.status(401).json({
      status: 'fail',
      message: 'You are not authorized to edit this ticket',
    });
  }

  ticket.set(filteredBody);
  await ticket.save();

  res.status(200).json({
    status: 'success',
    data: { ticket },
  });
});
