// Best-effort: any failure returns partial or empty results rather than throwing.
import type { Types } from 'mongoose';
import logger from './logger';
import Category from '../models/category.model';
import * as nativeMl from '../services/ml';
import { asWords } from '../services/ml/classifier';

export const classifyCategories = async (
    names: string[],
    userId: string | Types.ObjectId | null = null,
): Promise<Record<string, { group: string, confidence: number }>> => {
    if (!names || names.length === 0) return {};

    let overrides: Record<string, string> = {}; // lowercase name → group
    if (userId) {
        try {
            const overriddenCats = await Category.find({
                user: userId,
                groupOverridden: true,
                group: { $nin: ['other'] },
            }).select('name group').lean();
            overrides = Object.fromEntries(overriddenCats.map(c => [c.name.toLowerCase(), c.group]));
        } catch (err: any) {
            // Degrading to no overrides is deliberate; being invisible about it was not.
            logger.warn(`Category override lookup failed for user ${userId}: ${err.message}`);
        }
    }

    // User overrides win before the classifier runs: exact → whole phrase → shared token.
    const preClassified: Record<string, { group: string, confidence: number }> = {};
    const toClassify: string[] = [];

    for (const name of names) {
        const norm = name.toLowerCase().trim();

        if (overrides[norm]) {
            preClassified[name] = { group: overrides[norm], confidence: 1.0 };
            continue;
        }

        let matched = false;
        for (const [overrideName, overrideGroup] of Object.entries(overrides)) {
            const [a, b] = [asWords(norm), asWords(overrideName)];
            if (a.trim() && b.trim() && (a.includes(b) || b.includes(a))) {
                preClassified[name] = { group: overrideGroup, confidence: 0.85 };
                matched = true;
                break;
            }
        }
        if (matched) continue;

        const nameTokens = norm.split(/\s+/).filter(t => t.length > 2);
        if (nameTokens.length > 0) {
            for (const [overrideName, overrideGroup] of Object.entries(overrides)) {
                const overrideTokens = overrideName.split(/\s+/).filter(t => t.length > 2);
                if (nameTokens.some(t => overrideTokens.includes(t))) {
                    preClassified[name] = { group: overrideGroup, confidence: 0.75 };
                    matched = true;
                    break;
                }
            }
        }
        if (matched) continue;

        toClassify.push(name);
    }

    if (toClassify.length === 0) return preClassified;

    try {
        const results = nativeMl.classifyBatch(toClassify);
        const mlResults = Object.fromEntries(
            results.map(r => [r.category, { group: r.group, confidence: r.confidence }])
        );
        return { ...preClassified, ...mlResults };
    } catch (err: any) {
        logger.warn(`Category classifier failed: ${err.message}`);
        return preClassified;
    }
};
