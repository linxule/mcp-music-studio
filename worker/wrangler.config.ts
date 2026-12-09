import { defineWranglerConfig } from "wrangler/experimental-config";

export default defineWranglerConfig({
  // Share one copy of abcjs across the Worker and the parent package.
  alias: { abcjs: "./node_modules/abcjs" },
  rules: [{ type: "Text", globs: ["**/*.html"], fallthrough: true }],
});
