import { Asset, StrKey } from '@stellar/stellar-sdk';
import {
  createSorobanServer,
  formatTokenAmount,
  getNetwork,
  jsToScVal,
  mapStellarError,
  parseTokenAmount,
  prepareContractTx,
  readContract,
} from 'astral-loom-kit';

const network = 'testnet';

function requirePublicKey(envName: string): string {
  const value = process.env[envName]?.trim();
  if (!value || !StrKey.isValidEd25519PublicKey(value)) {
    throw new Error(`${envName} must be set to a valid Stellar G... public key.`);
  }
  return value;
}

function resolveAsset(): Asset {
  const code = process.env.ASSET_CODE?.trim();
  const issuer = process.env.ASSET_ISSUER?.trim();
  if (!code) {
    return Asset.native();
  }
  if (!issuer || !StrKey.isValidEd25519PublicKey(issuer)) {
    throw new Error('ASSET_ISSUER must be a valid G... public key when ASSET_CODE is set.');
  }
  return new Asset(code, issuer);
}

async function main(): Promise<void> {
  const source = requirePublicKey('STELLAR_SOURCE');
  const destination = process.env.STELLAR_DESTINATION?.trim()
    ? requirePublicKey('STELLAR_DESTINATION')
    : source;
  const asset = resolveAsset();
  const contractId = asset.contractId(getNetwork(network).networkPassphrase);
  const server = createSorobanServer(network);

  // 1. Read SAC decimals and the owner's balance through simulation.
  const rawDecimals = await readContract<number | bigint>({
    contractId,
    method: 'decimals',
    network,
    server,
  });
  const decimals = Number(rawDecimals);
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 36) {
    throw new Error(`Unexpected SAC decimals value: ${String(rawDecimals)}`);
  }
  const balance = await readContract<bigint>({
    contractId,
    method: 'balance',
    network,
    server,
    args: [jsToScVal(source, 'address')],
  });

  console.log(`SAC contract: ${contractId}`);
  console.log(`Decimals: ${decimals}`);
  console.log(`Balance of ${source}: ${formatTokenAmount(balance, decimals)}`);

  // 2. Prepare (build + simulate + assemble) an unsigned SAC transfer for signing.
  const humanAmount = process.env.TRANSFER_AMOUNT?.trim() ?? '1';
  const baseUnits = parseTokenAmount(humanAmount, decimals);
  const account = await server.getAccount(source);
  const prepared = await prepareContractTx({
    network,
    server,
    source,
    sourceSequence: account.sequenceNumber(),
    contractId,
    method: 'transfer',
    args: [
      jsToScVal(source, 'address'),
      jsToScVal(destination, 'address'),
      jsToScVal(baseUnits, 'i128'),
    ],
  });

  console.log(`Prepared transfer of ${humanAmount} to ${destination}.`);
  console.log('Unsigned transaction XDR (sign with your wallet before submitting):');
  console.log(prepared.toXDR());
}

main().catch((error: unknown) => {
  const mapped = mapStellarError(error);
  console.error(`[${mapped.code}] ${mapped.message}`);
  if (mapped.suggestedAction) console.error(`Next step: ${mapped.suggestedAction}`);
  process.exitCode = 1;
});
