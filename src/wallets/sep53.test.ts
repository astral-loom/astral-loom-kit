import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Keypair } from '@stellar/stellar-sdk';
import { sep53Hash, verifySep53Message } from './sep53';
import { KeypairAdapter } from './keypair';
import { FreighterAdapter } from './adapters';
import { AlbedoAdapter } from './albedo';
import { StellarErrorCode, StellarKitError } from '../errors';

const freighter = vi.hoisted(() => ({
  isConnected: vi.fn(),
  requestAccess: vi.fn(),
  getAddress: vi.fn(),
  signTransaction: vi.fn(),
  signMessage: vi.fn(),
}));
vi.mock('@stellar/freighter-api', () => ({ ...freighter, default: freighter }));

const albedo = vi.hoisted(() => ({ publicKey: vi.fn(), tx: vi.fn(), signMessage: vi.fn() }));
vi.mock('@albedo-link/intent', () => ({ ...albedo, default: albedo }));

// The published SEP-53 test vector.
const VECTOR = {
  secret: 'SAKICEVQLYWGSOJS4WW7HZJWAHZVEEBS527LHK5V4MLJALYKICQCJXMW',
  publicKey: 'GBXFXNDLV4LSWA4VB7YIL5GBD7BVNR22SGBTDKMO2SBZZHDXSKZYCP7L',
  message: 'Hello, World!',
  signature:
    'fO5dbYhXUhBMhe6kId/cuVq/AfEnHRHEvsP8vXh03M1uLpi5e46yO2Q8rEBzu3feXQewcQE5GArp88u6ePK6BA==',
};

async function errorOf(promise: Promise<unknown>): Promise<StellarKitError> {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(StellarKitError);
  return error as StellarKitError;
}

