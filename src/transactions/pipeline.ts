import {
  Account,
  Asset,
  BASE_FEE,
  Contract,
  Operation,
  Transaction,
  TransactionBuilder,
  xdr,
} from '@stellar/stellar-sdk';
import { getNetwork } from '../network/config';
import { mapStellarError, StellarErrorCode, StellarKitError } from '../errors';
import { applyPreconditions, MAX_OPERATIONS_PER_TX } from './helpers';
import type {
  BuildCreateAccountParams,
  BuildPaymentParams,
  BuildTrustlineParams,
  CommonTxParams,
} from './helpers';

export type TransactionPipelineParams = CommonTxParams;
type Payment = Omit<BuildPaymentParams, keyof CommonTxParams>;
type CreateAccount = Omit<BuildCreateAccountParams, keyof CommonTxParams>;
type Trustline = Omit<BuildTrustlineParams, keyof CommonTxParams>;

/** Fluent unsigned builder. Each build uses a fresh Account, so repeated builds keep the sequence. */
export class TransactionPipeline {
  private readonly operations: xdr.Operation[] = [];
  private readonly params: TransactionPipelineParams;

  constructor(params: TransactionPipelineParams) {
    this.params = {
      ...params,
      preconditions:
        params.preconditions === undefined
          ? undefined
          : {
              ...params.preconditions,
              ledgerBounds:
                params.preconditions.ledgerBounds === undefined
                  ? undefined
                  : { ...params.preconditions.ledgerBounds },
              extraSigners:
                params.preconditions.extraSigners === undefined
                  ? undefined
                  : [...params.preconditions.extraSigners],
            },
    };
  }

  private append(build: () => xdr.Operation): this {
    try {
      return this.addOperation(build());
    } catch (error) {
      throw mapStellarError(error);
    }
  }

  addOperation(operation: xdr.Operation): this {
    try {
      if (this.operations.length >= MAX_OPERATIONS_PER_TX)
        throw new StellarKitError(
          StellarErrorCode.TRANSACTION_TOO_LARGE,
          'A transaction pipeline supports at most 100 operations.',
        );
      if (!(operation instanceof xdr.Operation))
        throw new StellarKitError(
          StellarErrorCode.INVALID_INPUT,
          'Expected a Stellar XDR Operation.',
        );
      this.operations.push(xdr.Operation.fromXDR(operation.toXDR()));
      return this;
    } catch (error) {
      throw mapStellarError(error);
    }
  }

  payment(params: Payment): this {
    return this.append(() => {
      const native =
        ['xlm', 'native'].includes(params.assetCode.trim().toLowerCase()) && !params.assetIssuer;
      if (!native && !params.assetIssuer)
        throw new StellarKitError(
          StellarErrorCode.INVALID_INPUT,
          'Non-native payment assets require an issuer.',
        );
      return Operation.payment({
        destination: params.destination,
        amount: params.amount,
        asset: native ? Asset.native() : new Asset(params.assetCode.trim(), params.assetIssuer!),
      });
    });
  }
  createAccount(params: CreateAccount): this {
    return this.append(() => Operation.createAccount(params));
  }
  trustline(params: Trustline): this {
    return this.append(() =>
      Operation.changeTrust({
        asset: new Asset(params.assetCode, params.assetIssuer),
        ...(params.limit !== undefined ? { limit: params.limit } : {}),
      }),
    );
  }
  manageData(params: Parameters<typeof Operation.manageData>[0]): this {
    return this.append(() => Operation.manageData(params));
  }
  setOptions(params: Parameters<typeof Operation.setOptions>[0]): this {
    return this.append(() => Operation.setOptions(params));
  }
  invokeContract(params: { contractId: string; method: string; args?: xdr.ScVal[] }): this {
    return this.append(() => {
      if (!params.method.trim())
        throw new StellarKitError(
          StellarErrorCode.INVALID_INPUT,
          'Contract method must not be empty.',
        );
      return new Contract(params.contractId).call(params.method.trim(), ...(params.args ?? []));
    });
  }

  build(): Transaction {
    try {
      if (!this.operations.length)
        throw new StellarKitError(
          StellarErrorCode.INVALID_INPUT,
          'Cannot build an empty transaction pipeline.',
        );
      const p = this.params;
      const fee = p.fee ?? BASE_FEE;
      if (
        !/^\d+$/.test(fee) ||
        BigInt(fee) <= 0n ||
        BigInt(fee) * BigInt(this.operations.length) > 0xffffffffn
      )
        throw new StellarKitError(
          StellarErrorCode.INVALID_INPUT,
          'Scaled transaction fee must be a positive uint32.',
        );
      const builder = new TransactionBuilder(new Account(p.source, p.sourceSequence), {
        fee,
        networkPassphrase: getNetwork(p.network).networkPassphrase,
      });
      this.operations.forEach((operation) =>
        builder.addOperation(xdr.Operation.fromXDR(operation.toXDR())),
      );
      if (p.memo) builder.addMemo(p.memo);
      const tx = applyPreconditions(builder, p.preconditions, p.timeout).build();
      // Soroban host invocations are single-operation envelopes under Stellar protocol rules.
      if (
        tx.operations.length > 1 &&
        tx.operations.some((operation) => operation.type === 'invokeHostFunction')
      )
        throw new StellarKitError(
          StellarErrorCode.INVALID_INPUT,
          'A Soroban invocation must be the only operation in its transaction.',
        );
      return tx;
    } catch (error) {
      throw mapStellarError(error);
    }
  }
}

export function createTransactionPipeline(params: TransactionPipelineParams): TransactionPipeline {
  try {
    return new TransactionPipeline(params);
  } catch (error) {
    throw mapStellarError(error);
  }
}
