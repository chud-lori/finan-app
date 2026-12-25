// @ts-check
import { closing } from './closing';
import { goals } from './goals';
import { label } from './label';
import { lastYear } from './lastYear';
import { opening } from './opening';
import { projects } from './projects';
import { spending } from './spending';
import { standout } from './standout';
import { worth } from './worth';

/** @type {import('../types').Chapter[]} */
export const CHAPTERS = [opening, spending, standout, projects, worth, goals, lastYear, label, closing];

const byId = new Map(CHAPTERS.map(chapter => [chapter.id, chapter]));

/** @param {string} id */
export const chapterById = (id) => /** @type {import('../types').Chapter} */ (byId.get(id));

/** Seconds a chapter lasts. One bar is two seconds. @param {string} id */
export const lengthOf = (id) => chapterById(id).bars.length * 2;
