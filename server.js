const dotenv = require('dotenv');

dotenv.config({ path: 'config.env' });

const mongoose = require('mongoose');

process.on('uncaughtException', (err) => {
  console.error('UNCAUGHT EXCEPTION! 💥 Shutting down...');
  console.error(err);
  process.exit(1);
});

// Loaded after the environment variables, which some modules read at load time
const app = require('./app');

const isDevelopment = process.env.NODE_ENV === 'development';
const DBstring = isDevelopment
  ? process.env.DATABASE_LOCAL
  : process.env.DATABASE_DEPLOY;

console.log(`Connecting to the ${isDevelopment ? 'local' : 'deployed'} DB`);
mongoose.connect(DBstring).then(() => {
  console.log('DB is connected successfully!');
});

const server = app.listen(process.env.PORT, () => {
  console.log(`App is running on port ${process.env.PORT}`);
});

process.on('unhandledRejection', (err) => {
  console.error('UNHANDLED REJECTION! 💥 Shutting down...');
  console.error(err);

  //shut down the server gracefully and then exit the process
  server.close(() => {
    process.exit(1);
  });
});

process.on('SIGTERM', () => {
  console.log('👋 SIGTERM RECEIVED. Shutting down gracefully');
  server.close(() => {
    console.log('💥 Process terminated!');
  });
});
