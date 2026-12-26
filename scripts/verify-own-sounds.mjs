// Acceptance check for Own Sounds (v0.17) in a real browser, through the real
// widget inside the ext-apps host harness under the real STRUDEL_CSP:
//   1. Loading a synthetic WAV via #own-file populates the shelf (name, duration, pitch).
//   2. s("mine*4") is actually HEARD (LEVEL_TAP peak > 0.02) with no missing-sound error.
//   3. Reloading restores `mine` from IndexedDB without loading again, and plays audibly.
//   4. Live session (get-session `sounds` event), model-context report, and get-studio-state
//      reflect adding and removing `mine`.
//   5. Carry in code embeds `samples({ mine: 'data:audio/wav;base64,...' })` under 64 KB;
//      a second screen joining /s/<id> with empty IndexedDB plays the carried sound audibly
//      under STRUDEL_CSP, deleting the carry line and re-running purges it from /current,
//      and reloading with the carried code plays audibly with zero held sounds and zero CSP violations.
//   6. Stand-in: s("my_door*4") with nothing held plays audibly and notifies in plain words.
//   7. Chromium only: microphone recording moves #own-level, creates a row on early Stop,
//      and releases every MediaStreamTrack (readyState === "ended").
//
//   bun run build
//   scripts/ci-browser.sh own-sounds
//   BROWSER=webkit scripts/ci-browser.sh own-sounds
import {
  BROWSER,
  LEVEL_TAP,
  createReporter,
  engine,
  loadHarness,
  openPage,
  sessionApi,
  sleep,
} from "./lib/verify-harness.mjs";

const HARNESS = process.env.HARNESS ?? "http://127.0.0.1:5177/";
const ORIGIN = process.env.SESSION_ORIGIN ?? "http://127.0.0.1:8799";
// Mirrors MAX_SOURCE_CHARS in src/shared/input-bounds.ts (kept inline so plain Node runs .mjs directly).
const MAX_SOURCE_CHARS = 64 * 1024;

const { check, fail, finish } = createReporter();
const api = sessionApi(ORIGIN);

/** Synthetic 16-bit PCM mono 44.1 kHz decaying 220 Hz (A3) sine pluck with a clean 2 ms attack. */
function pluckWav({ rate = 44_100, seconds = 0.6, hz = 220 } = {}) {
  const frames = Math.round(rate * seconds);
  const dataBytes = frames * 2;
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(dataBytes, 40);
  for (let i = 0; i < frames; i++) {
    const t = i / rate;
    const attack = Math.min(1, t / 0.002);
    const decay = Math.exp(-t / 0.22);
    const sample = Math.sin(2 * Math.PI * hz * t) * attack * decay * 0.75;
    buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, sample)) * 32_767), 44 + i * 2);
  }
  return buf;
}

const PLUCK_WAV = pluckWav();

const CSP_WATCH = `(() => {
  globalThis.__cspViolations = [];
  addEventListener("securitypolicyviolation", (e) => {
    globalThis.__cspViolations.push(e.effectiveDirective + " " + (e.blockedURI || ""));
  });
})();`;

const RECORD_MIC_TRACKS = `(() => {
  globalThis.__micTracks = [];
  const md = navigator.mediaDevices;
  if (!md || typeof md.getUserMedia !== "function") return;
  const real = md.getUserMedia.bind(md);
  md.getUserMedia = async (...args) => {
    const stream = await real(...args);
    for (const track of stream.getTracks()) globalThis.__micTracks.push(track);
    return stream;
  };
})();`;

async function until(fn, timeoutMs = 15_000, stepMs = 100) {
  for (let t = 0; t < timeoutMs; t += stepMs) {
    const value = await fn();
    if (value) return value;
    await sleep(stepMs);
  }
  return false;
}

async function waitForShelfReady(frame) {
  await frame().waitForSelector("#own-sounds", { state: "visible", timeout: 25_000 });
  await until(() => frame().evaluate(() => Boolean(globalThis.__player?.ready)), 20_000);
}

async function openShelf(frame) {
  await frame().evaluate(() => {
    const details = document.getElementById("own-sounds");
    if (details && !details.open) details.open = true;
  });
}

