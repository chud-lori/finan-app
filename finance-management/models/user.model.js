const mongoose = require('mongoose');
const { Schema } = mongoose;

const UserSchema = new Schema({
    name: {
        type: String, 
        required: true, 
        maxlength: 100
    },
    username: {
        type: String,
        required: true,
        unique: true,
        maxlength: 100
    },
    email: {
        type: String, 
        required: true, 
        unique: true,
        // Covers the Google write path and the query filters, which Mongoose runs setters on too.
        lowercase: true,
        trim: true
    },
    password: {
        type: String
        // not required — Google OAuth users have no password
    },
    googleId: {
        type: String,
        sparse: true, // allows multiple null values while keeping uniqueness for non-null
        unique: true,
    },
    lastLoginAt: { type: Date },
    lastActivityAt: { type: Date },
    lastActivityType: { type: String },
    tokenVersion: { type: Number, default: 0 },
    emailVerified: { type: Boolean, default: true }, // true = backward compat; new password accounts set false explicitly
    streakDays:    { type: Number, default: 0 },    // current consecutive days with a logged transaction
    streakLastDate: { type: String, default: null }, // "YYYY-MM-DD" of last day a transaction was logged
    longestStreak: { type: Number, default: 0 },    // all-time best streak
    aiUnlimited: { type: Boolean, default: false }, // no daily AI limit; set by hand in the database only
}, {
    timestamps: { 
        currentTime: () => {
            const now = new Date();
            const offset = now.getTimezoneOffset();
            return new Date(now - (offset * 60000));
            }
     } 
    });

const User = mongoose.model("User", UserSchema);

module.exports = User;