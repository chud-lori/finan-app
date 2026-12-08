import type { Types } from 'mongoose';
import InsightDismissal from '../models/insightDismissal.model';

export const getDismissedSubjects = async (userId: string | Types.ObjectId, kind: string): Promise<Set<string>> => {
    const rows = await InsightDismissal
        .find({ user: userId, kind, expiresAt: { $gt: new Date() } })
        .select('subject')
        // Mongoose's inferred model type drops statics, so the cap is read through a cast.
        .limit((InsightDismissal as any).MAX_DISMISSALS_PER_USER)
        .lean();
    return new Set(rows.map(r => (r.subject || '').toLowerCase()));
};
