import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "cloudflare:workers": fileURLToPath(new URL("test/workers-stub.ts", import.meta.url)) } },
  // inlined, so that the test's node:crypto mock reaches it
  test: { server: { deps: { inline: ["@pretendonetwork/boss-crypto"] } } },
});
