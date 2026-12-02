const jwt = require('jsonwebtoken');
const { promisify } = require('util');
const validator = require('validator');
const User = require('../models/userModel');
const catchAsync = require('../utils/catchAsync');
const AppError = require('../utils/appError');
const sendEmail = require('../utils/email');
const hashToken = require('../utils/hashToken');
const EmailConfirm = require('../models/emailConfirmModel');
const PasswordReset = require('../models/passwordResetModel');

/**
 * The Controller responsible for handling authentication Requests
 * @module Controllers/authenticationController
 */

/**
 * @description - Creates a JWT for the given user id.
 * @param {string} id
 * @returns {string} JWT
 */
const signToken = (id) =>
  jwt.sign({ id }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN,
  });

/**
 * @description - Signs a JWT for the user and attaches it to `res.token`.
 * @param {object} user
 * @param {object} res
 */
exports.createToken = (user, res) => {
  res.token = signToken(user._id);
};

/**
 * @description - Signs a JWT for the user and sends it in a standard success response.
 * @param {object} user
 * @param {number} statusCode
 * @param {object} res
 */
exports.createSendToken = (user, statusCode, res) => {
  exports.createToken(user, res);

  // Remove password from output
  user.password = undefined;

  res.status(statusCode).json({
    status: 'success',
    token: res.token,
    data: {
      user,
    },
  });
};

/**
 * @description - Verifies a JWT and returns the user it belongs to.
 * @param {string} token
 * @returns {Promise<object>} The user document.
 * @throws {AppError} 401 if the token is invalid, the user no longer exists, or changed their password after the token was issued.
 */
exports.getUserFromToken = async (token) => {
  let decoded;
  try {
    decoded = await promisify(jwt.verify)(token, process.env.JWT_SECRET);
  } catch (err) {
    throw new AppError('Could not decode token.', 401);
  }

  const currentUser = await User.findById(decoded.id);
  if (!currentUser) {
    throw new AppError(
      'The user belonging to this token does no longer exist.',
      401
    );
  }

  if (currentUser.changedPasswordAfter(decoded.iat)) {
    throw new AppError(
      'User recently changed password! Please log in again.',
      401
    );
  }

  return currentUser;
};

/**
 * @description - Reads the JWT from, in order of priority, a `token` header,
 * a `token` body field or the `Authorization: Bearer` header.
 * @param {object} req
 * @returns {string|undefined}
 */
const getRequestToken = (req) => {
  if (req.headers.token) return req.headers.token;
  if (req.body && req.body.token) return req.body.token;
  const { authorization } = req.headers;
  if (authorization && authorization.startsWith('Bearer')) {
    return authorization.split(' ')[1];
  }
};

/**
 * @description - Only lets authenticated users through and attaches them to `req.user`.
 * @param {object} req  -The request object
 * @param {object} res  -The response object
 * @param {object} next -The next object for express middleware
 */
exports.protect = catchAsync(async (req, res, next) => {
  const token = getRequestToken(req);
  if (!token) {
    return next(
      new AppError('You are not logged in! Please log in to get access.', 401)
    );
  }

  req.user = await exports.getUserFromToken(token);
  next();
});

/**
 * @description - Creates an email confirmation token and sends it to the user.
 * If the email can't be sent, the user and their token are removed so they can sign up again.
 * @param {object} user -The user document
 * @param {object} req  -The request object
 * @param {object} res  -The response object
 * @param {object} next -The next object for express middleware
 */
