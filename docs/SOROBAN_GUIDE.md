# From a simulated read to a confirmed write

Use a funded testnet source and a deployed contract on the same network.
A Stellar Asset Contract (SAC) exposes a classic asset through a contract ID.
Use the ID for the chosen network. A trustline may still be required for the
recipient of a non-native asset. Token amounts use integer base units.

```mermaid
flowchart LR
  build["Build invocation"] --> sim["Simulate"]
  sim --> read["Decode read result"]
  sim --> restore["Restore archived entries"]
  restore --> fresh["Reload source sequence"]
  fresh --> build
  sim --> assemble["Assemble fees and footprint"]
  assemble --> sign["Wallet approval"]
  sign --> poll["Submit and poll"]
  poll --> events["Inspect confirmed events"]
```

## Read a balance

```ts
import { jsToScVal, readContract } from 'astral-loom-kit';

export function balance(contractId: string, owner: string) {
  return readContract<bigint>({
    contractId,
    method: 'balance',
    network: 'testnet',
    args: [jsToScVal(owner, 'address')],
  });
}
```

Simulation does not persist changes. The generic parameter describes the expected
return type. Check the contract interface before using the result.

## Write with a source-account signature

```ts
import {
  createSorobanServer,
  jsToScVal,
  prepareContractTx,
  submitAndPollTx,
  type WalletAdapter,
} from 'astral-loom-kit';

export async function transfer(
  wallet: WalletAdapter,
  contractId: string,
  to: string,
  amount: bigint,
) {
  if (amount <= 0n) throw new RangeError('Expected positive base units');
  const network = 'testnet';
  const source = await wallet.connect();
  const server = createSorobanServer(network);
  const account = await server.getAccount(source);
  const transaction = await prepareContractTx({
    network,
    server,
    source,
    sourceSequence: account.sequenceNumber(),
    contractId,
    method: 'transfer',
    args: [jsToScVal(source, 'address'), jsToScVal(to, 'address'), jsToScVal(amount, 'i128')],
  });
  const signed = await wallet.signTransaction(transaction, network);
  return submitAndPollTx({ transaction: signed, network, server, maxAttempts: 30 });
}
```

Preparation builds the invocation, simulates it and calls the SDK assembler.
Review resource fees, operations and authorization entries before signing.
Other authorizers may need separate entry signatures. A polling timeout is
ambiguous. Look up the transaction hash before retrying.

## Collect signatures from several parties

When a simulation returns auth entries for addresses other than the source
account, `signAuthEntriesForTx` signs each with its own signer: a `Keypair`, or
a callback that receives the preimage and returns the signature, as a wallet's
`signAuthEntry` does. Entries are signed in order. Source-account entries and
entries that are already signed are left as they are. Every required signer is
checked first, so a missing one fails with `BAD_AUTH` naming each address. The
expiration defaults to the simulation's ledger plus 100.

```ts
import { signAuthEntriesForTx } from 'astral-loom-kit';

const auth = await signAuthEntriesForTx({
  simulation,
  signers: { [buyer]: buyerKeypair, [seller]: sellerCallback },
  network: 'testnet',
});
```

## Restore archived entries

`readContract` and `prepareContractTx` surface `RESTORE_REQUIRED`.
For a manual path, build the original invocation with `buildInvokeContractTx`
and pass it to the following helper. The SDK restore operation uses the
preamble footprint and resource fee. Review that fee before approving.

```ts
import { BASE_FEE, Operation, TransactionBuilder, type Transaction } from '@stellar/stellar-sdk';
import {
  createSorobanServer,
  getNetwork,
  simulateContractCall,
  submitAndPollTx,
  type WalletAdapter,
} from 'astral-loom-kit';

export async function restore(wallet: WalletAdapter, transaction: Transaction) {
  const network = 'testnet';
  const server = createSorobanServer(network);
  const sim = await simulateContractCall({ transaction, server, network });
  if (sim.status !== 'restore') return;
  const source = await server.getAccount(transaction.source);
  const { minResourceFee, transactionData } = sim.restorePreamble;
  const tx = new TransactionBuilder(source, {
    fee: (BigInt(BASE_FEE) + BigInt(minResourceFee)).toString(),
    networkPassphrase: getNetwork(network).networkPassphrase,
  })
    .setSorobanData(transactionData.build())
    .addOperation(Operation.restoreFootprint({}))
    .setTimeout(120)
    .build();
  const signed = await wallet.signTransaction(tx, network);
  return submitAndPollTx({ transaction: signed, server, network });
}
```

Wait for successful restoration, reload the account and prepare the original
call again. The restore consumed a sequence number.

## Follow events

Query the SDK server from the confirmed ledger. Filter the returned events by
transaction hash, decode topics and values with `scValToJs`, and persist a
pagination cursor after processing. Simulated events are previews.

```ts
import { createSorobanServer } from 'astral-loom-kit';

export function events(contractId: string, ledger: number) {
  return createSorobanServer('testnet').getEvents({
    startLedger: ledger,
    filters: [{ type: 'contract', contractIds: [contractId] }],
  });
}
```

See [wallet adapters](WALLET_ADAPTERS.md) and [module boundaries](ARCHITECTURE.md).
