import { Memo } from '@stellar/stellar-sdk';
import { mapStellarError, StellarErrorCode, StellarKitError } from '../errors';

export type MemoInput =
  | { type: 'none' }
  | { type: 'text'; value: string }
  | { type: 'id'; value: string | bigint | number }
  | { type: 'hash' | 'return'; value: string | Uint8Array };

function invalid(message: string): never {
  throw new StellarKitError(StellarErrorCode.INVALID_INPUT, message);
}

/** Build an SDK memo after validating the encoded bytes and exact uint64 range. */
export function buildMemo(input: MemoInput): Memo {
  try {
    if (!input || typeof input !== 'object') invalid('Memo input must be an object.');
    switch (input.type) {
      case 'none':
        return Memo.none();
      case 'text': {
        if (typeof input.value !== 'string') invalid('Text memo value must be a string.');
        const bytes = new TextEncoder().encode(input.value);
        if (bytes.length > 28)
          invalid(`Text memo exceeds 28 UTF-8 bytes (received ${bytes.length}).`);
        return Memo.text(input.value);
      }
      case 'id': {
        const value = input.value;
        if (typeof value === 'number' && !Number.isSafeInteger(value))
          invalid(
            'Memo ID numbers must be safe integers; use a string or bigint for larger values.',
          );
        if (typeof value !== 'string' && typeof value !== 'bigint' && typeof value !== 'number')
          invalid('Memo ID must be an integer string, bigint, or safe number.');
        if (typeof value === 'string' && !/^\d+$/.test(value))
          invalid('Memo ID must be an unsigned decimal integer.');
        const id = BigInt(value);
        if (id < 0n || id > (1n << 64n) - 1n)
          invalid('Memo ID must be in the uint64 range 0..18446744073709551615.');
        return Memo.id(id.toString());
      }
      case 'hash':
      case 'return': {
        let bytes: Buffer;
        if (typeof input.value === 'string') {
          if (!/^[a-fA-F0-9]{64}$/.test(input.value))
            invalid('Hash memo must contain exactly 64 hexadecimal characters.');
          bytes = Buffer.from(input.value, 'hex');
        } else {
          if (!(input.value instanceof Uint8Array) || input.value.byteLength !== 32)
            invalid('Hash memo must contain exactly 32 bytes.');
          bytes = Buffer.from(input.value);
        }
        return input.type === 'hash' ? Memo.hash(bytes) : Memo.return(bytes);
      }
      default:
        return invalid('Unsupported memo type.');
    }
  } catch (error) {
    throw mapStellarError(error);
  }
}
