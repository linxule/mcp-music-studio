// The browser the acceptance checks run in: Chromium by default, WebKit
// (Safari's engine) with BROWSER=webkit. Chromium-only flags are dropped for
// WebKit, which plays audio without a gesture flag in headless mode.
import { chromium, webkit } from "playwright";

export const BROWSER = process.env.BROWSER === "webkit" ? "webkit" : "chromium";

/** An inline player is as high as the screen allows (src/frame-size.ts). Chromium's is the window here; WebKit has the computer's, and a server's is 800 by 600. */
const SCREEN = { width: 1512, height: 982 };
/** A server has no loudspeaker, and WebKit says then that it has no channels: Strudel cannot count from there. */
function asIfHeard() {
  const { prototype } = AudioDestinationNode, most = Object.getOwnPropertyDescriptor(prototype, "maxChannelCount"), count = Object.getOwnPropertyDescriptor(AudioNode.prototype, "channelCount");
  Object.defineProperty(prototype, "maxChannelCount", { configurable: true, get() { return most.get.call(this) || 2; } });
  Object.defineProperty(prototype, "channelCount", { configurable: true, get() { return count.get.call(this) || 2; }, set(n) { if (most.get.call(this)) count.set.call(this, n); } });
}

export const engine = {
  async launch({ args, ...options } = {}) {
    if (BROWSER === "chromium") return chromium.launch({ args, ...options });
    const browser = await webkit.launch(options), make = browser.newContext.bind(browser);
    browser.newContext = async (how = {}) => {
      const context = await make({ ...(how.viewport === null ? {} : { screen: SCREEN }), ...how });
      await context.addInitScript(asIfHeard);
      return context;
    };
    browser.newPage = async (how) => {
      const context = await browser.newContext(how), page = await context.newPage();
      page.once("close", () => context.close().catch(() => {}));
      return page;
    };
    return browser;
  },
};
