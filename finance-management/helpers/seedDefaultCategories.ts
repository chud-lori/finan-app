import fs from 'fs';
import path from 'path';
import type { Types } from 'mongoose';
import Category from '../models/category.model';
import logger from './logger';

const escapeRegex = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

interface DefaultCategory {
    name: string;
    type: string;
    isUtility: boolean;
    group: string | null;
}

type DefaultCategoryRow = string | { name: string, type?: string, isUtility?: boolean, group?: string | null };

// Idempotent — safe to call repeatedly, never overwrites a user's customisations.
const loadDefaultCategories = (): DefaultCategory[] => {
    const categoriesPath = path.join(__dirname, '../categories.json');
    // A row on disk is either a bare name or an object whose fields past `name` are optional.
    return JSON.parse(fs.readFileSync(categoriesPath, 'utf8')).categories.map((c: DefaultCategoryRow) =>
        typeof c === 'string'
            ? { name: c, type: 'expense', isUtility: false, group: null }
            : { name: c.name, type: c.type || 'expense', isUtility: !!c.isUtility, group: c.group || null }
    );
};

// Canonical list, not a fuzzy name match — the recurring detector loosens its amount gate for these.
export const DEFAULT_UTILITY_CATEGORY_NAMES = loadDefaultCategories()
    .filter(c => c.isUtility)
    .map(c => c.name.toLowerCase());

export const seedDefaultCategories = async (userId: string | Types.ObjectId): Promise<DefaultCategory[]> => {
    const categories = loadDefaultCategories();

    await Promise.all(categories.map(c => {
        // Group is seeded on insert only, or a re-seed would overwrite the user's own regrouping.
        const setOnInsert: { user: string | Types.ObjectId, name: string, group?: string, groupConfidence?: number } = { user: userId, name: c.name };
        if (c.group) {
            setOnInsert.group = c.group;
            setOnInsert.groupConfidence = 1;
        }
        return Category.findOneAndUpdate(
            { user: userId, name: { $regex: new RegExp(`^${escapeRegex(c.name)}$`, 'i') } },
            { $set: { type: c.type, isUtility: c.isUtility }, $setOnInsert: setOnInsert },
            { upsert: true }
        );
    }));

    logger.info(`Seeded ${categories.length} default categories for user ${userId}`);
    return categories;
};
