/**
 * @function getPagination
 * @description Reads `?page` and `?limit` from a query string.
 * @memberof module:Utils
 * @param {object} query - `req.query`
 * @param {number} defaultLimit - Page size used when `limit` is missing or invalid.
 * @returns {{ skip: number, limit: number }}
 */
module.exports = (query, defaultLimit) => {
  const page = query.page * 1 || 1;
  const limit = query.limit * 1 || defaultLimit;
  return { skip: (page - 1) * limit, limit };
};
