// Playwright config (KT-001): smoke test scaffold via webServer python http.server
// (file:// memblokir fetch/font). Viewport acuan DS: 375x812.
module.exports = {
  testDir: 'tests',
  // Hanya file *.spec.js (Playwright); *.test.js milik vitest.
  testMatch: '**/*.spec.js',
  timeout: 15000,
  webServer: {
    command: 'python3 -m http.server 8095',
    port: 8095,
    reuseExistingServer: true,
  },
  use: {
    baseURL: 'http://localhost:8095',
    headless: true,
    viewport: { width: 375, height: 812 }, // mobile-first acuan utama DS §1
  },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
  reporter: [['list']],
};
