// =============================================================================
// VCSL samples whose path has a comma — silent in every Chromium browser
//
// raw.githubusercontent.com answers with an UNQUOTED
//   content-disposition: attachment; filename=…/Grand Piano, Steinway B/…
// and Chromium reads the comma as two content-disposition headers, refusing the
// response (net::ERR_RESPONSE_HEADERS_MULTIPLE_CONTENT_DISPOSITION). 22 of the
// 128 VCSL sounds have such a folder — kalimba*, steinway, kawai, ocarina*,
// snare_*, psaltery_*, shaker_*, handbells, trainwhistle — so in Chrome, Edge
// and Electron hosts they never sound, with nothing but a console line to show
// for it. (Measured 2026-10-01 against the vcsl.json @strudel/repl@1.3.0 loads;
// WebKit appears to tolerate the header.) jsDelivr serves the same files from
// the same repository with no content-disposition at all, and is already in the
// widget's CSP. So sample fetches for those paths are rewritten there.
// =============================================================================

const VCSL_RAW = "https://raw.githubusercontent.com/sgossner/VCSL/master/";
const VCSL_JSDELIVR = "https://cdn.jsdelivr.net/gh/sgossner/VCSL@master/";
/** Strudel's list has the eight files of `tom_mallet` one folder too high: each is a 404 there, and the sound was silent. */
const MISPLACED = "Struck%20Membranophones/";

/** The URL a sample fetch should actually use. */
export function fixSampleUrl(url: string): string {
  if (!url.startsWith(VCSL_RAW)) return url;
  let path = url.slice(VCSL_RAW.length);
  if (path.startsWith(MISPLACED)) path = `Membranophones/${path}`;
  return (/,|%2c/i.test(path) ? VCSL_JSDELIVR : VCSL_RAW) + path;
}
