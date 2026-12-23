// Strudel greets on the console when it is imported, and on a stdio server the console is the line the
// client reads. Imported before Strudel this holds the greeting back; `heard.ts`, after it, lets go again.
export const log = console.log;
console.log = () => {};