async function measurePeak(frame, ms = 1500) {
  await frame().evaluate(() => { globalThis.__peak = 0; });
  await sleep(ms);
  return frame().evaluate(() => globalThis.__peak ?? 0);
}

async function statusInfo(frame) {
  return frame().evaluate(() => {
    const status = document.getElementById("status");
    const mistake = document.getElementById("mistake");
    return {
      text: status?.textContent ?? "",
      isError: status?.classList.contains("error") ?? false,
      mistakeHidden: mistake?.hidden ?? true,
      mistakeText: mistake?.hidden ? "" : (mistake?.textContent ?? ""),
    };
  });
}

async function modelReports(page) {
  return page.evaluate(() =>
    (window.__harness?.entries ?? [])
      .filter((e) => typeof e?.text === "string" && e.text.includes("update-model-context"))
      .map((e) => e.text)
      .join("\n"),
  );
}

async function studioOwnSounds(page) {
  return page.evaluate(async () => {
    const res = await window.__harness?.bridge?.callTool({ name: "get-studio-state", arguments: {} });
    const sc = res?.structuredContent;
    if (sc && Array.isArray(sc.ownSounds)) return sc.ownSounds;
    const text = res?.content?.[0]?.text;
    if (typeof text === "string") {
      try {
        const parsed = JSON.parse(text);
        if (Array.isArray(parsed.ownSounds)) return parsed.ownSounds;
      } catch { /* ignore */ }
    }
    return null;
  });
}

async function clearSoundsDb(page) {
  // Unmount the widget iframe first so browserKeep()'s open IDBDatabase connection closes
  // and deleteDatabase does not stall on `onblocked`.
  await page.evaluate(() => {
    document.getElementById("frame-wrap")?.replaceChildren();
  });
  await sleep(150);
  return page.evaluate(
    () =>
      new Promise((resolve) => {
        if (!globalThis.indexedDB) return resolve("no-idb");
        const timer = setTimeout(() => resolve("timeout"), 4000);
        const req = indexedDB.deleteDatabase("music-studio-sounds");
        req.onsuccess = () => { clearTimeout(timer); resolve("deleted"); };
        req.onerror = () => { clearTimeout(timer); resolve(`error:${req.error?.message ?? "unknown"}`); };
        req.onblocked = () => { clearTimeout(timer); resolve("blocked"); };
      }),
  );
}

async function hasStoredSound(frame, name) {
  return frame().evaluate(
    (target) =>
      new Promise((resolve) => {
        if (!globalThis.indexedDB) return resolve({ available: false, found: false });
        try {
          const req = indexedDB.open("music-studio-sounds", 1);
          req.onupgradeneeded = () => {
            if (!req.result.objectStoreNames.contains("sounds")) {
              req.result.createObjectStore("sounds", { keyPath: "name" });
            }
          };
          req.onerror = () => resolve({ available: false, found: false });
          req.onblocked = () => resolve({ available: false, found: false });
          req.onsuccess = () => {
            const db = req.result;
            try {
              const tx = db.transaction("sounds", "readonly");
              const get = tx.objectStore("sounds").get(target);
              tx.oncomplete = () => { db.close(); resolve({ available: true, found: Boolean(get.result) }); };
              tx.onerror = tx.onabort = () => { db.close(); resolve({ available: true, found: false }); };
            } catch {
              db.close();
              resolve({ available: true, found: false });
            }
          };
        } catch {
          resolve({ available: false, found: false });
        }
      }),
    name,
  );
}

const sessionId = await api.create();
const browser = await engine.launch({
  headless: true,
  args: [
    "--autoplay-policy=no-user-gesture-required",
    "--use-fake-device-for-media-stream",
    "--use-fake-ui-for-media-stream",
  ],
});

const { context, page } = await openPage(browser, {
  viewport: { width: 1000, height: 900 },
  initScripts: [LEVEL_TAP, CSP_WATCH, RECORD_MIC_TRACKS],
  ...(BROWSER === "chromium"
    ? { permissions: ["microphone"], permissionsOrigin: new URL(HARNESS).origin }
    : {}),
});

