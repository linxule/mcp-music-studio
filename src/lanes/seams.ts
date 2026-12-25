/** @file Where a long chain of calls may break: after the bracket before a dot, so that the next line begins with the dot (`.seam` in lanes.css). */
export const SEAMS = /\)(?=\.[A-Za-z_$])/g;
