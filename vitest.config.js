// @ts-check
import { defineConfig } from 'vitest/config';

// Two projects (CONTRIBUTING.md, "Testing"):
//   unit         every *.test.ts (and the scripts' *.test.mjs): logic and feature tests against fakes.
//                `npm test`, and CI.
//   integration  *.integration.test.ts against the throwaway dev BookOrbit (dev/README.md).
//                `npm run test:integration` only, never in PR CI. Never against the real server.
export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'unit',
          include: ['src/**/*.test.ts', 'scripts/**/*.test.mjs'],
          setupFiles: ['src/testing/setup/logs.ts'],
          // scripts/roadmap.mjs only draws the roadmap images: no tests (CONTRIBUTING.md, "Issues and labels").
          exclude: ['src/**/*.integration.test.ts', 'scripts/roadmap*'],
        },
      },
      {
        test: {
          name: 'integration',
          include: ['src/**/*.integration.test.ts'],
          globalSetup: ['src/testing/integration/global-setup.ts'],
          setupFiles: ['src/testing/setup/logs.ts'],
          // The tests share one server, so run the files one at a time.
          fileParallelism: false,
          testTimeout: 30_000,
        },
      },
    ],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      // src/index.ts only starts main(): startup glue with nothing to unit-test.
      exclude: ['src/**/*.test.ts', 'src/testing/**', 'src/index.ts'],
      reporter: ['text', 'html', 'lcov'],
      // CI runs `npm run test:coverage` and fails below these. No floor on functions while the
      // notImplemented placeholders count against it. Refining the rules: #57.
      thresholds: { statements: 80, branches: 80, lines: 80 },
    },
  },
});
