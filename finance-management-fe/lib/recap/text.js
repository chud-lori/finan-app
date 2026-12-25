// @ts-check
import { chapterById } from './chapters/index';
import { sayAnswer } from './chapters/standout';

/** @typedef {import('./types').Story} Story */

// The whole story in words, from the same sentences the player speaks. The question is already answered.
/** @param {Story} story */
export const storyAsText = (story) => {
  const [title, ...intro] = chapterById(story.chapters[0]).say(story);
  const sections = story.chapters.slice(1, -1).map((id) => {
    const { title: heading, say } = chapterById(id);
    return { id, title: heading, lines: id === 'standout' ? sayAnswer(story) : say(story) };
  });
  return { title: title.replace(/\.$/, ''), intro, sections };
};
