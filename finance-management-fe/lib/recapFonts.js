// @ts-check
import { FAMILIES } from './recap/type';

/** @type {Promise<unknown>|null} */
let loading = null;

const FILES = [
  { family: FAMILIES.display, file: 'bricolage-display', weight: '250 600' },
  { family: FAMILIES.text, file: 'bricolage-text', weight: '400 600' },
];

// Loaded by the recap alone. A font that does not arrive leaves the system font in its place.
export const loadRecapFonts = () => {
  loading ??= Promise.allSettled(FILES.map(async ({ family, file, weight }) => {
    const face = new FontFace(family, `url(/fonts/recap/${file}.woff2) format("woff2")`, { weight });
    document.fonts.add(await face.load());
  }));
  return loading;
};
