import {
  Account,
  Address,
  BASE_FEE,
  Operation,
  StrKey,
  Transaction,
  TransactionBuilder,
  hash,
  rpc,
  xdr,
} from '@stellar/stellar-sdk';
import { NetworkName, createSorobanServer, getNetwork } from '../network';
import { StellarErrorCode, StellarKitError, mapStellarError } from '../errors';
import { applyPreconditions, type CommonTxParams } from '../transactions/helpers';

const WASM_MAGIC = [0x00, 0x61, 0x73, 0x6d];

export interface BuildUploadWasmTxParams extends CommonTxParams {
  wasm: Uint8Array;
}

export interface BuildDeployContractTxParams extends CommonTxParams {
  deployer: string;
  wasmHash: Uint8Array;
  salt?: Uint8Array;
  constructorArgs?: xdr.ScVal[];
}

export interface PrepareUploadWasmTxParams extends BuildUploadWasmTxParams {
  rpcUrl?: string;
  server?: rpc.Server;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface PrepareDeployContractTxParams extends BuildDeployContractTxParams {
  rpcUrl?: string;
  server?: rpc.Server;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface DeriveContractIdParams {
  deployer: string;
  salt: Uint8Array;
  network: NetworkName;
}

function invalid(message: string): never {
  throw new StellarKitError(StellarErrorCode.INVALID_INPUT, message);
}

function assertWasmBuffer(wasm: Uint8Array): void {
  if (!(wasm instanceof Uint8Array) || wasm.length < 8) {
    invalid('WASM buffer must be a Uint8Array with at least 8 bytes.');
  }
  for (let i = 0; i < WASM_MAGIC.length; i++) {
    if (wasm[i] !== WASM_MAGIC[i]) {
      invalid('WASM buffer must start with the magic bytes 0x00 0x61 0x73 0x6d.');
    }
  }
}

function assertBytes32(value: Uint8Array, label: string): void {
  if (!(value instanceof Uint8Array) || value.length !== 32) {
    invalid(`${label} must be a 32-byte Uint8Array.`);
  }
}

function assertSourceAccount(source: string): void {
  if (!StrKey.isValidEd25519PublicKey(source)) {
    invalid(`Invalid source account key: ${source}`);
  }
}

/**
 * Builds an unsigned Soroban transaction that uploads contract WASM.
 */
export function buildUploadWasmTx(params: BuildUploadWasmTxParams): Transaction {
  try {
    assertWasmBuffer(params.wasm);
    assertSourceAccount(params.source);
    const networkConfig = getNetwork(params.network);
    const builder = new TransactionBuilder(new Account(params.source, params.sourceSequence), {
      fee: params.fee || BASE_FEE,
      networkPassphrase: networkConfig.networkPassphrase,
    }).addOperation(Operation.uploadContractWasm({ wasm: params.wasm }));
    if (params.memo) builder.addMemo(params.memo);
    return applyPreconditions(builder, params.preconditions, params.timeout).build();
  } catch (error) {
    throw mapStellarError(error);
  }
}

/**
 * Builds an unsigned Soroban transaction that deploys a contract from an
 * uploaded WASM hash.
 */
export function buildDeployContractTx(params: BuildDeployContractTxParams): Transaction {
  try {
    if (!StrKey.isValidEd25519PublicKey(params.deployer)) {
      invalid(`Invalid deployer public key: ${params.deployer}`);
    }
    assertBytes32(params.wasmHash, 'wasmHash');
    const salt = params.salt ?? crypto.getRandomValues(new Uint8Array(32));
    assertBytes32(salt, 'salt');
    if (params.constructorArgs !== undefined) {
      if (!Array.isArray(params.constructorArgs)) {
        invalid('constructorArgs must be an array of xdr.ScVal.');
      }
      for (const arg of params.constructorArgs) {
        if (!(arg instanceof xdr.ScVal)) {
          invalid('constructorArgs must contain only xdr.ScVal entries.');
        }
      }
    }
    assertSourceAccount(params.source);
    const networkConfig = getNetwork(params.network);
    const builder = new TransactionBuilder(new Account(params.source, params.sourceSequence), {
      fee: params.fee || BASE_FEE,
      networkPassphrase: networkConfig.networkPassphrase,
    }).addOperation(
      Operation.createCustomContract({
        address: new Address(params.deployer),
        wasmHash: params.wasmHash,
        salt,
        ...(params.constructorArgs ? { constructorArgs: params.constructorArgs } : {}),
      }),
    );
    if (params.memo) builder.addMemo(params.memo);
    return applyPreconditions(builder, params.preconditions, params.timeout).build();
  } catch (error) {
    throw mapStellarError(error);
  }
}

/**
 * Derives the deterministic pre-deployment `C...` contract ID for a deployer
 * address and 32-byte salt on a given network.
 */
export function deriveContractId(params: DeriveContractIdParams): string {
  try {
    if (!StrKey.isValidEd25519PublicKey(params.deployer)) {
      invalid(`Invalid deployer public key: ${params.deployer}`);
    }
    assertBytes32(params.salt, 'salt');
    const networkConfig = getNetwork(params.network);
    const preimage = xdr.HashIdPreimage.envelopeTypeContractId(
      new xdr.HashIdPreimageContractId({
        networkId: hash(networkConfig.networkPassphrase),
        contractIdPreimage: xdr.ContractIdPreimage.contractIdPreimageFromAddress(
          new xdr.ContractIdPreimageFromAddress({
            address: new Address(params.deployer).toScAddress(),
            salt: params.salt,
          }),
        ),
      }),
    );
    return StrKey.encodeContract(Buffer.from(hash(preimage.toXDR())));
  } catch (error) {
    throw mapStellarError(error);
  }
}

async function simulateAndAssemble(
  transaction: Transaction,
  params: Pick<PrepareUploadWasmTxParams, 'network' | 'rpcUrl' | 'server' | 'signal' | 'timeoutMs'>,
): Promise<Transaction> {
  const server = params.server ?? createSorobanServer(params.network, params.rpcUrl);
  const sim = await server.simulateTransaction(transaction);
  if (rpc.Api.isSimulationError(sim)) {
    throw mapStellarError(sim);
  }
  if (rpc.Api.isSimulationRestore(sim)) {
    throw new StellarKitError(
      StellarErrorCode.RESTORE_REQUIRED,
      'Soroban contract data has expired and must be restored before deployment.',
      sim,
    );
  }
  return rpc.assembleTransaction(transaction, sim).build();
}

/**
 * Builds, simulates, and assembles a contract WASM upload transaction.
 */
export async function prepareUploadWasmTx(params: PrepareUploadWasmTxParams): Promise<Transaction> {
  try {
    const unsigned = buildUploadWasmTx(params);
    return await simulateAndAssemble(unsigned, params);
  } catch (error) {
    throw mapStellarError(error);
  }
}

/**
 * Builds, simulates, and assembles a contract deployment transaction.
 */
export async function prepareDeployContractTx(
  params: PrepareDeployContractTxParams,
): Promise<Transaction> {
  try {
    const unsigned = buildDeployContractTx(params);
    return await simulateAndAssemble(unsigned, params);
  } catch (error) {
    throw mapStellarError(error);
  }
}
