// Acceptance check for the pages of our own site, in a real browser, against the real Worker:
//   - every line of music on the front page plays its piece, lights its own notes and is heard;
//     only one of them plays at a time, and a press on a note plays from there;
//   - so does every sketch in code, from a file, and what it plays is lit as it goes;
//   - the arrow keys go through a piece as a press on it does;
//   - when no sound comes, that is said where one pressed;
//   - the film plays in both languages and goes to where one drags it, and when it does not come, that is said;
//   - "open it" leads to a player with the same music in it, and Back to where one was;
//   - nothing on any page is wider than a phone, or too faint to read, by day or by night,
//     or falls apart with letters twice as large.
//
//   bun run build && scripts/ci-browser.sh site
import { BROWSER, LEVEL_TAP, createReporter, engine, openPage, sleep } from "./lib/verify-harness.mjs";

const ORIGIN = process.env.ORIGIN ?? "http://127.0.0.1:8798";
const { ok, fail } = createReporter();
const check = (good, what, saw = "") => (good ? ok(what) : fail(`${what}: ${saw}`));
const browser = await engine.launch({ headless: true, args: ["--autoplay-policy=no-user-gesture-required"] });
const errors = [];
const open = async (path, options = {}) => {
  const { context, page } = await openPage(browser, { viewport: { width: 1200, height: 900 }, initScripts: [LEVEL_TAP], ...options });
  page.on("pageerror", (e) => errors.push(`${path}: ${e}`));
  await page.goto(ORIGIN + path, { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);
  return { context, page };
};

const { context, page } = await open("/");
await page.waitForSelector("#lines .line [data-note]");
const lines = await page.locator("#lines .line").count();
/** Which lines have a note that sounds, and which of them can be stopped. */
const now = () => page.evaluate(() => [...document.querySelectorAll("#lines .line")].map((line) => ({ lit: line.querySelectorAll(".sounding").length, stops: /^Stop/.test(line.querySelector(".play").getAttribute("aria-label")) })));
const only = (state, i) => state.every((line, n) => (n === i ? line.stops : !line.stops && !line.lit));
check((await now()).every((line) => !line.lit && !line.stops), `${lines} lines of music, and silence`, JSON.stringify(await now()));
for (let i = 0; i < lines; i++) {
  await page.locator("#lines .line .play").nth(i).click();
  const lit = await page.waitForFunction((n) => document.querySelectorAll("#lines .line")[n].querySelector(".sounding"), i, { timeout: 20000 }).then(() => true, () => false);
  const state = await now();
  check(lit && only(state, i), `line ${i + 1} plays, and it alone`, JSON.stringify(state));
}
check(await page.waitForFunction(() => globalThis.__peak > 0.01, null, { timeout: 5000 }).then(() => true, () => false), "…and is heard");
await page.locator("#lines .line .play").nth(lines - 1).click();
await sleep(300);
check((await now()).every((line) => !line.lit && !line.stops), "a second press stops it", JSON.stringify(await now()));

// The last note of the first line: played from there, it is the first one lit.
const last = page.locator("#lines .line").first().locator("[data-note]").last();
const id = await last.getAttribute("data-note");
await last.click({ force: true });
await page.waitForFunction(() => document.querySelector("#lines .line .sounding"), null, { timeout: 20000 });
check(await page.evaluate((note) => !!document.querySelector(`#lines .line .sounding:is([data-note="${note}"], [data-note="${note}"] *)`), id), "a press on a note plays from that note", id);
// While it plays, too: what is lit from the second frame on is that note and those right after it. The tenth is a rest, and leads to the next.
const inOrder = await page.locator("#lines .line").first().locator("rect[data-note]").evaluateAll((all) => all.map((it) => it.dataset.note));
for (const n of [3, 9]) {
  await page.locator("#lines .line").first().locator("rect[data-note]").nth(n).click({ force: true });
  const lit = await page.evaluate(async () => {
    const seen = new Set(), frame = () => new Promise(requestAnimationFrame);
    await frame();
    await frame();
    for (const end = performance.now() + 900; performance.now() < end; await frame()) for (const it of document.querySelectorAll("#lines rect.sounding")) seen.add(it.dataset.note);
    return [...seen];
  });
  check(lit.length > 0 && lit.every((id) => inOrder.indexOf(id) >= n && inOrder.indexOf(id) <= n + 2), `…and from another one while it plays (${n + 1})`, `pressed ${inOrder[n]}, lit ${lit.join(", ")}, of ${inOrder.join(" ")}`);
}
await page.locator("#lines .line .play").first().click();

// The same by keyboard, for a line of music and for a wave: one stop after Play, and the arrows.
for (const [what, one, nth, reads] of [["a line", page.locator("#lines .line").nth(2), 2, /^note 3 of \d+$/], ["a wave", page.locator(".sound").nth(2), null, /^0:02 of/]]) {
  await one.locator(".play").focus();
  await page.keyboard.press("Tab");
  const named = await page.evaluate(() => document.activeElement.getAttribute("aria-label"));
  for (let i = 0; i < 2; i++) await page.keyboard.press("ArrowRight");
  const [went, plays] = [await one.locator(".places").getAttribute("aria-valuetext"), await one.locator(".play").getAttribute("aria-label")];
  check(/^Play .+ from$/.test(named) && reads.test(went) && plays.startsWith("Stop") && (await now()).every((line, n) => line.stops === (n === nth)), `${what} can be gone through with the arrow keys, and plays from there`, `${named}; ${went}; ${plays}`);
  // It plays by now. Back again, press by press: not from where the music has got to meanwhile.
  await page.waitForTimeout(400);
  for (let i = 0; i < 2; i++) { await page.keyboard.press("ArrowLeft"); await page.waitForTimeout(400); }
  const back = await one.locator(".places").getAttribute("aria-valuetext");
  check(/^(note 1 of|0:00 of)/.test(back), "…and back, while it plays", back);
  await one.locator(".play").click();
  check(/^(note 1 of|0:00 of)/.test(await one.locator(".places").getAttribute("aria-valuetext")), "…and stopped, it begins at the beginning");
}

// The sketches in code: each has its file, one at a time with everything else on the page.
const sketches = page.locator("#code .line, .sound");
const heard = () => page.evaluate(() => [...document.querySelectorAll("#code .line, .sound")].map((it) => it.querySelector(".play").getAttribute("aria-label").startsWith("Stop") && [...it.querySelectorAll(".past, .staff .lit")].some((path) => path.getAttribute("d"))));
check((await sketches.count()) === 12, "twelve sketches", String(await sketches.count()));
await page.locator("#lines .line .play").first().click();
for (let i = 0; i < (await sketches.count()); i++) {
  const sketch = sketches.nth(i), name = await sketch.locator("h3").textContent();
  await sketch.locator(".play").click();
  const lit = await page.waitForFunction((n) => { const it = document.querySelectorAll("#code .line, .sound")[n]; return [...it.querySelectorAll(".past, .staff .lit")].some((path) => path.getAttribute("d")); }, i, { timeout: 20000 }).then(() => true, () => false);
  const all = await heard();
  check(lit && all.every((on, n) => on === (n === i)) && (await now()).every((line) => !line.stops), `"${name}" plays, and it alone`, JSON.stringify(all));
}
await sketches.last().locator(".play").click();
check((await heard()).every((on) => !on), "a second press stops the last of them", JSON.stringify(await heard()));

// Nothing comes: it is said where one pressed, nothing moves for it, and the next press is a new try.
{
  const { context: cut, page: silent } = await open("/");
  await silent.waitForSelector("#lines .line [data-note]");
  let gone = true;
  await cut.route(/\.(mp3|ogg)(\?|$)/, (route) => (gone ? route.fulfill({ status: 503, body: "" }) : route.fallback()));
  const tall = () => silent.evaluate(() => document.documentElement.scrollHeight), before = await tall();
  for (const [what, one] of [["a line", silent.locator("#lines .line").nth(3)], ["code", silent.locator("#code .line")], ["a sound", silent.locator(".sound").nth(4)]]) {
    const says = one.locator('[role="status"]'), play = one.locator(".play");
    await play.click();
    const said = await says.filter({ hasText: "No sound came" }).waitFor({ timeout: 20000 }).then(() => true, () => false);
    check(said && /^Play/.test(await play.getAttribute("aria-label")) && (await tall()) === before, `when nothing comes, ${what} says so`, `${await says.textContent()}; ${(await tall()) - before} px`);
    if (what === "a line") continue; // its recordings come from elsewhere
    gone = false;
    await play.click();
    check(await silent.waitForFunction(() => globalThis.__peak > 0.01, null, { timeout: 8000 }).then(() => true, () => false) && !(await says.textContent()), `…and ${what} plays at the next press`);
    await play.click();
    await silent.evaluate(() => { globalThis.__peak = 0; });
    gone = true;
  }
  await cut.close();
}

// What one opens is what one heard.
const pieces = await page.locator("#lines .line").evaluateAll((all) => all.map((line) => ({ href: line.querySelector("a.open").href, title: line.querySelector(".play").getAttribute("aria-label").replace(/^Play |:.*$/g, "") })));
for (const { href, title } of pieces) {
  await page.goto(href);
  const player = page.frameLocator("iframe");
  await player.locator("#piece-title").filter({ hasText: title }).waitFor({ timeout: 20000 }).then(() => ok(`"${title}" opens in its player`), () => fail(`"${title}" does not open`));
}
await page.goto(`${ORIGIN}/listen`);
const listed = await page.locator(".sound").evaluateAll((all) => all.map((it) => ({ href: it.querySelector("a").href, title: it.querySelector("h3").textContent })));
check(listed.length === 12 && (await page.locator("#credits dd").evaluateAll((all) => all.every((dd) => /source$/.test(dd.textContent)))), "/listen has all twelve, and says who made them", `${listed.length}; ${await page.locator("#credits dd").evaluateAll((all) => all.flatMap((dd) => (/source$/.test(dd.textContent) ? [] : [dd.previousElementSibling.textContent])).join(", "))}`);
for (const { href, title } of listed) {
  await page.goto(href);
  await page.frameLocator("iframe").locator("#pattern-title").filter({ hasText: title }).waitFor({ timeout: 20000 }).then(() => ok(`"${title}" opens with its code`), () => fail(`"${title}" does not open`));
}
await context.close();

// The film, from GitHub through our Worker: nothing before the press, then the picture moves, and any place in it can be gone to.
// WebKit on a server is not Safari (ci-browser.sh), and a browser without H.264 cannot judge it either.
const { context: asking, page: asked } = await open("/film");
const sees = !(BROWSER === "webkit" && process.platform === "linux") && (await asked.evaluate(() => document.createElement("video").canPlayType('video/mp4; codecs="avc1.64002a, mp4a.40.2"')));
await asking.close();
if (!sees) console.log(`- the film playing: skipped, ${BROWSER} on ${process.platform} does not play H.264 as people's browsers do`);
else for (const path of ["/film", "/film/zh"]) {
  const { context: cinema, page: seen } = await open(path);
  const film = seen.locator("video"), now = () => film.evaluate((v) => ({ at: v.currentTime, paused: v.paused, wide: v.videoWidth, high: v.videoHeight, shape: v.clientWidth / v.clientHeight, all: v.duration, error: v.error?.message }));
  await sleep(1000);
  const before = await now();
  await film.click();
  const plays = await seen.waitForFunction(() => document.querySelector("video").currentTime > 0.5, null, { timeout: 20000 }).then(() => true, () => false), after = await now();
  check(before.paused && before.at === 0 && plays && Math.abs(after.all - 79.5) < 0.1 && Math.abs(after.shape - after.wide / after.high) < 0.01, `${path} plays when one presses, and not before`, JSON.stringify([before, after]));
  for (const to of [60, 8]) {
    await film.evaluate((v, to) => { v.currentTime = to; }, to);
    const there = await seen.waitForFunction((to) => { const v = document.querySelector("video"); return !v.seeking && v.currentTime > to + 0.2 && v.currentTime < to + 5; }, to, { timeout: 20000 }).then(() => true, () => false);
    check(there, `…and goes on from ${to} s`, JSON.stringify(await now()));
  }
  check(await seen.locator("#trouble").isHidden(), "…without a word of trouble");
  await cinema.close();
}
// It does not come: the page says so, and where else it is.
{
  const { context: cinema, page: seen } = await openPage(browser, { viewport: { width: 390, height: 800 } });
  await seen.route("**/films/1/*.mp4", (route) => route.fulfill({ status: 502, body: "The film did not come" }));
  await seen.goto(`${ORIGIN}/film`);
  const said = await seen.locator("#trouble").waitFor({ timeout: 10000 }).then(() => seen.locator("#trouble a").getAttribute("href"), () => "nothing");
  check(/^https:\/\/github\.com\/.*\.mp4$/.test(said), "when the film does not come, its page says so and links to it on GitHub", said);
  await cinema.close();
}

// Whoever comes back is where they were, and a link into the page leads to its place.
{
  const { context: phone, page: seen } = await open("/", { viewport: { width: 390, height: 664 } });
  const at = () => seen.evaluate(() => Math.round(scrollY)), rest = () => sleep(1200);
  const went = [];
  for (const place of [1200, 2600]) {
    await seen.evaluate((top) => scrollTo({ top, behavior: "instant" }), place);
    await sleep(300);
    await seen.reload();
    await rest();
    went.push([place, await at()]);
    await seen.goto(`${ORIGIN}/privacy`);
    await seen.goBack();
    await rest();
    went.push([place, await at()]);
  }
  check(went.every(([was, is]) => Math.abs(was - is) <= 2), "a page that is loaded again, or come back to, is where one left it", JSON.stringify(went));
  await seen.evaluate(() => scrollTo({ top: 40, behavior: "instant" }));
  await seen.click('a[href="#connect"]');
  await rest();
  const there = await at();
  await seen.goBack();
  await rest();
  check(there > 1000 && Math.abs((await at()) - 40) <= 2, "within the page, Back leads back", `${there}, then ${await at()}`);
  await seen.goto(`${ORIGIN}/privacy`);
  await seen.goto(`${ORIGIN}/#connect`);
  await rest();
  const top = await seen.evaluate(() => Math.round(document.getElementById("connect").getBoundingClientRect().top));
  check(Math.abs(top) <= 2, "a link to a place in the page leads there", `${top} px from the top`);
  await phone.close();
}

// Every page, on a phone and at a desk, by day and by night.
const tooFaint = () => {
  const paint = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const light = (color) => {
    paint.clearRect(0, 0, 1, 1);
    paint.fillStyle = color;
    paint.fillRect(0, 0, 1, 1);
    const [r, g, b] = [...paint.getImageData(0, 0, 1, 1).data].map((c) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const paper = light(getComputedStyle(document.documentElement).backgroundColor);
  const words = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), faint = [];
  for (let node = words.nextNode(); node; node = words.nextNode()) {
    const at = node.parentElement;
    if (!node.data.trim() || at.closest("script, style, [hidden]") || !at.getClientRects().length) continue;
    const ink = light(at.closest("svg") ? getComputedStyle(at).fill : getComputedStyle(at).color), contrast = (Math.max(ink, paper) + 0.05) / (Math.min(ink, paper) + 0.05);
    if (contrast < 4.5) faint.push(`"${node.data.trim().slice(0, 30)}" ${contrast.toFixed(1)}`);
  }
  return faint;
};
for (const path of ["/", "/listen", "/film", "/film/zh", "/privacy", "/play?c=%25%25%25", new URL(pieces[0].href).pathname + new URL(pieces[0].href).search])
  for (const colorScheme of ["light", "dark"])
    for (const width of [390, 1200]) {
      const { context: other, page: seen } = await open(path, { viewport: { width, height: 800 }, colorScheme });
      await sleep(400);
      const [wide, faint] = await seen.evaluate(`[document.documentElement.scrollWidth, (${tooFaint})()]`);
      check(wide <= width && !faint.length, `${path.slice(0, 8)} at ${width}, ${colorScheme}`, `${wide} px wide, too faint: ${faint.join(", ")}`);
      await other.close();
    }

// A tablet held upright and turned, a small phone turned, a screen on its side: what is wide is not always wider than high.
for (const path of ["/", "/listen", "/film", "/film/zh", "/privacy"]) {
  const wrong = [];
  for (const [width, height] of [[844, 390], [820, 1180], [900, 900], [1024, 768], [1024, 1366], [1080, 1920]]) {
    const { context: other, page: seen } = await open(path, { viewport: { width, height } });
    await sleep(300);
    const [wide, lost] = await seen.evaluate(() => [document.documentElement.scrollWidth, [...document.querySelectorAll("h1, h2, p, a")].filter((e) => e.offsetParent && e.textContent.trim()).filter((e) => { const { left, right, width } = e.getBoundingClientRect(); return width < 8 || left < 0 || right > innerWidth + 1; }).map((e) => e.textContent.trim().slice(0, 20))]);
    if (wide > width || lost.length) wrong.push(`${width}x${height}: ${wide} px wide, out of sight: ${lost.join(", ")}`);
    await other.close();
  }
  check(!wrong.length, `${path} has its words in sight in a window of any shape`, wrong.join(" | "));
}

// Code breaks between words and before a dot, as in the player; never inside a word, and at a desk not inside a list.
for (const width of [360, 390, 820, 1200]) {
  const { context: other, page: seen } = await open("/", { viewport: { width, height: 800 } });
  await seen.waitForSelector("#code pre");
  const cuts = await seen.evaluate(() => [...document.querySelectorAll("#code pre")].flatMap((pre) => {
    const words = document.createTreeWalker(pre, NodeFilter.SHOW_TEXT), out = [];
    let [before, line, text] = ["", null, ""];
    for (let node = words.nextNode(); node; node = words.nextNode()) for (let i = 0; i < node.length; i++) {
      const it = document.createRange();
      it.setStart(node, i);
      it.setEnd(node, i + 1);
      const { top, width } = it.getBoundingClientRect(), letter = node.data[i];
      if (width && letter.trim()) {
        if (line !== null && top - line > 8 && !/\n\s*$/.test(text)) out.push({ at: `${text.slice(-12)}|${letter}`, word: !/\s$/.test(before) && !(before === ")" && letter === "."), list: (text.match(/"/g) ?? []).length % 2 === 1 });
        line = top;
      }
      before = letter;
      text += letter;
    }
    return out;
  }));
  check(cuts.every((cut) => !cut.word && (width < 1000 || !cut.list)), `the code is broken between words at ${width}`, cuts.map((cut) => cut.at).join(", "));
  await other.close();
}

// Letters twice as large, on a phone: nothing is cut off, and no two names stand on each other.
for (const path of ["/", "/listen", "/film", "/film/zh"]) {
  const { context: other, page: large } = await open(path, { viewport: { width: 390, height: 800 } });
  await sleep(800);
  await large.evaluate(() => {
    const all = [...document.querySelectorAll("body, body *")].filter((e) => !e.closest("svg")), sizes = all.map((e) => parseFloat(getComputedStyle(e).fontSize));
    all.forEach((e, i) => { e.style.fontSize = `${2 * sizes[i]}px`; });
  });
  await sleep(500);
  const [wide, met] = await large.evaluate(() => {
    const names = [...document.querySelectorAll(".stage-name")].map((name) => name.getBoundingClientRect());
    return [document.documentElement.scrollWidth, names.some((a, i) => names.slice(i + 1).some((b) => a.left < b.right && b.left < a.right && a.top < b.bottom - 4 && b.top < a.bottom - 4))];
  });
  check(wide <= 390 && !met, `${path} with letters twice as large`, `${wide} px wide${met ? ", and names on each other" : ""}`);
  await other.close();
}

check(!errors.length, "no page errors", errors.join(" | "));
await browser.close();
