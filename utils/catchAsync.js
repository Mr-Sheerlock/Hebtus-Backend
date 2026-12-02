/**
 * @function catchAsync
 * @description Wraps an async Express handler so rejected promises are forwarded to `next`.
 * @memberof module:Utils
 * @param {Function} fn - Async `(req, res, next)` handler.
 * @returns {Function} Express middleware that returns the handler's promise.
 */
module.exports = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);
