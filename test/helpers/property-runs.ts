import fc from 'fast-check';

const GENERATED_CASES_PER_PROPERTY_BY_DEFAULT = 100;

const requestedCases = process.env.PROPERTY_RUNS === undefined ? GENERATED_CASES_PER_PROPERTY_BY_DEFAULT : Number(process.env.PROPERTY_RUNS);

if (!Number.isInteger(requestedCases) || requestedCases < 1) {
  throw new Error(`PROPERTY_RUNS must be a whole number of at least 1, not "${process.env.PROPERTY_RUNS}".`);
}

fc.configureGlobal({ numRuns: requestedCases });
