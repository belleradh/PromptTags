import { defineConfig } from '@playwright/test';

export default defineConfig({
    testDir: './test/browser',
    fullyParallel: true,
    forbidOnly: !!process.env.CI,
    retries: process.env.CI ? 1 : 0,
    workers: process.env.CI ? 1 : undefined,
    reporter: 'line',
    use: {
        baseURL: 'http://127.0.0.1:4173',
        browserName: 'chromium',
        trace: 'retain-on-failure',
    },
    webServer: {
        command: 'node test/browser/server.js',
        url: 'http://127.0.0.1:4173/test/browser/fixture.html',
        reuseExistingServer: !process.env.CI,
    },
});
