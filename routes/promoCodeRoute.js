/** Express router providing promo code related routes
 * @module Routers/promoCodeRouter
 * @requires express
 */
const express = require('express');
const authController = require('../controllers/authenticationController');
const promoCodeController = require('../controllers/promoCodeController');

const router = express.Router();

router.use(authController.protect);

router.post('/', promoCodeController.createPromoCode);
router.post(
  '/csv',
  promoCodeController.uploadCSV.single('csvFile'), // name of the file field expected from the client
  promoCodeController.createPromoCodeCSV
);

module.exports = router;
