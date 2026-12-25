const mongoose = require('mongoose');
const { Schema } = mongoose;

const BalanceSchema = new Schema({
    user:{
        type: Schema.Types.ObjectId,
        ref: "User",
    },
    amount: {
        type: Number, 
        required: true
    },
    // Money held before the first recorded transaction. Never income.
    starting: {
        type: Number,
        default: 0
    }
}, { 
    timestamps: { 
        currentTime: () => {
            const now = new Date();
            const offset = now.getTimezoneOffset();
            return new Date(now - (offset * 60000));
            }
     } });

// Not unique: one row per user is the intent, but a duplicate acquired before this
// index existed would make the index build fail on startup.
BalanceSchema.index({ user: 1 });

const Balance = mongoose.model("Balance", BalanceSchema);

module.exports = Balance;