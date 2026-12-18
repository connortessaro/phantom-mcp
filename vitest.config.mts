import { defineConfig } from 'vitest/config';

const PROPERTY_RUNS = Number(process.env.PROPERTY_RUNS ?? 100);
const MILLISECONDS_ALLOWED_PER_PROPERTY_RUN = 50;

export default defineConfig({
  test: {
    testTimeout: Math.max(5_000, PROPERTY_RUNS * MILLISECONDS_ALLOWED_PER_PROPERTY_RUN) || 5_000,
    setupFiles: ['./test/helpers/property-runs.ts'],
  },
});
