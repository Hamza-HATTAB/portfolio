import { defineConfig } from "@playwright/test"

const baseURL = "http://127.0.0.1:3101"

export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  workers: 2,
  forbidOnly: Boolean(process.env.CI),
  use: {
    baseURL,
    channel: "chromium",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "phone-390", use: { viewport: { width: 390, height: 844 }, hasTouch: true } },
    { name: "desktop-900", use: { viewport: { width: 1440, height: 900 } } },
  ],
  webServer: {
    command: "pnpm start --hostname 127.0.0.1 --port 3101",
    url: baseURL,
    stderr: "pipe",
    timeout: 60_000,
  },
})
