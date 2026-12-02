/**
 * @function filterObj
 * @description Returns a shallow copy of `obj` containing only the allowed keys.
 * Used to whitelist user-editable fields from request bodies.
 * @memberof module:Utils
 * @param {object} obj
 * @param {...string} allowedFields
 * @returns {object}
 */
module.exports = (obj, ...allowedFields) =>
  Object.fromEntries(
    Object.entries(obj).filter(([key]) => allowedFields.includes(key))
  );
