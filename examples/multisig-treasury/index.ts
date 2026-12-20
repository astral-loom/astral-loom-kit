import { Keypair, type Transaction } from '@stellar/stellar-sdk';
import { buildPayment, mapStellarError } from 'astral-loom-kit';

/**
 * Verifies how much signer weight has signed a transaction for a known set of
 * signer keys. In a real treasury these weights and the threshold come from the
 * account's on-chain signer configuration and threshold settings.
 */
function verifyThreshold(
  transaction: Transaction,
  signerWeights: ReadonlyMap<string, number>,
  requiredWeight: number,
): { collectedWeight: number; thresholdMet: boolean; signedBy: string[] } {
  const txHash = transaction.hash();
  const signedBy: string[] = [];
  let collectedWeight = 0;

  for (const [publicKey, weight] of signerWeights) {
    const keypair = Keypair.fromPublicKey(publicKey);
    const signed = transaction.signatures.some((signature) =>
      keypair.verify(txHash, signature.signature),
    );
    if (signed) {
      signedBy.push(publicKey);
      collectedWeight += weight;
    }
  }

  return {
    collectedWeight,
    thresholdMet: collectedWeight >= requiredWeight,
    signedBy,
  };
}

async function main(): Promise<void> {
  // Generate demo keys in memory. No secret key is hardcoded or written to disk.
  const treasury = Keypair.random();
  const cosigners = [Keypair.random(), Keypair.random(), Keypair.random()];
  const destination = Keypair.random();
  const signerWeights = new Map<string, number>([
    [treasury.publicKey(), 1],
    ...cosigners.map((signer) => [signer.publicKey(), 1] as const),
  ]);
  const requiredWeight = 2;

  // 1. Build a 2-of-3 treasury payment using the kit transaction builder.
  const transaction = buildPayment({
    source: treasury.publicKey(),
    sourceSequence: '1',
    destination: destination.publicKey(),
    assetCode: 'XLM',
    amount: '25',
    network: 'testnet',
    memo: undefined,
  });

  // 2. Collect signatures one signer at a time from the three possible signers.
  //    Any two of the three signers satisfy the threshold.
  transaction.sign(treasury, cosigners[0]);

  // 3. Verify that the collected signatures satisfy the 2-of-3 threshold.
  const result = verifyThreshold(transaction, signerWeights, requiredWeight);

  console.log('Treasury account:', treasury.publicKey());
  console.log('Payment destination:', destination.publicKey());
  console.log('Amount: 25 XLM');
  console.log('Signer weights:', Object.fromEntries(signerWeights));
  console.log('Required weight:', requiredWeight);
  console.log('Collected weight:', result.collectedWeight);
  console.log('Signed by:', result.signedBy);
  console.log('Threshold met:', result.thresholdMet);
  console.log('Signed transaction XDR:');
  console.log(transaction.toXDR());

  if (!result.thresholdMet) {
    throw new Error('Collected signatures do not meet the treasury threshold.');
  }
}

main().catch((error: unknown) => {
  const mapped = mapStellarError(error);
  console.error(`[${mapped.code}] ${mapped.message}`);
  process.exitCode = 1;
});
