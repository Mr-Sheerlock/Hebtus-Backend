const cloudinary = require('cloudinary').v2;
const streamifier = require('streamifier');

cloudinary.config({
  cloud_name: process.env.CLOUD_NAME,
  api_key: process.env.CLOUD_KEY,
  api_secret: process.env.CLOUD_KEY_SECRET,
});

/**
 * @function uploadBuffer
 * @description Streams an in-memory file to Cloudinary.
 * @memberof module:Utils
 * @param {Buffer} buffer - File contents.
 * @param {object} options - Cloudinary upload options (e.g. `{ folder: 'events' }`).
 * @returns {Promise<object>} The Cloudinary upload result.
 */
const uploadBuffer = (buffer, options) =>
  new Promise((resolve, reject) => {
    const uploadStream = cloudinary.uploader.upload_stream(
      options,
      (error, result) => (error ? reject(error) : resolve(result))
    );
    streamifier.createReadStream(buffer).pipe(uploadStream);
  });

module.exports = { cloudinary, uploadBuffer };
