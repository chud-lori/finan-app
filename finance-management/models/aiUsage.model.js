const mongoose = require('mongoose');
const { Schema } = mongoose;

// One row per user and UTC day, plus one with no user for the whole app. Cloudflare resets its free amount at 00:00 UTC.
const AiUsageSchema = new Schema({
    user:      { type: Schema.Types.ObjectId, ref: 'User', default: null },
    day:       { type: String, required: true },
    requests:  { type: Number, default: 0 },
    // Failed tries are given back in `requests` but still count here.
    attempts:  { type: Number, default: 0 },
    neurons:   { type: Number, default: 0 },
    expiresAt: { type: Date, required: true, index: { expireAfterSeconds: 0 } },
});

AiUsageSchema.index({ user: 1, day: 1 }, { unique: true });

module.exports = mongoose.model('AiUsage', AiUsageSchema);
