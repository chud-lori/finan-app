const mongoose = require('mongoose');
const { Schema } = mongoose;

// A project spans categories and has a start and an end: the one shape the category/group taxonomy cannot express.
const ProjectSchema = new Schema({
    user: {
        type: Schema.Types.ObjectId,
        ref: 'User',
        required: true,
        index: true,
    },
    name: {
        type: String,
        required: true,
        trim: true,
        maxlength: 100,
    },
    budget: {
        type: Number,
        default: 0, // 0 means no budget, so "remaining" stays absent rather than reading as fully spent
        min: 0,
    },
    startDate: {
        type: String, // 'YYYY-MM-DD', a calendar boundary the user chose, not an instant
        required: true,
    },
    endDate: {
        type: String,
        default: null,
    },
    closed: {
        type: Boolean,
        default: false,
    },
}, { timestamps: true });

ProjectSchema.index({ user: 1, name: 1 }, { unique: true });
ProjectSchema.index({ user: 1, closed: 1, startDate: -1 });

module.exports = mongoose.model('Project', ProjectSchema);
