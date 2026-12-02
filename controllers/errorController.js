const AppError = require('../utils/appError');

/**
 * The Controller responsible for handling errors throughout the application both in development and production
 * @module Controllers/errorController
 */

// Usually caused by invalid ids in request parameters
const handleCastErrorDB = (err) =>
  new AppError(`Invalid ${err.path}: ${err.value}.`, 400);

const handleDuplicateFieldsDB = (err) => {
  const value = Object.values(err.keyValue || {}).join(', ');
  return new AppError(
    `Duplicate field value: ${value}. Please use another value!`,
    400
  );
};

const handleValidationErrorDB = (err) => {
  const errors = Object.values(err.errors).map((el) => el.message);
  return new AppError(`Invalid input data. ${errors.join('. ')}`, 400);
};

const handleJWTError = () =>
  new AppError('Invalid token. Please log in again!', 401);

const handleJWTExpiredError = () =>
  new AppError('Your token has expired! Please log in again.', 401);

/**
 * Converts known library errors (Mongoose, MongoDB, JWT, Multer) into operational AppErrors
 * so they get a meaningful status code and message.
 * @param {Error} err
 * @returns {Error}
 */
const normalizeError = (err) => {
  if (err.name === 'CastError') return handleCastErrorDB(err);
  if (err.code === 11000) return handleDuplicateFieldsDB(err);
  if (err.name === 'ValidationError') return handleValidationErrorDB(err);
  if (err.name === 'JsonWebTokenError') return handleJWTError();
  if (err.name === 'TokenExpiredError') return handleJWTExpiredError();
  // Upload limits exceeded (file too large, too many fields, ...)
  if (err.name === 'MulterError') return new AppError(err.message, 400);
  return err;
};

const sendErrorDev = (err, originalErr, res) => {
  res.status(err.statusCode).json({
    status: err.status,
    error: originalErr,
    message: err.message,
    stack: originalErr.stack,
  });
};

const sendErrorProd = (err, res) => {
  // Operational, trusted error: send the message to the client
  if (err.isOperational) {
    return res.status(err.statusCode).json({
      status: err.status,
      message: err.message,
    });
  }

  // Programming or other unknown error: don't leak error details
  console.error('ERROR', err);
  res.status(500).json({
    status: 'error',
    message: 'Something went very wrong!',
  });
};

/**
 * @function
 * @description - Global Error Handler. Stack traces and raw errors are only sent outside production.
 * @param {object} err  -The error
 * @param {object} req  -The request object
 * @param {object} res  -The response object
 * @param {object} next -The next object for express middleware
 * @returns {object} - Returns the response object
 */
module.exports = (err, req, res, next) => {
  // A response is already streaming: let Express close the connection
  if (res.headersSent) return next(err);

  const error = normalizeError(err);
  error.statusCode = error.statusCode || 500;
  error.status = error.status || 'error';

  if (process.env.NODE_ENV === 'production') {
    sendErrorProd(error, res);
  } else {
    sendErrorDev(error, err, res);
  }
};
