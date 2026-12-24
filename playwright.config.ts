import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:4173',
    trace: 'retain-on-failure',
    // Existing workspace scenarios exercise an installation that opted into the Laboratory.
    storageState: {
      cookies: [],
      origins: ['http://127.0.0.1:4173', 'http://localhost:4173'].map(origin => ({
        origin,
        localStorage: [{ name: 'companion:workspace-visibility:v1',
          value: JSON.stringify({ laboratory: true, radar: true, observability: true }) },
          { name: 'companion-correcteur:network-capture:v1', value: 'true' }],
      })),
    },
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'webkit',
      testMatch: [
        '**/gradebook.spec.ts', '**/voice-notebook.spec.ts', '**/network-inspector.spec.ts',
        '**/application-theme.spec.ts', '**/teacher-navigation-accessibility.spec.ts', '**/subcriterion-review.spec.ts',
        '**/continuity-scan-probe.spec.ts', '**/correction-mixed-methods.spec.ts', '**/lab-configuration-promotion.spec.ts', '**/radar-promotion.spec.ts', '**/radar-saved-configuration.spec.ts',
      ],
      use: { ...devices['Desktop Safari'] },
    },
  ],
  webServer: {
    command: 'npm run dev -- --host 127.0.0.1 --port 4173',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
});
