import { describe, expect, it } from 'vitest';
import { Horizon, Keypair, type Transaction } from '@stellar/stellar-sdk';
import { MockHorizonServer, MockSorobanServer, MockWalletAdapter } from './index';
import { StellarErrorCode, StellarKitError, buildPayment, mapStellarError } from '../index';

function paymentTx() {
  return buildPayment({
    source: Keypair.random().publicKey(),
    sourceSequence: '1',
    destination: Keypair.random().publicKey(),
    assetCode: 'XLM',
    amount: '10',
    network: 'testnet',
  });
}

async function expectMappedCode(promise: Promise<unknown>, code: StellarErrorCode): Promise<void> {
  const error = await promise.then(
    () => {
      throw new Error('Expected promise to reject.');
    },
    (reason) => reason,
  );
  const mapped = mapStellarError(error);
  expect(mapped).toBeInstanceOf(StellarKitError);
  expect(mapped.code).toBe(code);
}

describe('testing entrypoint', () => {
  it('exports all three mock helpers', () => {
    expect(new MockWalletAdapter()).toBeInstanceOf(MockWalletAdapter);
    expect(new MockSorobanServer()).toBeInstanceOf(MockSorobanServer);
    expect(new MockHorizonServer()).toBeInstanceOf(MockHorizonServer);
  });
});

