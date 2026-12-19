import { describe, test } from 'vitest';
import { Keypair, Memo, StrKey } from '@stellar/stellar-sdk';
import { buildBatchPayment, buildPayment, MAX_OPERATIONS_PER_TX } from '../transactions/helpers';
import { validatePreSubmissionTx } from '../transactions/validation';
import { jsToScVal, scValToJs } from '../soroban/helpers';
import { mapStellarError } from '../errors/mapper';

// Bind module exports to local constants to avoid Vite module-runner getter overhead in tight loops
const _buildPayment = buildPayment;
const _buildBatchPayment = buildBatchPayment;
const _validatePreSubmissionTx = validatePreSubmissionTx;
const _jsToScVal = jsToScVal;
const _scValToJs = scValToJs;
const _mapStellarError = mapStellarError;

const SOURCE_ACCOUNT = Keypair.random().publicKey();
const DEST_ACCOUNT = Keypair.random().publicKey();
const CONTRACT_ID = StrKey.encodeContract(Buffer.alloc(32, 7));

const BATCH_100_DESTINATIONS = Array.from({ length: MAX_OPERATIONS_PER_TX }, (_, i) => ({
  destination: i % 2 === 0 ? DEST_ACCOUNT : SOURCE_ACCOUNT,
  amount: '1.5000000',
}));

const SINGLE_PAYMENT_TX = buildPayment({
  source: SOURCE_ACCOUNT,
  sourceSequence: '100',
  destination: DEST_ACCOUNT,
  assetCode: 'XLM',
  amount: '10.0000000',
  network: 'testnet',
  memo: Memo.text('bench'),
});
const SINGLE_PAYMENT_XDR = SINGLE_PAYMENT_TX.toXDR();

const BATCH_PAYMENT_TX = buildBatchPayment({
  source: SOURCE_ACCOUNT,
  sourceSequence: '100',
  assetCode: 'XLM',
  destinations: BATCH_100_DESTINATIONS,
  network: 'testnet',
});
const BATCH_PAYMENT_XDR = BATCH_PAYMENT_TX.toXDR();

const ENCODED_I128 = jsToScVal(1_000_000_000_000n, 'i128');
const ENCODED_ADDRESS = jsToScVal(CONTRACT_ID, 'address');
const NESTED_PAYLOAD = {
  sender: SOURCE_ACCOUNT,
  amounts: [100n, 200n, 300n],
  meta: { memo: 'benchmark', active: true },
};
const ENCODED_NESTED = jsToScVal(NESTED_PAYLOAD);

const HORIZON_ERROR = {
  response: {
    data: {
      extras: {
        result_codes: {
          transaction: 'tx_failed',
          operations: ['op_underfunded'],
        },
      },
    },
  },
};

const SOROBAN_SIM_ERROR = {
  id: 'sim-1',
  latestLedger: 123456,
  error: 'HostError: Error(Budget, ExceededLimit) cpu limit exceeded',
};

const FALLBACK_ERROR = new Error('User rejected the request');

describe('Transaction Building', () => {
  test('buildPayment', async ({ bench }) => {
    await bench('buildPayment (single XLM payment)', () => {
      _buildPayment({
        source: SOURCE_ACCOUNT,
        sourceSequence: '100',
        destination: DEST_ACCOUNT,
        assetCode: 'XLM',
        amount: '10.0000000',
        network: 'testnet',
      });
    }).run();
  });

  test('buildBatchPayment (100 ops)', async ({ bench }) => {
    await bench('buildBatchPayment (100 operations)', () => {
      _buildBatchPayment({
        source: SOURCE_ACCOUNT,
        sourceSequence: '100',
        assetCode: 'XLM',
        destinations: BATCH_100_DESTINATIONS,
        network: 'testnet',
      });
    }).run();
  });
});

describe('ScVal Encoding & Decoding', () => {
  test('i128 encode & decode', async ({ bench }) => {
    await bench('jsToScVal (i128)', () => {
      _jsToScVal(1_000_000_000_000n, 'i128');
    }).run();

    await bench('scValToJs (i128)', () => {
      _scValToJs(ENCODED_I128);
    }).run();
  });

  test('address encode & decode', async ({ bench }) => {
    await bench('jsToScVal (address)', () => {
      _jsToScVal(CONTRACT_ID, 'address');
    }).run();

    await bench('scValToJs (address)', () => {
      _scValToJs(ENCODED_ADDRESS);
    }).run();
  });

  test('nested object/array encode & decode', async ({ bench }) => {
    await bench('jsToScVal + scValToJs (nested object/array round-trip)', () => {
      _scValToJs(_jsToScVal(NESTED_PAYLOAD));
    }).run();

    await bench('scValToJs (pre-encoded nested object/array)', () => {
      _scValToJs(ENCODED_NESTED);
    }).run();
  });
});

describe('Error Mapping', () => {
  test('mapStellarError variants', async ({ bench }) => {
    await bench('mapStellarError (Horizon result_codes)', () => {
      _mapStellarError(HORIZON_ERROR);
    }).run();

    await bench('mapStellarError (Soroban simulation error)', () => {
      _mapStellarError(SOROBAN_SIM_ERROR);
    }).run();

    await bench('mapStellarError (fallback Error message)', () => {
      _mapStellarError(FALLBACK_ERROR);
    }).run();
  });
});

describe('XDR Inspection & Pre-Submission Validation', () => {
  test('validatePreSubmissionTx', async ({ bench }) => {
    await bench('validatePreSubmissionTx (single payment XDR string)', () => {
      _validatePreSubmissionTx(SINGLE_PAYMENT_XDR);
    }).run();

    await bench('validatePreSubmissionTx (100-op batch XDR string)', () => {
      _validatePreSubmissionTx(BATCH_PAYMENT_XDR);
    }).run();
  });
});
