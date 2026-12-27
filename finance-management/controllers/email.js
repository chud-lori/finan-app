const Preference = require('../models/preference.model');
const User = require('../models/user.model');
const { readUnsubscribeToken } = require('../helpers/unsubscribeToken');
const { BaseResponseDTO } = require('../dtos/base.dto');
const { fail } = require('../helpers/requestErrors');

// Works without a login, because mail apps call it for the person who pressed their unsubscribe button.
const unsubscribe = async (req, res) => {
    try {
        const userId = readUnsubscribeToken(req.query.token);
        if (!userId) return res.status(400).json(BaseResponseDTO.error('This unsubscribe link is not valid'));
        if (await User.exists({ _id: userId })) {
            await Preference.updateOne({ user: userId }, { $set: { announcementEmails: false } }, { upsert: true });
        }
        return res.json(BaseResponseDTO.success('Unsubscribed'));
    } catch (error) {
        return fail(res, error, 'Failed to unsubscribe');
    }
};

module.exports = { unsubscribe };