describe('verifySep53Message', () => {
  it('accepts the published SEP-53 vector', () => {
    expect(verifySep53Message(VECTOR)).toBe(true);
  });

  it('hashes the prefixed UTF-8 message', () => {
    const viaKeypair = Keypair.fromSecret(VECTOR.secret).sign(sep53Hash(VECTOR.message));
    expect(Buffer.from(viaKeypair).toString('base64')).toBe(VECTOR.signature);
  });

  it('rejects a tampered message and a wrong public key', () => {
    expect(verifySep53Message({ ...VECTOR, message: 'Hello, World?' })).toBe(false);
    expect(verifySep53Message({ ...VECTOR, publicKey: Keypair.random().publicKey() })).toBe(false);
  });

  it('round-trips non-ASCII UTF-8 text', () => {
    const kp = Keypair.random();
    const message = 'Vote: yes ✓ — ñ 🚀';
    const signature = Buffer.from(kp.signMessage(message)).toString('base64');
    expect(verifySep53Message({ publicKey: kp.publicKey(), message, signature })).toBe(true);
  });

  it.each([
    ['not base64 at all', 'not*base64!'],
    ['too short', Buffer.alloc(32).toString('base64')],
    ['too long', Buffer.alloc(65).toString('base64')],
    ['empty', ''],
  ])('throws INVALID_INPUT for a malformed signature (%s)', (_label, signature) => {
    let error: unknown;
    try {
      verifySep53Message({ ...VECTOR, signature });
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(StellarKitError);
    expect((error as StellarKitError).code).toBe(StellarErrorCode.INVALID_INPUT);
  });

  it('throws INVALID_INPUT for a public key that is not a G address', () => {
    expect(() => verifySep53Message({ ...VECTOR, publicKey: 'GNOTAKEY' })).toThrow(StellarKitError);
  });
});

describe('KeypairAdapter.signMessage', () => {
  it('produces the SEP-53 vector signature', async () => {
    const adapter = new KeypairAdapter(VECTOR.secret);
    await expect(adapter.signMessage(VECTOR.message)).resolves.toBe(VECTOR.signature);
    await expect(adapter.connect()).resolves.toBe(VECTOR.publicKey);
  });

  it('refuses to sign for an address it does not hold', async () => {
    const adapter = new KeypairAdapter(Keypair.fromSecret(VECTOR.secret));
    const error = await errorOf(
      adapter.signMessage('hi', { address: Keypair.random().publicKey() }),
    );
    expect(error.code).toBe(StellarErrorCode.BAD_AUTH);
  });
});

describe('FreighterAdapter.signMessage', () => {
  beforeEach(() => vi.resetAllMocks());
  const kp = Keypair.random();

  it('returns a base64 signature from Freighter v4 and passes the address through', async () => {
    const signature = Buffer.from(kp.signMessage('login')).toString('base64');
    freighter.signMessage.mockResolvedValue({
      signedMessage: signature,
      signerAddress: kp.publicKey(),
    });
    const result = await new FreighterAdapter().signMessage('login', { address: kp.publicKey() });
    expect(result).toBe(signature);
    expect(freighter.signMessage).toHaveBeenCalledWith('login', { address: kp.publicKey() });
    expect(
      verifySep53Message({ publicKey: kp.publicKey(), message: 'login', signature: result }),
    ).toBe(true);
  });

  it('converts a v3 Buffer signature to base64', async () => {
    const raw = Buffer.from(kp.signMessage('login'));
    freighter.signMessage.mockResolvedValue({ signedMessage: raw, signerAddress: kp.publicKey() });
    await expect(new FreighterAdapter().signMessage('login')).resolves.toBe(raw.toString('base64'));
  });

  it('maps a rejection to USER_REJECTED', async () => {
    freighter.signMessage.mockResolvedValue({
      signedMessage: null,
      signerAddress: '',
      error: { code: -4, message: 'The user rejected this request.' },
    });
    const error = await errorOf(new FreighterAdapter().signMessage('login'));
    expect(error.code).toBe(StellarErrorCode.USER_REJECTED);
  });

  it('refuses a signature from a different account than requested', async () => {
    freighter.signMessage.mockResolvedValue({
      signedMessage: Buffer.from(kp.signMessage('login')).toString('base64'),
      signerAddress: kp.publicKey(),
    });
    const error = await errorOf(
      new FreighterAdapter().signMessage('login', { address: Keypair.random().publicKey() }),
    );
    expect(error.code).toBe(StellarErrorCode.BAD_AUTH);
  });
});

describe('AlbedoAdapter.signMessage', () => {
  beforeEach(() => vi.resetAllMocks());
  const kp = Keypair.random();

  it('returns the signature when Albedo signed the SEP-53 hash', async () => {
    albedo.signMessage.mockResolvedValue({
      pubkey: kp.publicKey(),
      original_message: 'gm',
      signed_message: sep53Hash('gm').toString('hex'),
      message_signature: Buffer.from(kp.signMessage('gm')).toString('hex'),
    });
    const result = await new AlbedoAdapter().signMessage('gm', { address: kp.publicKey() });
    expect(albedo.signMessage).toHaveBeenCalledWith({ message: 'gm', pubkey: kp.publicKey() });
    expect(
      verifySep53Message({ publicKey: kp.publicKey(), message: 'gm', signature: result }),
    ).toBe(true);
  });

  it('refuses a signature that does not verify as SEP-53 instead of returning it', async () => {
    albedo.signMessage.mockResolvedValue({
      pubkey: kp.publicKey(),
      original_message: 'gm',
      signed_message: Buffer.from(`${kp.publicKey()}:gm`).toString('hex'),
      message_signature: Buffer.from(kp.sign(Buffer.from(`${kp.publicKey()}:gm`))).toString('hex'),
    });
    const error = await errorOf(new AlbedoAdapter().signMessage('gm'));
    expect(error.code).toBe(StellarErrorCode.INVALID_INPUT);
    expect(error.message).toContain('SEP-53');
  });

  it('maps a rejection to USER_REJECTED', async () => {
    albedo.signMessage.mockRejectedValue(new Error('Action request was rejected by the user'));
    const error = await errorOf(new AlbedoAdapter().signMessage('gm'));
    expect(error.code).toBe(StellarErrorCode.USER_REJECTED);
  });
});
