import { defineWranglerConfig } from "wrangler/experimental-config";

export default defineWranglerConfig({
  // The recorded instruments. Cloudflare serves these files itself; everything else is the Worker's.
  assetsDirectory: "static",
  rules: [{ type: "Text", globs: ["**/*.html"], fallthrough: true }],
});
