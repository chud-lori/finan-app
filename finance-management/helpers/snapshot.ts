import moment from 'moment-timezone';
import type { Types } from 'mongoose';
import Transaction from '../models/transaction.model';
import Snapshot from '../models/snapshot.model';
import logger from './logger';
import cache from './cache';
import { toCents } from './toCents';

export async function refreshSnapshot(userId: string | Types.ObjectId, yearMonth: string, tz = 'UTC') {
    try {
        const start = moment.tz(yearMonth, 'YYYY-MM', tz).startOf('month').toDate();
        const end   = moment.tz(yearMonth, 'YYYY-MM', tz).endOf('month').toDate();

        const txns = await Transaction.find({
            user: userId,
            time: { $gte: start, $lte: end },
        }).lean();

        let income = 0;
        let expense = 0;
        const catMap: Record<string, { total: number, count: number }> = {};

        txns.forEach(t => {
            if (t.type === 'income') income += t.amount;
            else                     expense += t.amount;

            if (t.type === 'expense') {
                if (!catMap[t.category]) catMap[t.category] = { total: 0, count: 0 };
                catMap[t.category].total += t.amount;
                catMap[t.category].count++;
            }
        });

        const byCategory = Object.entries(catMap)
            .map(([category, v]) => ({ category, total: toCents(v.total), count: v.count }))
            .sort((a, b) => b.total - a.total);

        await Snapshot.findOneAndUpdate(
            { user: userId, yearMonth },
            { $set: { income: toCents(income), expense: toCents(expense), txCount: txns.length, byCategory } },
            { upsert: true, returnDocument: 'after' }
        );
        // Anything read since the ledger write was cached from the old snapshot.
        cache.invalidateUser(userId);
    } catch (err: any) {
        // Never crash the caller — snapshots are advisory, not canonical
        logger.error(`Snapshot refresh failed for user=${userId} month=${yearMonth}: ${err.message}`);
    }
}

interface SnapshotDelta {
    incomeDelta?: number;
    expenseDelta?: number;
    category?: string | null;
    tz?: string;
}

// Additions only (countDelta >= 1); deletes and bulk ops must use refreshSnapshot.
export async function applySnapshotDelta(userId: string | Types.ObjectId, yearMonth: string, { incomeDelta = 0, expenseDelta = 0, category = null, tz = 'UTC' }: SnapshotDelta) {
    try {
        // Repeated $inc drifts below the cent, so each step rounds inside the one atomic update.
        const plus = (value: unknown, delta: number) => ({ $round: [{ $add: [{ $ifNull: [value, 0] }, delta] }, 2] });
        const rows = { $ifNull: ['$byCategory', []] };
        // $literal, because a category name can start with a dollar sign.
        const name = { $literal: category };
        const grown = { $map: { input: rows, as: 'row', in: { $cond: [
            { $eq: ['$$row.category', name] },
            { $mergeObjects: ['$$row', { total: plus('$$row.total', expenseDelta), count: { $add: [{ $ifNull: ['$$row.count', 0] }, 1] } }] },
            '$$row',
        ] } } };
        const added = { $concatArrays: [rows, [{ category: name, total: expenseDelta, count: 1 }]] };

        await Snapshot.updateOne({ user: userId, yearMonth }, [{ $set: {
            income: plus('$income', incomeDelta),
            expense: plus('$expense', expenseDelta),
            txCount: { $add: [{ $ifNull: ['$txCount', 0] }, 1] },
            byCategory: category && expenseDelta > 0
                ? { $cond: [{ $in: [name, { $map: { input: rows, in: '$$this.category' } }] }, grown, added] }
                : rows,
            createdAt: { $ifNull: ['$createdAt', '$$NOW'] },
        } }], { upsert: true, updatePipeline: true });
        cache.invalidateUser(userId);
    } catch (err: any) {
        logger.error(`Snapshot delta failed user=${userId} month=${yearMonth}: ${err.message}`);
        refreshSnapshot(userId, yearMonth, tz);
    }
}