describe('MockHorizonServer', () => {
  it('extends Horizon.Server so it can be injected anywhere a Horizon server is accepted', () => {
    const server = new MockHorizonServer({ url: 'https://horizon.example.test' });
    expect(server).toBeInstanceOf(Horizon.Server);
    expect(server.serverURL.toString()).toBe('https://horizon.example.test/');
  });

  describe('accounts and balances', () => {
    it('loads configured accounts with sequence, thresholds, flags, data, and balances', async () => {
      const accountId = Keypair.random().publicKey();
      const issuer = Keypair.random().publicKey();
      const server = new MockHorizonServer({
        ledger: 55,
        accounts: {
          [accountId]: {
            sequence: '123456',
            subentry_count: 2,
            home_domain: 'example.com',
            inflation_destination: issuer,
            last_modified_ledger: 50,
            thresholds: { low_threshold: 1, med_threshold: 2, high_threshold: 3 },
            flags: { auth_required: true, auth_revocable: true },
            data: { hello: 'd29ybGQ=' },
            balances: [
              {
                balance: '42.5000000',
                asset_type: 'credit_alphanum4',
                asset_code: 'USDC',
                asset_issuer: issuer,
                limit: '10000.0000000',
                is_authorized: false,
                is_clawback_enabled: true,
              },
              { balance: '10.0000000', asset_type: 'native' },
              {
                balance: '3.0000000',
                asset_type: 'liquidity_pool_shares',
                liquidity_pool_id: 'pool-id',
              },
            ],
          },
        },
      });

      const account = await server.loadAccount(accountId);

      expect(account).toBeInstanceOf(Horizon.AccountResponse);
      expect(account.accountId()).toBe(accountId);
      expect(account.sequenceNumber()).toBe('123456');
      expect(account.subentry_count).toBe(2);
      expect(account.home_domain).toBe('example.com');
      expect(account.inflation_destination).toBe(issuer);
      expect(account.last_modified_ledger).toBe(50);
      expect(account.thresholds).toEqual({
        low_threshold: 1,
        med_threshold: 2,
        high_threshold: 3,
      });
      expect(account.flags).toEqual({
        auth_immutable: false,
        auth_required: true,
        auth_revocable: true,
        auth_clawback_enabled: false,
      });
      expect(account.data_attr).toEqual({ hello: 'd29ybGQ=' });
      expect(account.num_sponsoring).toBe(0);
      expect(account.num_sponsored).toBe(0);
      expect(account.signers).toEqual([{ key: accountId, weight: 1, type: 'ed25519_public_key' }]);
      expect(account.balances[0]).toMatchObject({
        balance: '42.5000000',
        asset_type: 'credit_alphanum4',
        asset_code: 'USDC',
        asset_issuer: issuer,
        limit: '10000.0000000',
        is_authorized: false,
        is_clawback_enabled: true,
        is_authorized_to_maintain_liabilities: true,
        buying_liabilities: '0.0000000',
        selling_liabilities: '0.0000000',
        last_modified_ledger: 1,
      });
      expect(account.balances[1]).toEqual({
        balance: '10.0000000',
        asset_type: 'native',
        buying_liabilities: '0.0000000',
        selling_liabilities: '0.0000000',
      });
      expect(account.balances[2]).toMatchObject({
        balance: '3.0000000',
        asset_type: 'liquidity_pool_shares',
        liquidity_pool_id: 'pool-id',
      });
      expect(server.calls).toEqual([{ method: 'loadAccount', args: [accountId] }]);
    });

    it('returns sensible defaults for unknown accounts and merges defaultAccount settings', async () => {
      const accountId = Keypair.random().publicKey();
      const server = new MockHorizonServer({
        ledger: 9,
        balances: [{ balance: '100.0000000', asset_type: 'native' }],
        defaultAccount: {
          sequence: '5',
          home_domain: 'default.test',
          thresholds: { low_threshold: 1, med_threshold: 2, high_threshold: 3 },
          flags: { auth_required: true, auth_revocable: true },
          data_attr: { key: 'value' },
        },
        accounts: {
          [accountId]: {
            sequence: '6',
            thresholds: { med_threshold: 8 },
            flags: { auth_required: false },
            sponsor: 'GSPONSOR',
            num_sponsoring: 2,
            num_sponsored: 3,
          },
        },
      });

      const unknown = await server.loadAccount(Keypair.random().publicKey());
      expect(unknown.sequenceNumber()).toBe('5');
      expect(unknown.home_domain).toBe('default.test');
      expect(unknown.balances).toHaveLength(1);
      expect(unknown.balances[0]).toMatchObject({
        asset_type: 'native',
        balance: '100.0000000',
      });

      const configured = await server.loadAccount(accountId);
      expect(configured.sequenceNumber()).toBe('6');
      expect(configured.thresholds.med_threshold).toBe(8);
      expect(configured.thresholds.low_threshold).toBe(1);
      expect(configured.flags.auth_required).toBe(false);
      expect(configured.flags.auth_revocable).toBe(true);
      expect(configured.data_attr).toEqual({ key: 'value' });
      expect(configured.sponsor).toBe('GSPONSOR');
      expect(configured.num_sponsoring).toBe(2);
      expect(configured.num_sponsored).toBe(3);
    });

    it('updates accounts and balances after construction', async () => {
      const accountId = Keypair.random().publicKey();
      const server = new MockHorizonServer();

      server.setAccount(accountId, { sequence: '77', balances: [{ balance: '1' }] });
      const first = await server.loadAccount(accountId);
      expect(first.sequenceNumber()).toBe('77');
      expect(first.balances[0]).toMatchObject({ balance: '1', asset_type: 'native' });

      server.setBalances(accountId, [
        { balance: '2', asset_type: 'native' },
        {
          balance: '4',
          asset_type: 'credit_alphanum12',
          asset_code: 'LONGASSET',
          asset_issuer: Keypair.random().publicKey(),
        },
      ]);
      const second = await server.loadAccount(accountId);
      expect(second.sequenceNumber()).toBe('77');
      expect(second.balances).toHaveLength(2);
      expect(second.balances[1]).toMatchObject({ balance: '4', asset_code: 'LONGASSET' });
    });

    it('throws configured account errors (specific, wildcard, and global) with StellarKitError mapping', async () => {
      const accountId = Keypair.random().publicKey();
      const otherId = Keypair.random().publicKey();
      const notFound = {
        response: {
          data: {
            status: 404,
            title: 'Resource Missing',
          },
        },
      };
      const underfunded = {
        response: {
          data: {
            extras: { result_codes: { operations: ['op_underfunded'] } },
          },
        },
      };
      const server = new MockHorizonServer({
        accountErrors: {
          [accountId]: notFound,
          '*': underfunded,
        },
      });

      await expect(server.loadAccount(accountId)).rejects.toBe(notFound);
      await expectMappedCode(server.loadAccount(accountId), StellarErrorCode.UNKNOWN_ERROR);
      await expectMappedCode(server.loadAccount(otherId), StellarErrorCode.INSUFFICIENT_BALANCE);

      server.setAccountError(otherId, new Error('Insufficient balance'));
      await expectMappedCode(server.loadAccount(otherId), StellarErrorCode.INSUFFICIENT_BALANCE);

      server.setAccountError(otherId, null);
      await expectMappedCode(server.loadAccount(otherId), StellarErrorCode.INSUFFICIENT_BALANCE);

      server.setAccountError('*', null);
      server.setLoadAccountError({ response: { data: { detail: 'No destination' } } });
      await expectMappedCode(server.loadAccount(otherId), StellarErrorCode.UNKNOWN_ERROR);

      server.setLoadAccountError({
        response: { data: { extras: { result_codes: { operations: ['op_no_destination'] } } } },
      });
      await expectMappedCode(server.loadAccount(otherId), StellarErrorCode.NO_DESTINATION);

      server.setLoadAccountError(null);
      await expect(server.loadAccount(otherId)).resolves.toBeInstanceOf(Horizon.AccountResponse);
    });
  });

  describe('feeStats', () => {
    it('returns Horizon-like defaults merged with partial overrides', async () => {
      const defaultServer = new MockHorizonServer({ ledger: 42 });
      await expect(defaultServer.feeStats()).resolves.toMatchObject({
        last_ledger: '42',
        last_ledger_base_fee: '100',
        ledger_capacity_usage: '0.5',
        fee_charged: { max: '100', min: '100', mode: '100', p99: '100' },
        max_fee: { max: '1000', min: '1000', mode: '1000', p99: '1000' },
      });

      const customServer = new MockHorizonServer({
        ledger: 12,
        feeStats: {
          last_ledger: '99',
          ledger_capacity_usage: '0.9',
          fee_charged: { max: '250' },
          max_fee: { p95: '5000' },
        },
      });
      const stats = await customServer.feeStats();
      expect(stats).toMatchObject({
        last_ledger: '99',
        ledger_capacity_usage: '0.9',
        fee_charged: { max: '250', min: '100' },
        max_fee: { p95: '5000', max: '1000', min: '1000' },
      });

      customServer.setFeeStats({
        last_ledger: '100',
        fee_charged: { mode: '300' },
        max_fee: { max: '9000' },
      });
      await expect(customServer.feeStats()).resolves.toMatchObject({
        last_ledger: '100',
        ledger_capacity_usage: '0.9',
        fee_charged: { max: '250', mode: '300' },
        max_fee: { p95: '5000', max: '9000' },
      });
      expect(customServer.callCount('feeStats')).toBe(2);
    });

    it('throws configured feeStats errors with StellarKitError mapping', async () => {
      const rawError = { response: { data: { status: 400, title: 'Transaction Malformed' } } };
      const server = new MockHorizonServer({ feeStatsError: rawError });

      await expect(server.feeStats()).rejects.toBe(rawError);
      await expectMappedCode(server.feeStats(), StellarErrorCode.TRANSACTION_MALFORMED);

      server.setFeeStatsError(null);
      await expect(server.feeStats()).resolves.toHaveProperty('fee_charged');
    });
  });

  describe('operations', () => {
    const accountId = Keypair.random().publicKey();
    const other = Keypair.random().publicKey();
    const operations = [
      {
        id: 'op-1',
        source_account: accountId,
        transaction_hash: 'tx-1',
        ledger: 10,
        type: 'payment',
        type_i: 1,
        from: accountId,
        to: other,
        amount: '5.0000000',
        transaction_successful: true,
      },
      {
        id: 'op-2',
        source_account: other,
        transaction_hash: 'tx-2',
        ledger: 11,
        type: 'payment',
        type_i: 1,
        from: other,
        to: accountId,
        amount: '2.0000000',
        transaction_successful: true,
      },
      {
        id: 'op-3',
        source_account: other,
        transaction_hash: 'tx-3',
        ledger: 11,
        type: 'create_account',
        type_i: 0,
        from: other,
        to: other,
        transaction_successful: false,
      },
    ];

    it('filters operations by account, transaction, ledger, failed flag, order, and limit', async () => {
      const server = new MockHorizonServer({ operations });
      const forAccount = await server.operations().forAccount(accountId).call();
      expect(forAccount.records.map((record) => record.id)).toEqual(['op-1', 'op-2']);

      const forTransaction = await server.operations().forTransaction('tx-2').call();
      expect(forTransaction.records.map((record) => record.id)).toEqual(['op-2']);

      const forLedger = await server.operations().forLedger(11).call();
      expect(forLedger.records.map((record) => record.id)).toEqual(['op-2']);

      const includingFailed = await server.operations().forLedger(11).includeFailed(true).call();
      expect(includingFailed.records.map((record) => record.id)).toEqual(['op-2', 'op-3']);

      const descending = await server.operations().order('desc').limit(2).call();
      expect(descending.records.map((record) => record.id)).toEqual(['op-2', 'op-1']);

      const directAwait = (await server
        .operations()
        .cursor('cursor')
        .join(
          'transactions',
        )) as unknown as Horizon.ServerApi.CollectionPage<Horizon.ServerApi.OperationRecord>;
      expect(directAwait.records).toHaveLength(2);
      expect(server.callCount('operations')).toBe(6);
    });

    it('supports account-scoped operations and dynamic updates', async () => {
      const server = new MockHorizonServer({
        operations,
        operationsByAccount: {
          [accountId]: [{ id: 'scoped', source_account: other, transaction_hash: 'tx-scoped' }],
        },
      });

      const scoped = await server.operations().forAccount(accountId).call();
      expect(scoped.records.map((record) => record.id)).toEqual(['scoped']);

      server.setOperations([{ id: 'replacement', transaction_hash: 'tx-new' }]);
      const updated = await server.operations().call();
      expect(updated.records.map((record) => record.id)).toEqual(['replacement']);

      server.setOperations([{ id: 'other-account-op' }], other);
      const otherScoped = await server.operations().forAccount(other).call();
      expect(otherScoped.records.map((record) => record.id)).toEqual(['other-account-op']);
    });

    it('exposes collection page and operation helper methods', async () => {
      const server = new MockHorizonServer({
        operations: [{ id: 'op-links', transaction_hash: 'tx-links', source_account: accountId }],
      });
      const page = await server.operations().call();
      const record = page.records[0];
      if (!record) throw new Error('Expected an operation record.');

      expect(await page.next()).toEqual({
        records: [],
        next: expect.any(Function),
        prev: expect.any(Function),
      });
      expect((await page.prev()).records).toEqual([]);
      expect(await record.self()).toBe(record);
      expect(await record.succeeds()).toBe(record);
      expect(await record.precedes()).toBe(record);
      expect((await record.effects()).records).toEqual([]);
      expect(await record.transaction()).toEqual({});
      expect(record._links.self.href).toBe('');

      const builder = server.operations().forClaimableBalance('cb').forLiquidityPool('lp');
      const stop = builder.stream();
      expect(typeof stop).toBe('function');
      stop();
    });

    it('throws configured operations errors with StellarKitError mapping', async () => {
      const rawError = {
        response: { data: { extras: { result_codes: { transaction: 'tx_bad_auth' } } } },
      };
      const server = new MockHorizonServer({ operations: [], operationsError: rawError });

      await expect(server.operations().call()).rejects.toBe(rawError);
      await expectMappedCode(server.operations().call(), StellarErrorCode.BAD_AUTH);

      server.setOperationsError(null);
      await expect(server.operations().call()).resolves.toMatchObject({ records: [] });
    });
  });

  describe('submitTransaction', () => {
    it('returns a default Horizon-like response derived from the transaction', async () => {
      const tx = paymentTx();
      const expectedHash = Buffer.from(tx.hash()).toString('hex');
      const server = new MockHorizonServer({ ledger: 77 });

      const response = await server.submitTransaction(tx);

      expect(response).toEqual({
        hash: expectedHash,
        ledger: 77,
        successful: true,
        envelope_xdr: tx.toXDR(),
        result_xdr: '',
        result_meta_xdr: '',
        paging_token: expectedHash,
      });
      expect(server.calls).toEqual([{ method: 'submitTransaction', args: [tx] }]);
    });

    it('records submit options and merges configured responses', async () => {
      const tx = paymentTx();
      const server = new MockHorizonServer({
        ledger: 5,
        submitTransaction: {
          hash: 'custom-hash',
          ledger: 99,
          successful: false,
          result_xdr: 'AAAA',
        },
      });
      const opts = { skipMemoRequiredCheck: true };

      const response = await server.submitTransaction(tx, opts);
      expect(response).toMatchObject({
        hash: 'custom-hash',
        ledger: 99,
        successful: false,
        result_xdr: 'AAAA',
        envelope_xdr: tx.toXDR(),
        paging_token: 'custom-hash',
      });
      expect(server.calls[0]).toEqual({
        method: 'submitTransaction',
        args: [tx, opts],
      });
    });

    it('supports queued responses, async handlers, and explicit overrides', async () => {
      const tx = paymentTx();
      const queuedServer = new MockHorizonServer({
        submitTransaction: [{ hash: 'first' }, { hash: 'second' }],
      });
      await expect(queuedServer.submitTransaction(tx)).resolves.toMatchObject({ hash: 'first' });
      await expect(queuedServer.submitTransaction(tx)).resolves.toMatchObject({ hash: 'second' });
      await expect(queuedServer.submitTransaction(tx)).resolves.toMatchObject({ hash: 'second' });

      queuedServer.queueSubmitResponse({ hash: 'queued' });
      await expect(queuedServer.submitTransaction(tx)).resolves.toMatchObject({ hash: 'queued' });

      const handlerServer = new MockHorizonServer({
        submitTransaction: async (submitted, opts) => ({
          hash: `handler-${submitted.hash().length}`,
          successful: opts?.skipMemoRequiredCheck === true,
        }),
      });
      await expect(
        handlerServer.submitTransaction(tx, { skipMemoRequiredCheck: true }),
      ).resolves.toMatchObject({
        hash: `handler-${tx.hash().length}`,
        successful: true,
      });

      handlerServer.setSubmitResponse({ hash: 'replacement', ledger: 8 });
      await expect(handlerServer.submitTransaction(tx)).resolves.toMatchObject({
        hash: 'replacement',
        ledger: 8,
      });
      handlerServer.setSubmitResponse([{ hash: 'array-one' }, { hash: 'array-two' }]);
      await expect(handlerServer.submitTransaction(tx)).resolves.toMatchObject({
        hash: 'array-one',
      });
      await expect(handlerServer.submitTransaction(tx)).resolves.toMatchObject({
        hash: 'array-two',
      });
    });

    it('handles lightweight transaction doubles without hash or XDR methods', async () => {
      const server = new MockHorizonServer();
      const response = await server.submitTransaction({} as unknown as Transaction);

      expect(response).toMatchObject({
        hash: 'mock-transaction-hash',
        envelope_xdr: '',
        paging_token: 'mock-transaction-hash',
      });
    });

    it('throws configured submit errors with StellarKitError mapping', async () => {
      const rawError = { response: { data: { detail: 'Insufficient balance' } } };
      const server = new MockHorizonServer({ submitError: rawError });

      await expect(server.submitTransaction(paymentTx())).rejects.toBe(rawError);
      await expectMappedCode(
        server.submitTransaction(paymentTx()),
        StellarErrorCode.INSUFFICIENT_BALANCE,
      );

      server.setSubmitError(null);
      await expect(server.submitTransaction(paymentTx())).resolves.toMatchObject({
        successful: true,
      });
    });
  });
});