const sendConfirmationEmail = async (user, req, res, next) => {
  const confirmToken = await EmailConfirm.createEmailConfirmToken(user._id);
  const confirmURL =
    process.env.NODE_ENV === 'production'
      ? `${process.env.BACKEND_URL}/signup-confirm/${confirmToken}`
      : `${req.protocol}://${req.get(
          'host'
        )}/api/v1/signup-confirm/${confirmToken}`;
  const message = `Thank you for signing up! To complete creating your account please verify your email address: ${confirmURL}\n`;

  try {
    await sendEmail({
      email: user.email,
      subject: 'Verify your Hebtus Account',
      message,
    });
  } catch (err) {
    await EmailConfirm.findOneAndDelete({ userID: user._id });
    await User.findByIdAndDelete(user._id);
    return next(
      new AppError(
        'There was an error sending the email. Try again later!',
        500
      )
    );
  }

  res.status(200).json({
    status: 'success',
    message: 'Check your email for confirmation!',
  });
};

/**
 * @function
 * @description  Handles the Sign up request.
 * @async
 * @name signup
 * @param {object} req - The request object
 * @param {object} res - The response object
 * @param {object} next - The next object for express middleware
 * @returns {object} - Returns the response object
 */
exports.signup = catchAsync(async (req, res, next) => {
  const existingUser = await User.findOne({ email: req.body.email });
  if (existingUser) {
    const emailConfirm = await EmailConfirm.findOne({
      userID: existingUser._id,
    });
    if (emailConfirm) {
      return res.status(400).json({
        status: 'fail',
        message: 'Email confirmation already sent!',
      });
    }
    // Already confirmed: just log them in
    if (existingUser.accountConfirmation) return exports.login(req, res, next);
    // The confirmation token expired and was removed: send a new one
    return sendConfirmationEmail(existingUser, req, res, next);
  }

  const { name, email, password, confirmPassword } = req.body;
  if (!password || !email || !name || !name.firstName || !name.lastName) {
    return res.status(400).json({
      status: 'fail',
      message: 'Please Enter password and email and name!',
    });
  }
  if (password !== confirmPassword) {
    return res.status(400).json({
      status: 'fail',
      message: 'Password and confirm Passwords do not match!',
    });
  }

  // passwordChangedAt is set by the user model's pre-save hook
  const user = await User.create({ name, email, password });
  await sendConfirmationEmail(user, req, res, next);
});

/**
 * @function
 * @description - Confirms the user's email and redirects them to the login page.
 * @param {object} req  -The request object
 * @param {object} res  -The response object
 * @param {object} next -The next object for express middleware
 * @returns {object} - Returns the response object
 */
exports.confirmEmail = catchAsync(async (req, res, next) => {
  const emailConfirmationDoc = await EmailConfirm.findOne({
    confirmationToken: hashToken(req.params.confirmationToken),
    confirmationTokenExpiry: { $gt: Date.now() },
  });
  if (!emailConfirmationDoc) {
    return next(new AppError('Token is invalid or has expired', 400));
  }

  await User.updateOne(
    { _id: emailConfirmationDoc.userID },
    { accountConfirmation: true }
  );
  await EmailConfirm.deleteOne({ _id: emailConfirmationDoc._id });

  res.redirect(`${process.env.FRONTEND_URL}/login#`);
});

/**
 * @function
 * @description - Handles Login request.
 * @param {object} req  -The request object
 * @param {object} res  -The response object
 * @param {object} next -The next object for express middleware
 * @returns {object} - Returns the response object
 */
exports.login = catchAsync(async (req, res, next) => {
  const { email, password } = req.body;
  if (!email || !password) {
    return res.status(401).json({
      status: 'fail',
      message: 'Please provide email and password!',
    });
  }

  const user = await User.findOne({ email }).select('+password');
  if (!user || !(await user.correctPassword(password, user.password))) {
    return res.status(401).json({
      status: 'fail',
      message: 'Incorrect email or password!',
    });
  }
  if (!user.accountConfirmation) {
    return res.status(401).json({
      status: 'fail',
      message: 'User not confirmed, please confirm the user through email!',
    });
  }

  exports.createSendToken(user, 200, res);
});

/**
 * @function
 * @description - Handles the logout logic. JWTs are stateless, so the client simply discards its token.
 * @param {object} req  -The request object
 * @param {object} res  -The response object
 * @returns {object} - Returns the response object
 */
