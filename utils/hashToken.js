const crypto = require('crypto');

/**
 * @function hashToken
 * @description Returns the SHA-256 hex digest of a value. Used for tokens and event passwords
 * so that only hashes are ever stored in the database.
 * @memberof module:Utils
 * @param {string} value
 * @returns {string}
 */
module.exports = (value) =>
  crypto.createHash('sha256').update(value).digest('hex');
