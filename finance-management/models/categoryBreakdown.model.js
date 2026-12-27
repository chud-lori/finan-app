const mongoose = require('mongoose');
const { Schema } = mongoose;

const KEEP_DAYS = 90;
const MAX_LABELS = 600;

// Which group each description in a category belongs to. No amounts: those are always read from the ledger.
const CategoryBreakdownSchema = new Schema({
    user:      { type: Schema.Types.ObjectId, ref: 'User', required: true },
    category:  { type: Schema.Types.ObjectId, ref: 'Category', required: true },
    status:    { type: String, enum: ['idle', 'pending', 'failed'], default: 'idle' },
    startedAt: { type: Date, default: null },
    labels:    [{ _id: false, key: { type: String, required: true }, group: { type: String, required: true } }],
    expiresAt: { type: Date, required: true, index: { expireAfterSeconds: 0 } },
});

CategoryBreakdownSchema.index({ user: 1, category: 1 }, { unique: true });

const CategoryBreakdown = mongoose.model('CategoryBreakdown', CategoryBreakdownSchema);
CategoryBreakdown.MAX_LABELS = MAX_LABELS;
CategoryBreakdown.nextExpiry = () => new Date(Date.now() + KEEP_DAYS * 24 * 60 * 60 * 1000);

module.exports = CategoryBreakdown;
