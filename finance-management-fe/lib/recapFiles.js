// @ts-check
import { picture } from './recap/chapters/picture';
import { paintScene } from './recap/frame';
import { createType } from './recap/type';

/** @typedef {import('./recap/types').Story} Story */

const WIDTH = 1080;
const HEIGHT = 1440;

/** @param {Story} story @returns {Promise<File>} */
export const makePicture = async (story) => {
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
  ctx.textBaseline = 'alphabetic';
  paintScene(ctx, picture(story, { x: 0, y: 0, width: WIDTH, height: HEIGHT }, createType(ctx)));
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('The picture could not be made');
  return new File([blob], `my-${story.year}.png`, { type: 'image/png' });
};

/** @param {File} file */
export const saveFile = (file) => {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
};

// On an iPhone or iPad only the share sheet can put a video in Photos. An iPad says it is a Mac, but a Mac has no touch.
export const savesFromShareSheet = () => /iPhone|iPad|iPod/.test(navigator.userAgent)
  || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

/** @param {string} name @param {string} type */
export const canShareFile = (name, type) => {
  try {
    return navigator.canShare?.({ files: [new File([''], name, { type })] }) ?? false;
  } catch {
    return false;
  }
};

// Quiet when the person closes the share sheet or one is already open. Saves the file when sharing is refused.
/** @param {File} file */
export const shareFile = async (file) => {
  try {
    await navigator.share({ files: [file] });
  } catch (error) {
    const quiet = error instanceof DOMException && ['AbortError', 'InvalidStateError'].includes(error.name);
    if (!quiet) saveFile(file);
  }
};
