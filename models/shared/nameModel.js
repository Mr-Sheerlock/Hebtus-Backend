const mongoose = require('mongoose');
const validator = require('validator');

// The isAlpha validator rejects leading and trailing white space,
// so no trimming middleware is needed.
const nameSchema = new mongoose.Schema({
  firstName: {
    type: String,
    required: [true, 'Please tell us your name!'],
    minlength: [1, 'First Name can not be less than 1 character.'],
    maxlength: [30, 'First Name can not be more than 30 characters long.'],
    validate: [validator.isAlpha, 'Names can only have characters in them.'],
  },
  lastName: {
    type: String,
    required: [true, 'Please tell us your name!'],
    minlength: [1, 'Last Name can not be less than 1 character.'],
    maxlength: [30, 'Last Name can not be more than 30 characters long.'],
    validate: [validator.isAlpha, 'Names can only have characters in them.'],
  },
});

module.exports = nameSchema;
