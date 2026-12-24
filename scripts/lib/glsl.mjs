/**
 * @file What a graphics chip does not read is left out of a shader: comments, indentation, spaces
 * around signs. The minifier of the scripts does not look into strings.
 */
const line = (text) => text
  .replace(/\s+/g, " ")
  .replace(/ ?([{}()[\];,=<>*/?:&|!]) ?/g, "$1")
  // "a - -b" is not "a--b".
  .replace(/(?<![-+]) ?([-+]) (?![-+])/g, "$1").replace(/(?<![-+]) ([-+])(?![-+ ])/g, "$1");

/** @param {string} text */
export const squeezed = (text) => text
  .replace(/\/\/[^\n]*/g, "")
  // A line that begins with # ends where the line ends.
  .split(/^([ \t]*#[^\n]*\n)/m).map((part, i) => (i % 2 ? part.trimStart() : i ? line(part).trimStart() : line(part))).join("");

/** Every template marked `glsl` in a source; what stands in ${} is left alone. @param {string} code */
export const squeezeAll = (code) => code.replace(/\/\* glsl \*\/ `([^`]*)`/g, (_, text) => `\`${text.split(/(\$\{[^}]*\})/).map((part, i) => (i % 2 ? part : squeezed(part))).join("")}\``);

/** @returns {import("vite").Plugin} */
export const shaders = () => ({ name: "shaders", enforce: "pre", transform: (code, id) => (/\.ts$/.test(id) && code.includes("/* glsl */") ? { code: squeezeAll(code), map: null } : null) });
