const mongoose = require('mongoose');
const { Schema } = mongoose;

const GoalSchema = new Schema({
    user:{
        type: Schema.Types.ObjectId,
        ref: "User",
    },
    description: {
        type: String,
        required: true
    },
    achieve: {
        type: Number, 
        enum: [1, 0], // 1: achieved, 0: not yet 
        default: 0
    },
    price: {
        type: Number,
        required: true
    },
    savedAmount: {
        type: Number,
        default: 0,
        min: 0,
    },
    // 'emergency' is what suppresses the emergency-fund nudge — never match on the goal's name instead
    kind: {
        type: String,
        enum: ['general', 'emergency'],
        default: 'general',
    }
}, {
    timestamps: { 
        currentTime: () => {
            const now = new Date();
            const offset = now.getTimezoneOffset();
            return new Date(now - (offset * 60000));
            }
     } });

// Every read is scoped to the owner and sorted this way (goal.js:49, gamification.js:111),
// so the one index covers the filter and the sort.
GoalSchema.index({ user: 1, achieve: 1, createdAt: -1 });

const Goal = mongoose.model("Goal", GoalSchema);

module.exports = Goal;