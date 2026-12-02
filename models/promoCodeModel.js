const mongoose = require('mongoose');

const MAX_LIMIT = 10000000;

const promoCodeSchema = new mongoose.Schema({
  codeName: {
    type: String,
    required: [true, 'Please provide a code name'],
    minlength: [1, 'Code name can not be less than 1 character.'],
    maxlength: [30, 'Code name can not be more than 30 characters long.'],
  },
  // Maximum number of times the code can be used
  limits: {
    type: Number,
    required: [true, 'Please specify the promocode limits'],
    min: [1, 'Minimum limit cannot be less than 1'],
    max: [MAX_LIMIT, 'Maximum Conceivable capacity reached'],
    default: 1,
  },
  percentage: {
    type: Number,
    min: [0, 'Minimum percentage cannot be less than 0'],
    max: [100, 'Maximum percentage cannot be more than 100'],
  },
  discountAmount: {
    type: Number,
    min: [0, 'Minimum Discount Amount cannot be less than 0'],
  },
  // The number of times the code has actually been used
  uses: {
    type: Number,
    min: [0, 'Minimum uses cannot be less than 0'],
    max: [MAX_LIMIT, 'Maximum Conceivable capacity reached'],
    default: 0,
  },
  // true: fixed discount amount, false: percentage
  discountOrPercentage: {
    required: [true, 'You must define is the promoCode discount or percentage'],
    type: Boolean,
  },
  eventID: {
    type: mongoose.Schema.ObjectId,
    ref: 'Event',
    required: [true, 'PromoCode must belong to an event.'],
  },
});

// Runs before save() and create(): makes sure the discount matches its type
// and that the code is never used more than its limit.
promoCodeSchema.pre('save', function (next) {
  if (!this.percentage && !this.discountAmount)
    return next(
      new Error('At least one of percentage or discountAmount should be given')
    );
  if (this.discountOrPercentage === true && !this.discountAmount)
    return next(
      new Error(
        'Discount amount is required in case of discountOrPercentage =1 '
      )
    );
  if (this.discountOrPercentage === false && !this.percentage)
    return next(
      new Error('Percentage is required in case of discountOrPercentage =0 ')
    );
  if (this.uses > this.limits)
    return next(new Error('Uses cannot be bigger than limit!'));
  next();
});

promoCodeSchema.pre(/^find/, function (next) {
  this.select({
    __v: 0,
  });
  next();
});

promoCodeSchema.index({ codeName: 1, eventID: 1 }, { unique: true });

const PromoCode = mongoose.model('PromoCode', promoCodeSchema);

module.exports = PromoCode;
