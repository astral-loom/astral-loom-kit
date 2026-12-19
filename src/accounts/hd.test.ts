import { describe, it, expect } from 'vitest';
import { derivePath, deriveStellarKeypairFromSeed } from './hd';
import { StellarErrorCode, StellarKitError } from '../errors';

function hexToBytes(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

const SEP_0005_TEST_1_SEED =
  'e4a5a632e70943ae7f07659df1332160937fad82587216a4c64315a0fb39497ee4a01f76ddab4cba68147977f3a147b6ad584c41808e8238a07f6cc4b582f186';

const SEP_0005_TEST_5_SEED =
  '5eb00bbddcf069084889a8ab9155568165f5c453ccb85e70811aaed6f6da5fc19a5ac40b389cd370d086206dec8aa6c43daea6690f20ad3d8d48b2d2ce9e38e4';

describe('SEP-0005 HD key derivation', () => {
  it('matches official SEP-0005 test vector 1 accounts 0 to 2', async () => {
    const seed = hexToBytes(SEP_0005_TEST_1_SEED);
    const expected = [
      {
        publicKey: 'GDRXE2BQUC3AZNPVFSCEZ76NJ3WWL25FYFK6RGZGIEKWE4SOOHSUJUJ6',
        secret: 'SBGWSG6BTNCKCOB3DIFBGCVMUPQFYPA2G4O34RMTB343OYPXU5DJDVMN',
      },
      {
        publicKey: 'GBAW5XGWORWVFE2XTJYDTLDHXTY2Q2MO73HYCGB3XMFMQ562Q2W2GJQX',
        secret: 'SCEPFFWGAG5P2VX5DHIYK3XEMZYLTYWIPWYEKXFHSK25RVMIUNJ7CTIS',
      },
      {
        publicKey: 'GAY5PRAHJ2HIYBYCLZXTHID6SPVELOOYH2LBPH3LD4RUMXUW3DOYTLXW',
        secret: 'SDAILLEZCSA67DUEP3XUPZJ7NYG7KGVRM46XA7K5QWWUIGADUZCZWTJP',
      },
    ];

    for (let index = 0; index < expected.length; index += 1) {
      const keypair = await deriveStellarKeypairFromSeed(seed, index);
      expect(keypair.publicKey()).toBe(expected[index]!.publicKey);
      expect(keypair.secret()).toBe(expected[index]!.secret);
    }
  });

  it('matches official SEP-0005 test vector 5 account 0', async () => {
    const seed = hexToBytes(SEP_0005_TEST_5_SEED);
    const keypair = await deriveStellarKeypairFromSeed(seed, 0);
    expect(keypair.publicKey()).toBe('GB3JDWCQJCWMJ3IILWIGDTQJJC5567PGVEVXSCVPEQOTDN64VJBDQBYX');
    expect(keypair.secret()).toBe('SBUV3MRWKNS6AYKZ6E6MOUVF2OYMON3MIUASWL3JLY5E3ISDJFELYBRZ');
  });

  it('derives the same keypair through derivePath', async () => {
    const seed = hexToBytes(SEP_0005_TEST_1_SEED);
    const fromPath = await derivePath(seed, "m/44'/148'/0'");
    const fromHelper = await deriveStellarKeypairFromSeed(seed, 0);
    expect(fromPath.publicKey()).toBe(fromHelper.publicKey());
    expect(fromPath.secret()).toBe(fromHelper.secret());
  });

  it('supports additional hardened account indices', async () => {
    const seed = hexToBytes(SEP_0005_TEST_1_SEED);
    const keypair = await deriveStellarKeypairFromSeed(seed, 9);
    expect(keypair.publicKey()).toBe('GBTVYYDIYWGUQUTKX6ZMLGSZGMTESJYJKJWAATGZGITA25ZB6T5REF44');
    expect(keypair.secret()).toBe('SCJGVMJ66WAUHQHNLMWDFGY2E72QKSI3XGSBYV6BANDFUFE7VY4XNXXR');
  });

  it.each([
    ['invalid path without master marker', "44'/148'/0'"],
    ['non-hardened purpose segment', "m/44/148'/0'"],
    ['non-hardened account segment', "m/44'/148'/0"],
    ['negative index', "m/44'/148'/-1'"],
    ['non-numeric segment', "m/44'/abc'/0'"],
    ['index above hardened range', "m/2147483648'"],
    ['trailing slash', "m/44'/148'/0'/"],
  ])('rejects %s with StellarKitError', async (_label, path) => {
    const seed = hexToBytes(SEP_0005_TEST_5_SEED);
    await expect(derivePath(seed, path)).rejects.toBeInstanceOf(StellarKitError);
    await expect(derivePath(seed, path)).rejects.toMatchObject({
      code: StellarErrorCode.VALIDATION_ERROR,
    });
  });

  it.each([-1, 1.5, 2147483648, Number.NaN])('rejects invalid account index %s', async (index) => {
    const seed = hexToBytes(SEP_0005_TEST_5_SEED);
    await expect(deriveStellarKeypairFromSeed(seed, index)).rejects.toMatchObject({
      name: 'StellarKitError',
      code: StellarErrorCode.VALIDATION_ERROR,
    });
  });

  it('rejects seeds with invalid lengths', async () => {
    await expect(deriveStellarKeypairFromSeed(new Uint8Array(15), 0)).rejects.toMatchObject({
      name: 'StellarKitError',
      code: StellarErrorCode.VALIDATION_ERROR,
    });
    await expect(deriveStellarKeypairFromSeed(new Uint8Array(65), 0)).rejects.toBeInstanceOf(
      StellarKitError,
    );
  });

  it('rejects non-Uint8Array seeds', async () => {
    await expect(
      deriveStellarKeypairFromSeed('not bytes' as unknown as Uint8Array, 0),
    ).rejects.toMatchObject({
      name: 'StellarKitError',
      code: StellarErrorCode.VALIDATION_ERROR,
    });
  });
});
