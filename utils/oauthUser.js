const crypto = require('crypto');

/**
 * Helpers shared by the OAuth (Google / Facebook) sign in flows.
 * @module module:Utils
 */

/**
 * @function randomPassword
 * @description Users created through OAuth never log in with a password, but the user model requires one.
 * This generates an unguessable one.
 * @returns {string}
 */
exports.randomPassword = () => crypto.randomBytes(32).toString('hex');

/**
 * @function splitDisplayName
 * @description Splits a display name like "Jane Doe" into the user model's name object.
 * @param {string} [displayName='']
 * @returns {{ firstName: string, lastName: string }}
 */
exports.splitDisplayName = (displayName = '') => {
  const [firstName, lastName] = displayName.split(' ');
  return { firstName, lastName };
};
