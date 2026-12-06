import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests",
  use: { baseURL: "http://127.0.0.1:4175" },
  webServer: { command: "pnpm dev --host 127.0.0.1 --port 4175", url: "http://127.0.0.1:4175", reuseExistingServer: false },
});
