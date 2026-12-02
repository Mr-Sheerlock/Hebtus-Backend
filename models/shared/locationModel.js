const mongoose = require('mongoose');

const arraySize = (val) => val.length === 2;

// GeoJSON point. Coordinates are [longitude, latitude]
// (the reverse of the order Google Maps displays):
// longitude must be between -180 and 180, latitude between -90 and 90.
const locationSchema = new mongoose.Schema({
  type: {
    type: String,
    default: 'Point',
    enum: {
      values: ['Point'],
      message: '{VALUE} is not supported for location type',
    },
  },
  coordinates: {
    type: [Number],
    default: [31.2107164, 30.0246686], // Faculty of Engineering, Cairo University
    validate: [arraySize, 'Coordinates must be exactly 2'],
  },
});

module.exports = locationSchema;
