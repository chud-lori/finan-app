import type { Types } from 'mongoose';
import Category from '../models/category.model';

// Savings outflow is logged as an expense but is retained, not spent — callers exclude it from spend totals, savings rate and anomaly baselines.
export const getSavingsCategoryNames = async (userId: string | Types.ObjectId): Promise<Set<string>> => {
    const cats = await Category.find({ user: userId, group: 'savings' })
        .select('name')
        .lean();
    return new Set(cats.map(c => (c.name || '').toLowerCase()));
};
