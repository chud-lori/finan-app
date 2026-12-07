const mongoose = require('mongoose');
const { Schema } = mongoose;

const TransactionSchema = new Schema({
    user: {
        type: Schema.Types.ObjectId,
        ref: "User",
    },
    description: {
        type: String,
        required: true,
        maxlength: 500
    },
    category: {
        type: String,
        required: true,
        maxlength: 100
    },
    amount: {
        type: Number,
        required: true
    },
    currency: {
        type: String,
        required: true,
    },
    type: {
        type: String,
        enum: ['income', 'expense'],
        default: 'expense'
    },
    time: {
        type: Date,
        required: true
    },
    transaction_timezone: {
        type: String,
        required: true
    },
    // Optional second axis over the permanent category: null on every pre-existing row.
    project: {
        type: Schema.Types.ObjectId,
        ref: 'Project',
        default: null,
        index: true
    }
}, {
    timestamps: true
 });

TransactionSchema.index({ user: 1, time: -1 });
TransactionSchema.index({ user: 1, type: 1, time: -1 });

const Transaction = mongoose.model("Transaction", TransactionSchema);

module.exports = Transaction;