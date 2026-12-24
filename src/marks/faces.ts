/**
 * @file The faces, handed to the browser as bytes. A `url()` in a style sheet is a request,
 * and a host may forbid it even when the font is in the page already; bytes are not one.
 * Made by scripts/build-faces.py; their licences are in THIRD_PARTY_NOTICES.md.
 */
import italic from "./faces/italic.woff2?inline";
import mono from "./faces/mono.woff2?inline";
import text from "./faces/text.woff2?inline";
import title from "./faces/title.woff2?inline";

const bytes = (url: string) => Uint8Array.from(atob(url.slice(url.indexOf(",") + 1)), (c) => c.charCodeAt(0));
const face = (family: string, url: string, descriptors: FontFaceDescriptors = {}) => {
  const made = new FontFace(family, bytes(url), descriptors);
  document.fonts.add(made);
  return made.load();
};

/**
 * Resolves when words can be measured. A browser that will not have them shows the
 * fallbacks named in marks.css, which every width here allows for.
 */
export const facesReady: Promise<void> = Promise.allSettled([
  face("Studio Text", text), face("Studio Text", italic, { style: "italic" }), face("Studio Title", title, { weight: "300" }), face("Studio Mono", mono),
]).then(() => {});
