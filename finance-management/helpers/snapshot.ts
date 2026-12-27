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
        await Snapshot.findOneAndUpdate(
            { user: userId, yearMonth },
            { $inc: { income: incomeDelta, expense: expenseDelta, txCount: 1 } },
            { upsert: true }
        );

        // Decide presence from the filter + `matchedCount`: `timestamps: true` makes `modifiedCount` always 1.
        if (category && expenseDelta > 0) {
            const catResult = await Snapshot.updateOne(
                { user: userId, yearMonth, 'byCategory.category': category },
                { $inc: { 'byCategory.$.total': expenseDelta, 'byCategory.$.count': 1 } }
            );
            // `$ne` guard keeps the push idempotent against a concurrent add of the same category.
            if (catResult.matchedCount === 0) {
                const pushResult = await Snapshot.updateOne(
                    { user: userId, yearMonth, 'byCategory.category': { $ne: category } },
                    { $push: { byCategory: { category, total: expenseDelta, count: 1 } } }
                );
                // Guard rejected the push — apply this delta on top of the winner's.
                if (pushResult.matchedCount === 0) {
                    await Snapshot.updateOne(
                        { user: userId, yearMonth, 'byCategory.category': category },
                        { $inc: { 'byCategory.$.total': expenseDelta, 'byCategory.$.count': 1 } }
                    );
                }
            }
        }
        cache.invalidateUser(userId);
    } catch (err: any) {
        logger.error(`Snapshot delta failed user=${userId} month=${yearMonth}: ${err.message}`);
        refreshSnapshot(userId, yearMonth, tz);
    }
}
