import type { Types } from 'mongoose';
import Budget from '../models/budget.model';
import Preference from '../models/preference.model';

// A month with no Budget doc of its own inherits Preference.monthlyBudget, which is what
// setBudget writes when the caller ticks "set as default for future months".
export const resolveMonthlyBudget = async (userId: string | Types.ObjectId, yearMonth?: string): Promise<number> => {
    const [budgetDoc, prefs] = await Promise.all([
        yearMonth
            ? Budget.findOne({ user: userId, yearMonth }).select('amount').lean()
            : Promise.resolve(null),
        Preference.findOne({ user: userId }).select('monthlyBudget').lean(),
    ]);
    return budgetDoc?.amount ?? prefs?.monthlyBudget ?? 0;
};
