import { getNetwork, buildPayment, mapStellarError } from 'astral-loom-kit';

async function main() {
  try {
    console.log('Fetching network config for testnet...');
    const network = getNetwork('testnet');
    console.log('Horizon URL:', network.url);
    console.log('Soroban RPC URL:', network.rpcUrl);

    console.log('\nBuilding a payment transaction...');
    const tx = buildPayment({
      source: 'GBIKE5KTLWUGM35AHS4XWDCFJXW3KOOAPOMLGD72JKRSEI7EXCJ2ZBPO',
      sourceSequence: '1234567890',
      destination: 'GAXZZRBJFU22FOOXQFEUBQDNPANK2RL2IER2T4RG5RLMM32ZG3KISGVD',
      assetCode: 'XLM',
      amount: '10.5',
      network: 'testnet',
    });

    console.log('Transaction built successfully!');
    console.log('XDR:', tx.toEnvelope().toXDR('base64'));

    console.log('\nDemonstrating structured error mapping...');
    buildPayment({
      source: 'GBIKE5KTLWUGM35AHS4XWDCFJXW3KOOAPOMLGD72JKRSEI7EXCJ2ZBPO',
      sourceSequence: '1',
      destination: 'GAXZZRBJFU22FOOXQFEUBQDNPANK2RL2IER2T4RG5RLMM32ZG3KISGVD',
      assetCode: 'XLM',
      amount: '-5.0',
      network: 'testnet',
    });
  } catch (error) {
    const mappedError = mapStellarError(error);
    console.error(`Caught mapped error [${mappedError.code}]:`, mappedError.message);
  }
}

main();
