import { defineConfig } from "@playwright/test";

/**
 * The real booking proof (spec 0004, AC-15): drives the deployed preview alias
 * with Razorpay's real test checkout. Kept apart from playwright.config.ts so
 * the normal checks never need provider secrets. Vercel Deployment Protection
 * stays on; the bypass secret goes in a header.
 */
const baseURL = process.env.PREVIEW_URL;
const bypass = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;

export default defineConfig({
  testDir: "./e2e-preview",
  testMatch: "**/*.spec.ts",
  fullyParallel: false,
  workers: 1,
  // Razorpay's pages can be slow or flaky, so the proof retries twice.
  retries: 2,
  timeout: 180_000,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL,
    trace: "retain-on-failure",
    extraHTTPHeaders: bypass ? { "x-vercel-protection-bypass": bypass } : {},
  },
  projects: [{ name: "chromium", use: { browserName: "chromium" } }],
});