exports.logout = (req, res) => {
  res
    .status(200)
    .json({ status: 'success', message: 'Successfully logged out' });
};

/**
@function
@description Send a password reset token to the user's email address.
@async
@name forgotPassword
@param {object} req - Express request object.
@param {object} res - Express response object.
@param {function} next - Express next middleware function.
@throws {AppError} If there is an error sending the reset email.
@returns {Promise<void>} Sends a JSON response with a success or failure message.
*/
exports.forgotPassword = catchAsync(async (req, res, next) => {
  const { email } = req.body;
  if (!(email && validator.isEmail(email))) {
    return res.status(400).json({
      status: 'fail',
      message: 'Please provide a valid email address',
    });
  }
  const user = await User.findOne({ email });
  if (!user) {
    return res.status(404).json({
      status: 'fail',
      message: 'There is no user with this email address',
    });
  }

  const resetToken = await PasswordReset.createResetPasswordToken(user._id);
  const resetURL =
    process.env.NODE_ENV === 'development'
      ? `${req.protocol}://${req.get(
          'host'
        )}/api/v1/resetpassword/${resetToken}`
      : `${process.env.FRONTEND_URL}/reset-password/${resetToken}`;
  const message = `Forgot your password? Submit a PATCH request with your new password and passwordConfirm to: ${resetURL} \nIf you didn't forget your password, please ignore this email!`;

  try {
    await sendEmail({
      email: user.email,
      subject: 'Your password reset token (valid for 10 min)',
      message,
    });
  } catch (err) {
    await PasswordReset.deleteOne({ userID: user._id });
    return next(
      new AppError(
        'There was an error sending the email. Try again later!',
        500
      )
    );
  }

  res.status(200).json({
    status: 'success',
    message: 'Token sent to email!',
  });
});

/**
 * @description Reset the user's password.
 * @function
 * @async
 * @param {object} req - Express request object.
 * @param {object} res - Express response object.
 * @returns {Promise<void>} - Promise that resolves once the password reset is complete.
 */
exports.resetPassword = catchAsync(async (req, res) => {
  const invalidToken = () =>
    res.status(400).json({
      status: 'fail',
      message: 'Token is invalid',
    });

  if (!req.body.resetToken) return invalidToken();

  const passwordResetDoc = await PasswordReset.findOne({
    passwordResetToken: hashToken(req.body.resetToken),
    passwordResetTokenExpiry: { $gt: Date.now() },
  });
  if (!passwordResetDoc) return invalidToken();

  const user = await User.findById(passwordResetDoc.userID);
  if (!user) return invalidToken();

  if (req.body.password !== req.body.confirmPassword) {
    return res.status(400).json({
      status: 'fail',
      message: 'confirm password doesnt match',
    });
  }

  // passwordChangedAt is updated by the user model's pre-save hook
  user.password = req.body.password;
  await user.save();
  await PasswordReset.deleteOne({ _id: passwordResetDoc._id });

  exports.createSendToken(user, 200, res);
});

/**
 * @function
 * @description - Updates the current user's password.
 * @param {object} req  -The request object
 * @param {object} res  -The response object
 * @param {object} next -The next object for express middleware
 * @returns {Object} userObject
 */
exports.updatePassword = catchAsync(async (req, res, next) => {
  const user = await User.findById(req.user._id).select('+password');
  if (!user) return next(new AppError('Invalid User', 400));

  if (req.body.password !== req.body.confirmPassword) {
    return next(new AppError('confirm password doesnt match', 401));
  }
  if (!(await user.correctPassword(req.body.passwordCurrent, user.password))) {
    return next(new AppError('Your current password is wrong.', 401));
  }

  // Must use save() (not findByIdAndUpdate) so the password gets hashed
  user.password = req.body.password;
  await user.save();

  res.status(200).json({
    status: 'success',
    message: 'password updated successfully',
  });
});
