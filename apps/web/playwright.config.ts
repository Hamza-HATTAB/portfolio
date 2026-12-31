import { defineConfig } from "@playwright/test"

const baseURL = "http://127.0.0.1:3100"

export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  workers: 3,
  forbidOnly: Boolean(process.env.CI),
  use: {
    baseURL,
    channel: "chromium",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "phone-390", use: { viewport: { width: 390, height: 844 }, hasTouch: true } },
    { name: "tablet-768", use: { viewport: { width: 768, height: 1024 }, hasTouch: true } },
    { name: "desktop-900", use: { viewport: { width: 1440, height: 900 } } },
    { name: "desktop-1440", use: { viewport: { width: 1440, height: 960 } } },
  ],
  webServer: {
    command: "pnpm dev --hostname 127.0.0.1 --port 3100",
    url: baseURL,
    stderr: "pipe",
    timeout: 60_000,
  },
})
