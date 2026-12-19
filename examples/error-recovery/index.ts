import { mapStellarError, StellarErrorCode, StellarKitError } from 'astral-loom-kit';

interface ErrorScenario {
  label: string;
  error: unknown;
}

const scenarios: ErrorScenario[] = [
  {
    label: 'Archived Soroban data',
    error: {
      restorePreamble: {
        minResourceFee: '1000',
        transactionData: {},
      },
    },
  },
  {
    label: 'Stale account sequence',
    error: {
      response: {
        status: 400,
        data: {
          status: 400,
          extras: {
            result_codes: { transaction: 'tx_bad_seq', operations: [] },
          },
        },
      },
    },
  },
  {
    label: 'Underfunded operation',
    error: {
      response: {
        status: 400,
        data: {
          status: 400,
          extras: {
            result_codes: { transaction: 'tx_failed', operations: ['op_underfunded'] },
          },
        },
      },
    },
  },
];

function recoveryPlan(error: StellarKitError): string {
  switch (error.code) {
    case StellarErrorCode.RESTORE_REQUIRED:
      return 'Simulate the invocation, submit a RestoreFootprint transaction, then rebuild the original call.';
    case StellarErrorCode.BAD_SEQUENCE:
      return 'Reload the source account sequence from Horizon and rebuild the transaction.';
    case StellarErrorCode.INSUFFICIENT_BALANCE:
      return 'Check the source balance and fees, add funds, or reduce the payment amount.';
    default:
      return error.suggestedAction ?? 'Inspect the error and retry only if it is transient.';
  }
}

function main(): void {
  for (const scenario of scenarios) {
    const mapped = mapStellarError(scenario.error);
    console.log(`\n${scenario.label}`);
    console.log(`  code: ${mapped.code}`);
    console.log(`  retryable: ${mapped.isRetryable}`);
    console.log(`  message: ${mapped.message}`);
    console.log(`  recovery: ${recoveryPlan(mapped)}`);
  }
}

main();
