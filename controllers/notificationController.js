const Notification = require('../models/notificationModel');
const catchAsync = require('../utils/catchAsync');

/**
 * The Controller responsible for dealing with notifications
 * @module Controllers/notificationController
 */

/**
@function
@description Returns the logged in user's oldest notification and deletes it, so the next polling request gets the next one.
@async
@name getNotification
@param {object} req - Express request object.
@param {object} res - Express response object.
@returns {object} - Returns the response object
*/
exports.getNotification = catchAsync(async (req, res) => {
  const notification = await Notification.findOneAndDelete(
    { attendeeID: req.user._id },
    { sort: { _id: 1 } }
  );
  if (!notification) {
    return res
      .status(404)
      .json({ status: 'fail', message: 'No notifications currently' });
  }

  res.status(200).json({
    status: 'success',
    data: { notification },
  });
});