const pageErrors = [];
page.on("pageerror", (err) => {
  if (!/^ResizeObserver loop/.test(err.message)) pageErrors.push(err.message);
});

try {
  // ── 1. Synthetic WAV upload → shelf row with name, duration, detected note ──
  let { frame } = await loadHarness(page, HARNESS, {
    meta: { session: { id: sessionId, origin: ORIGIN } },
    args: { code: 's("~")', autoplay: false },
  });
  await waitForShelfReady(frame);
  await openShelf(frame);

  await frame().locator("#own-file").setInputFiles({
    name: "pluck.wav",
    mimeType: "audio/wav",
    buffer: PLUCK_WAV,
  });
  await frame().waitForSelector('li.own-row[data-own="mine"]', { timeout: 15_000 });

  const row1 = await frame().evaluate(() => {
    const row = document.querySelector('li.own-row[data-own="mine"]');
    return {
      name: row?.querySelector(".own-name")?.textContent?.trim() ?? "",
      title: row?.querySelector(".own-title")?.textContent?.trim() ?? "",
      meta: row?.querySelector(".own-meta")?.textContent?.trim() ?? "",
      notice: document.getElementById("own-notice")?.textContent?.trim() ?? "",
    };
  });
  const idbNotKept = /cannot keep sounds between visits/i.test(row1.notice);
  check(
    row1.name === "mine" && /\d+\.\d\s*s/.test(row1.meta) && /\b[A-G]#?\d\b/.test(row1.meta) && (row1.notice === "" || idbNotKept),
    `1. uploaded WAV appears as "mine" with duration and detected note (${row1.meta})`,
    JSON.stringify(row1),
  );

  // ── 2. Audible: s("mine*4") via harness args ───────────────────────────────
  await page.evaluate((nextArgs) => window.__harness.setArgs(nextArgs), { code: 's("mine*4")', autoplay: true });
  await page.click("#send");
  await until(() => frame().evaluate(() => globalThis.__player?.playing === true), 20_000);
  const peak1 = await measurePeak(frame, 1600);
  const st1 = await statusInfo(frame);
  const notice2 = await frame().evaluate(() => document.getElementById("own-notice")?.textContent?.trim() ?? "");
  const toldAfterPlay = await modelReports(page);
  const missing1 = /sound not found|missing sound/i.test(`${st1.text} ${st1.mistakeText} ${toldAfterPlay}`);
  const standIn2 = /plain knock|from the device/i.test(notice2);
  check(
    peak1 > 0.02 && !st1.isError && st1.mistakeHidden && !missing1 && !standIn2,
    `2. s("mine*4") plays audibly with no missing-sound, stand-in, or error status (peak ${peak1.toFixed(3)})`,
    JSON.stringify({ peak1, st1, missing1, notice2 }),
  );

  // ── 3. Persistence across reload (IndexedDB) ───────────────────────────────
  const stored = await hasStoredSound(frame, "mine");
  if (!stored.available || idbNotKept) {
    console.log("skip: IndexedDB is unavailable in the harness frame — persistence check skipped");
  } else {
    check(stored.found, '3a. "mine" is stored in IndexedDB ("music-studio-sounds")');
    ({ frame } = await loadHarness(page, HARNESS, {
      meta: { session: { id: sessionId, origin: ORIGIN } },
      args: { code: 's("mine*4")', autoplay: true },
    }));
    await waitForShelfReady(frame);
    await openShelf(frame);
    const restored = await until(
      () => frame().evaluate(() => Boolean(document.querySelector('li.own-row[data-own="mine"]'))),
      10_000,
    );
    await until(() => frame().evaluate(() => globalThis.__player?.playing === true), 20_000);
    const peakReload = await measurePeak(frame, 1600);
    const stReload = await statusInfo(frame);
    const noticeReload = await frame().evaluate(() => document.getElementById("own-notice")?.textContent?.trim() ?? "");
    check(
      restored && peakReload > 0.02 && !stReload.isError && stReload.mistakeHidden && !/plain knock|from the device/i.test(noticeReload),
      `3b. reload restores "mine" from IndexedDB and s("mine*4") plays audibly again (peak ${peakReload.toFixed(3)})`,
      JSON.stringify({ restored, peakReload, stReload, noticeReload }),
    );
  }

  // ── 4. Model / session / studio-state visibility & removal ─────────────────
  const sessionWithMine = await api.waitFor(
    sessionId,
    /Own sounds on the listener's device now:[\s\S]*"mine"[\s\S]*pluck\.wav[\s\S]*0\.\d\s*s/,
    10_000,
    "?peek=1",
  );
  check(
    /Own sounds on the listener's device now:.*"mine".*pluck\.wav.*0\.\d\s*s/.test(sessionWithMine),
    '4a. live session get-session reports held own sound "mine" (title + seconds)',
    sessionWithMine.slice(0, 600),
  );
  // Advance readSeq just as a real get-session call does, so the subsequent removal
  // diffs against the baseline containing "mine" rather than compacting add+remove to a no-op.
  await api.state(sessionId);

  const reportsWithMine = await until(async () => {
    const text = await modelReports(page);
    return /\bmine\b/.test(text) && /own sound/i.test(text) ? text : false;
  }, 6000);
  check(
    Boolean(reportsWithMine),
    '4b. harness updateModelContext report names own sound "mine"',
    String(reportsWithMine || (await modelReports(page))).slice(-500),
  );

  const studioWithMine = await studioOwnSounds(page);
  if (studioWithMine === null) {
    console.log("skip: get-studio-state tool unavailable through harness bridge — skipped");
  } else {
    const entry = studioWithMine.find((s) => s.name === "mine");
    check(
      Boolean(entry && entry.title === "pluck.wav" && entry.seconds > 0),
      '4c. get-studio-state exposes ownSounds with "mine" (title + seconds)',
      JSON.stringify(studioWithMine),
    );
  }

  await openShelf(frame);
  await frame().click('li.own-row[data-own="mine"] .own-remove');
  const vanished = await until(
    () => frame().evaluate(() => !document.querySelector('li.own-row[data-own="mine"]')),
    8000,
  );
  const sessionAfterRemove = await api.waitFor(
    sessionId,
    /let go of their own sound "mine"/,
    10_000,
    "?peek=1",
  );
  const noHeldNow = !/Own sounds on the listener's device now:.*"mine"/.test(sessionAfterRemove);
  check(
    vanished && noHeldNow && /let go of their own sound "mine"/.test(sessionAfterRemove),
    '4d. after .own-remove, session reports "mine" gone',
    sessionAfterRemove.slice(0, 700),
  );

  const removedReport = await until(async () => {
    const text = await modelReports(page);
    return /let go of their own sound "mine"/.test(text) ? text : false;
  }, 5000);
  check(
    Boolean(removedReport),
    '4e. updateModelContext reports removal of "mine"',
    String(removedReport || (await modelReports(page))).slice(-500),
  );

  if (studioWithMine !== null) {
    const studioAfterRemove = await studioOwnSounds(page);
    check(
      Array.isArray(studioAfterRemove) && studioAfterRemove.length === 0,
      "4f. get-studio-state ownSounds is empty after removal",
      JSON.stringify(studioAfterRemove),
    );
  }

  // ── 5. Carry in code + reload with no held sound under real STRUDEL_CSP ────
  await openShelf(frame);
  await frame().locator("#own-file").setInputFiles({
    name: "pluck.wav",
    mimeType: "audio/wav",
    buffer: PLUCK_WAV,
  });
  await frame().waitForSelector('li.own-row[data-own="mine"]', { timeout: 15_000 });
  await frame().evaluate(() => {
    globalThis.__player.code = 's("mine*4")';
  });
  await openShelf(frame);
  await frame().click('li.own-row[data-own="mine"] .own-carry');

  const carriedCode = await until(
    () =>
      frame().evaluate(() => {
        const code = globalThis.__player?.code ?? "";
        return code.startsWith("samples({ mine:") ? code : false;
      }),
    8000,
  );
  const firstLine = typeof carriedCode === "string" ? carriedCode.split("\n")[0] ?? "" : "";
  check(
    typeof carriedCode === "string" &&
      firstLine.startsWith("samples({ mine:") &&
      firstLine.includes("data:audio/wav;base64,") &&
      carriedCode.length < MAX_SOURCE_CHARS,
    `5a. .own-carry prepends inline data:audio/wav;base64 sample under ${MAX_SOURCE_CHARS} chars (${typeof carriedCode === "string" ? carriedCode.length : 0} chars)`,
    firstLine.slice(0, 120),
  );

  await frame().click('li.own-row[data-own="mine"] .own-remove');
  await until(() => frame().evaluate(() => !document.querySelector('li.own-row[data-own="mine"]')), 8000);
  const cleared = await clearSoundsDb(page);
  if (cleared !== "deleted" && cleared !== "no-idb") {
    fail(`5b. could not clear IndexedDB "music-studio-sounds" (${cleared})`);
  }

  ({ frame } = await loadHarness(page, HARNESS, {
    args: { code: typeof carriedCode === "string" ? carriedCode : 's("mine*4")', autoplay: true },
  }));
  await waitForShelfReady(frame);
  await until(() => frame().evaluate(() => globalThis.__player?.playing === true), 20_000);
  const heldAfterClear = await frame().evaluate(() => document.querySelectorAll("li.own-row").length);
  const noticeCarried = await frame().evaluate(() => document.getElementById("own-notice")?.textContent?.trim() ?? "");
  const peakCarried = await measurePeak(frame, 1600);
  const stCarried = await statusInfo(frame);
  const cspCarried = await frame().evaluate(() => globalThis.__cspViolations ?? []);
  check(
    typeof carriedCode === "string" &&
      heldAfterClear === 0 &&
      noticeCarried === "" &&
      peakCarried > 0.02 &&
      !stCarried.isError &&
      stCarried.mistakeHidden,
    `5b. carried data: sample plays audibly after reload with 0 held sounds (peak ${peakCarried.toFixed(3)})`,
    JSON.stringify({ heldAfterClear, noticeCarried, peakCarried, stCarried }),
  );
  check(
    cspCarried.length === 0,
    "5c. zero CSP securitypolicyviolation events while decoding carried data: sample under STRUDEL_CSP",
    cspCarried.join("; "),
  );

  // ── 5d/5e. Second screen joins session with carried sound; deleting line purges /current ──
  const carrySession = await api.create({ seed: 's("mine*4")' });
  ({ frame } = await loadHarness(page, HARNESS, {
    meta: { session: { id: carrySession, origin: ORIGIN } },
    args: { code: 's("mine*4")', autoplay: false },
  }));
  await waitForShelfReady(frame);
  await until(
    () => frame().evaluate(() => document.getElementById("session-badge")?.textContent === "live with Claude"),
    20_000,
  );
  await openShelf(frame);
  await frame().locator("#own-file").setInputFiles({
    name: "pluck.wav",
    mimeType: "audio/wav",
    buffer: PLUCK_WAV,
  });
  await frame().waitForSelector('li.own-row[data-own="mine"]', { timeout: 15_000 });
  await frame().click('li.own-row[data-own="mine"] .own-carry');
  await until(
    () => frame().evaluate(() => (globalThis.__player?.code ?? "").includes("data:audio/wav;base64,")),
    8000,
  );
  await frame().evaluate(() => globalThis.__player.evaluate(true));
  const currentHasCarry = await until(async () => {
    const res = await fetch(`${ORIGIN}/session/${carrySession}/current`);
    if (!res.ok) return false;
    const cur = await res.json();
    return typeof cur?.code === "string" && cur.code.includes("data:audio/wav;base64,");
  }, 10_000);
  check(Boolean(currentHasCarry), "5d-setup. live session /current holds carried data:audio/wav;base64, code");

  const secondCtx = await browser.newContext({ viewport: { width: 1000, height: 900 } });
  try {
    await secondCtx.addInitScript(LEVEL_TAP);
    await secondCtx.addInitScript(CSP_WATCH);
    const secondPage = await secondCtx.newPage();
    secondPage.on("pageerror", (err) => {
      if (!/^ResizeObserver loop/.test(err.message)) pageErrors.push(err.message);
    });
    await secondPage.goto(`${ORIGIN}/s/${carrySession}`);
    const iframeEl = await secondPage.waitForSelector("#stage iframe", { timeout: 25_000 });
    const secondFrame = await iframeEl.contentFrame();
    if (!secondFrame) {
      fail("5d. /s/<carrySession> iframe contentFrame unavailable");
    } else {
      await secondFrame.waitForFunction(
        () =>
          document.getElementById("session-badge")?.textContent === "live with Claude" &&
          (globalThis.__player?.code ?? "").includes("data:audio/wav;base64,"),
        null,
        { timeout: 30_000 },
      );
      await secondFrame.waitForSelector("#own-sounds", { state: "visible", timeout: 25_000 });
      await until(() => secondFrame.evaluate(() => Boolean(globalThis.__player?.ready)), 20_000);
      await secondFrame.click("#play-btn");
      await until(() => secondFrame.evaluate(() => globalThis.__player?.playing === true), 20_000);
      const peakJoin = await measurePeak(() => secondFrame, 1600);
      const stJoin = await statusInfo(() => secondFrame);
      const joinInfo = await secondFrame.evaluate(() => ({
        held: document.querySelectorAll("li.own-row").length,
        notice: document.getElementById("own-notice")?.textContent?.trim() ?? "",
        csp: globalThis.__cspViolations ?? [],
      }));
      check(
        joinInfo.held === 0 &&
          joinInfo.notice === "" &&
          peakJoin > 0.02 &&
          !stJoin.isError &&
          stJoin.mistakeHidden &&
          joinInfo.csp.length === 0,
        `5d. second screen on /s/<id> with empty IndexedDB plays carried sound audibly under CSP (peak ${peakJoin.toFixed(3)})`,
        JSON.stringify({ peakJoin, stJoin, ...joinInfo }),
      );
    }
  } finally {
    await secondCtx.close().catch(() => {});
  }

  // Delete the carry line back to the original programmatic code and re-run.
  await frame().evaluate(() => {
    globalThis.__player.code = 's("mine*4")';
  });
  await frame().evaluate(() => globalThis.__player.evaluate(true));
  const currentCleared = await until(async () => {
    const res = await fetch(`${ORIGIN}/session/${carrySession}/current`);
    if (!res.ok) return false;
    const cur = await res.json();
    return cur?.code === 's("mine*4")';
  }, 10_000);
  check(
    Boolean(currentCleared),
    "5e. deleting the carry line and re-running purges data:audio/wav;base64, from live session /current",
    String(currentCleared),
  );

  await openShelf(frame);
  await frame().click('li.own-row[data-own="mine"] .own-remove');
  await until(() => frame().evaluate(() => !document.querySelector('li.own-row[data-own="mine"]')), 8000);
  const clearedAfterCarry = await clearSoundsDb(page);
  if (clearedAfterCarry !== "deleted" && clearedAfterCarry !== "no-idb") {
    fail(`5e. could not clear IndexedDB "music-studio-sounds" (${clearedAfterCarry})`);
  }

  // ── 6. Stand-in when an own sound is not held ──────────────────────────────
  ({ frame } = await loadHarness(page, HARNESS, {
    args: { code: 's("my_door*4")', autoplay: true },
  }));
  await waitForShelfReady(frame);
  await until(() => frame().evaluate(() => globalThis.__player?.playing === true), 20_000);
  const peakStandIn = await measurePeak(frame, 1600);
  const standIn = await frame().evaluate(() => ({
    held: document.querySelectorAll("li.own-row").length,
    notice: document.getElementById("own-notice")?.textContent?.trim() ?? "",
    status: document.getElementById("status")?.textContent?.trim() ?? "",
    isError: document.getElementById("status")?.classList.contains("error") ?? false,
    mistakeHidden: document.getElementById("mistake")?.hidden ?? true,
  }));
  check(
    standIn.held === 0 &&
      peakStandIn > 0.02 &&
      /my_door/.test(standIn.notice) &&
      /plain knock or tone plays in its place/i.test(standIn.notice) &&
      !standIn.isError &&
      standIn.mistakeHidden,
    `6. missing own sound "my_door" plays audible stand-in (peak ${peakStandIn.toFixed(3)}) and notifies in plain words without error`,
    JSON.stringify({ peakStandIn, ...standIn }),
  );

  // ── 7. Microphone recording (Chromium only) ────────────────────────────────
  if (BROWSER !== "chromium") {
    console.log(`skip: microphone recording requires Chromium fake media stream — skipped on ${BROWSER}`);
  } else {
    ({ frame } = await loadHarness(page, HARNESS, {
      args: { code: 'note("c4").s("sine")', autoplay: true },
    }));
    await waitForShelfReady(frame);
    await until(() => frame().evaluate(() => globalThis.__player?.playing === true), 20_000);
    // Stop playback so AudioContext stays awake while the microphone records cleanly.
    await frame().click("#play-btn");
    await until(() => frame().evaluate(() => globalThis.__player?.playing === false), 5000);
    await openShelf(frame);

    const recVisible = await frame().locator("#own-record").isVisible();
    check(recVisible, "7a. #own-record is visible in Chromium");

    await frame().evaluate(() => { globalThis.__micTracks = []; });
    await frame().click("#own-record");

    let maxLevel = 0;
    let movedTransform = false;
    const recordStart = Date.now();
    for (let t = 0; t < 2500; t += 50) {
      const meter = await frame().evaluate(() => {
        const el = document.getElementById("own-level");
        return {
          level: Number(el?.dataset?.level ?? 0),
          transform: el?.style?.transform ?? "",
        };
      });
      if (meter.level > maxLevel) maxLevel = meter.level;
      const scaleMatch = /scaleX\(([^)]+)\)/.exec(meter.transform);
      if (scaleMatch && Number(scaleMatch[1]) > 0) movedTransform = true;
      if (maxLevel > 0 && movedTransform && Date.now() - recordStart >= 1200) break;
      await sleep(50);
    }
    check(
      maxLevel > 0 || movedTransform,
      `7b. #own-level responds while recording (max data-level ${maxLevel.toFixed(2)}, transform moved: ${movedTransform})`,
    );

    const stopLabel = await frame().locator("#own-record").textContent();
    await frame().click("#own-record"); // Stop early

    const recOutcome = await until(
      () =>
        frame().evaluate(() => {
          const rows = [...document.querySelectorAll("li.own-row")].map((row) => ({
            name: row.getAttribute("data-own") ?? "",
            title: row.querySelector(".own-title")?.textContent?.trim() ?? "",
            meta: row.querySelector(".own-meta")?.textContent?.trim() ?? "",
          }));
          const notice = document.getElementById("own-notice")?.textContent?.trim() ?? "";
          if (rows.length > 0) return { rows, notice };
          if (notice) return { rows, notice };
          return false;
        }),
      10_000,
    );
    const rows = recOutcome ? recOutcome.rows : [];
    const recNotice = recOutcome ? recOutcome.notice : "(timed out waiting for row or notice)";
    check(
      rows.length > 0,
      `7c. stopping recording early adds a new shelf row (${rows[0] ? `${rows[0].name}: ${rows[0].title}, ${rows[0].meta}` : "none"})`,
      `button was "${stopLabel}", notice: "${recNotice}"`,
    );

    const trackStates = await frame().evaluate(() =>
      (globalThis.__micTracks ?? []).map((t) => ({ kind: t.kind, readyState: t.readyState })),
    );
    check(
      trackStates.length > 0 && trackStates.every((t) => t.readyState === "ended"),
      `7d. every MediaStreamTrack is released after recording (${trackStates.length} track(s) ended)`,
      JSON.stringify(trackStates),
    );
  }

  check(pageErrors.length === 0, "no uncaught page errors", pageErrors.join(" | "));
} finally {
  await context.close().catch(() => {});
  await browser.close().catch(() => {});
}

finish();
