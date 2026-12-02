/** @module module:Utils */
const nodemailer = require('nodemailer');
const sgMail = require('@sendgrid/mail');

const DEVELOPMENT_SENDER = 'Hebtus Support <hello@hebtus.io>';

/**
 * @function sendEmail
 * @description Sends an email through Nodemailer in development and SendGrid in production.
 * No email is sent in any other environment (e.g. when running tests).
 * @param {object} options
 * @param {string} options.email - Recipient address.
 * @param {string} options.subject - Email subject.
 * @param {string} [options.message] - Plain-text body.
 * @param {string} [options.html] - HTML body.
 */
const sendEmail = async ({ email, subject, message, html }) => {
  const content = { to: email, subject };
  if (message !== undefined) content.text = message;
  if (html !== undefined) content.html = html;

  if (process.env.NODE_ENV === 'development') {
    const transporter = nodemailer.createTransport({
      host: process.env.EMAIL_HOST,
      port: process.env.EMAIL_PORT,
      auth: {
        user: process.env.EMAIL_USERNAME,
        pass: process.env.EMAIL_PASSWORD,
      },
    });
    await transporter.sendMail({ from: DEVELOPMENT_SENDER, ...content });
  } else if (process.env.NODE_ENV === 'production') {
    sgMail.setApiKey(process.env.SENDGRID_API_KEY);
    await sgMail.send({
      from: process.env.SENDGRID_VERIFIED_EMAIL,
      ...content,
    });
  }
};

module.exports = sendEmail;
