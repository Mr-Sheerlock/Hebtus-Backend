const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');

const authenticationRouter = require('./routes/authenticationRoute');
const eventRouter = require('./routes/eventRoute');
const creatorRouter = require('./routes/creatorRoute');
const passportRouter = require('./routes/passportRoute');
const bookingRouter = require('./routes/bookingRoute');
const promoCodeRouter = require('./routes/promoCodeRoute');
const notificationRouter = require('./routes/notificationRoute');
const ticketRouter = require('./routes/ticketRoute');
const globalErrorHandler = require('./controllers/errorController');
const AppError = require('./utils/appError');

const app = express();
app.enable('trust proxy');

app.use(cors());
app.use(helmet());

app.use(express.json());
app.use(cookieParser());

app.use('/api/v1/events', eventRouter);
app.use('/api/v1/oauth', passportRouter);
app.use('/api/v1/tickets', ticketRouter);
app.use('/api/v1/creators/events', creatorRouter);
app.use('/api/v1/bookings', bookingRouter);
app.use('/api/v1/promocodes', promoCodeRouter);
app.use('/api/v1/notifications', notificationRouter);
app.use('/api/v1', authenticationRouter);

app.all('*', (req, res, next) => {
  next(new AppError(`Can't find ${req.originalUrl} on this server!`, 404));
});

app.use(globalErrorHandler);

module.exports = app;
