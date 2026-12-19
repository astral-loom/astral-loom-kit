import { Keypair, StrKey } from '@stellar/stellar-sdk';
import { StellarErrorCode, StellarKitError } from '../errors';

export const SEP7_SCHEME = 'web+stellar:';
export const SEP7_URI_PREFIX = 'stellar.sep.7 - URI Scheme';
const MAX_MEMO_TEXT_BYTES = 28;
const MAX_MSG_LENGTH = 300;
const MAX_UINT64 = 18446744073709551615n;

export type Sep7MemoType = 'MEMO_TEXT' | 'MEMO_ID' | 'MEMO_HASH' | 'MEMO_RETURN';

export interface Sep7PayParams {
  destination: string;
  amount?: string;
  asset_code?: string;
  asset_issuer?: string;
  memo?: string;
  memo_type?: Sep7MemoType;
  callback?: string;
  msg?: string;
  network_passphrase?: string;
  origin_domain?: string;
  signature?: string;
  /** Optional Ed25519 secret seed used to sign the generated SEP-0007 URI. */
  signerSecret?: string;
}

export interface Sep7TxParams {
  xdr: string;
  replace?: string;
  callback?: string;
  pubkey?: string;
  chain?: string;
  msg?: string;
  network_passphrase?: string;
  origin_domain?: string;
  signature?: string;
  /** Optional Ed25519 secret seed used to sign the generated SEP-0007 URI. */
  signerSecret?: string;
}

export interface ParsedSep7PayUri {
  operation: 'pay';
  destination: string;
  amount?: string;
  asset_code?: string;
  asset_issuer?: string;
  memo?: string;
  memo_type?: Sep7MemoType;
  callback?: string;
  msg?: string;
  network_passphrase?: string;
  origin_domain?: string;
  signature?: string;
}

export interface ParsedSep7TxUri {
  operation: 'tx';
  xdr: string;
  replace?: string;
  callback?: string;
  pubkey?: string;
  chain?: string;
  msg?: string;
  network_passphrase?: string;
  origin_domain?: string;
  signature?: string;
}

export type ParsedSep7Uri = ParsedSep7PayUri | ParsedSep7TxUri;

const VALID_MEMO_TYPES = new Set<Sep7MemoType>([
  'MEMO_TEXT',
  'MEMO_ID',
  'MEMO_HASH',
  'MEMO_RETURN',
]);

function malformed(message: string): StellarKitError {
  return new StellarKitError(StellarErrorCode.TRANSACTION_MALFORMED, message);
}

function isValidDestination(address: string): boolean {
  return StrKey.isValidEd25519PublicKey(address) || StrKey.isValidMed25519PublicKey(address);
}

function validateAmount(amount: string): void {
  if (!/^(?:0|[1-9]\d*)(?:\.\d{1,7})?$/.test(amount)) {
    throw malformed(
      `Invalid SEP-0007 amount "${amount}". Must be a positive decimal with at most 7 decimal places.`,
    );
  }
  if (Number(amount) <= 0 || !Number.isFinite(Number(amount))) {
    throw malformed(`Invalid SEP-0007 amount "${amount}". Amount must be greater than zero.`);
  }
}

function validateAsset(assetCode?: string, assetIssuer?: string): void {
  if (assetIssuer && !assetCode) {
    throw malformed('SEP-0007 asset_issuer cannot be provided without asset_code.');
  }
  if (assetCode !== undefined) {
    if (!/^[A-Za-z0-9]{1,12}$/.test(assetCode)) {
      throw malformed(
        `Invalid SEP-0007 asset_code "${assetCode}". Must be 1-12 alphanumeric characters.`,
      );
    }
    if (!assetIssuer) {
      throw malformed(`SEP-0007 asset_issuer is required for non-native asset "${assetCode}".`);
    }
    if (!StrKey.isValidEd25519PublicKey(assetIssuer)) {
      throw malformed(`Invalid SEP-0007 asset_issuer "${assetIssuer}".`);
    }
  }
}

function validateMemo(memo?: string, memoType?: string): Sep7MemoType | undefined {
  if (memoType !== undefined && !VALID_MEMO_TYPES.has(memoType as Sep7MemoType)) {
    throw malformed(
      `Invalid SEP-0007 memo_type "${memoType}". Expected MEMO_TEXT, MEMO_ID, MEMO_HASH, or MEMO_RETURN.`,
    );
  }
  if (memoType !== undefined && memo === undefined) {
    throw malformed('SEP-0007 memo_type cannot be provided without memo.');
  }
  if (memo === undefined) {
    return undefined;
  }

  const resolvedType: Sep7MemoType = (memoType as Sep7MemoType | undefined) ?? 'MEMO_TEXT';

  if (resolvedType === 'MEMO_TEXT') {
    const byteLength = Buffer.byteLength(memo, 'utf8');
    if (byteLength > MAX_MEMO_TEXT_BYTES) {
      throw malformed(
        `SEP-0007 MEMO_TEXT exceeds ${MAX_MEMO_TEXT_BYTES} UTF-8 bytes (got ${byteLength}).`,
      );
    }
  } else if (resolvedType === 'MEMO_ID') {
    if (!/^\d+$/.test(memo) || BigInt(memo) > MAX_UINT64) {
      throw malformed(`Invalid SEP-0007 MEMO_ID "${memo}". Must be an unsigned 64-bit integer.`);
    }
  } else if (resolvedType === 'MEMO_HASH' || resolvedType === 'MEMO_RETURN') {
    const isHex32 = /^[0-9a-fA-F]{64}$/.test(memo);
    const isBase64_32 =
      /^[A-Za-z0-9+/]+=*$/.test(memo) && Buffer.from(memo, 'base64').length === 32;
    if (!isHex32 && !isBase64_32) {
      throw malformed(`Invalid SEP-0007 ${resolvedType}. Must be a 32-byte hex or base64 value.`);
    }
  }

  return resolvedType;
}

function validateMsg(msg?: string): void {
  if (msg !== undefined && msg.length > MAX_MSG_LENGTH) {
    throw malformed(`SEP-0007 msg exceeds maximum length of ${MAX_MSG_LENGTH} characters.`);
  }
}

function validateCallback(callback?: string): void {
  if (callback === undefined) {
    return;
  }
  if (!callback.startsWith('url:')) {
    throw malformed(`Invalid SEP-0007 callback "${callback}". Must start with "url:".`);
  }
  const target = callback.slice(4);
  try {
    const parsed = new URL(target);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new Error('Unsupported callback protocol');
    }
  } catch {
    throw malformed(`Invalid SEP-0007 callback URL "${callback}".`);
  }
}

function buildSignaturePayload(unsignedUri: string): Buffer {
  const prefix = Buffer.concat([Buffer.alloc(35), Buffer.from([4])]);
  const body = Buffer.from(`${SEP7_URI_PREFIX}${unsignedUri}`, 'utf8');
  return Buffer.concat([prefix, body]);
}

function stripSignatureParam(uri: string): { unsignedUri: string; signature?: string } {
  const queryIndex = uri.indexOf('?');
  if (queryIndex === -1) {
    return { unsignedUri: uri };
  }
  const base = uri.slice(0, queryIndex);
  const rawQuery = uri.slice(queryIndex + 1);
  const keptParts: string[] = [];
  let signature: string | undefined;

  for (const part of rawQuery.split('&')) {
    if (!part) continue;
    const eqIndex = part.indexOf('=');
    const rawKey = eqIndex === -1 ? part : part.slice(0, eqIndex);
    const rawVal = eqIndex === -1 ? '' : part.slice(eqIndex + 1);
    if (decodeURIComponent(rawKey) === 'signature') {
      signature = decodeURIComponent(rawVal);
    } else {
      keptParts.push(part);
    }
  }

  const unsignedUri = keptParts.length > 0 ? `${base}?${keptParts.join('&')}` : base;
  return { unsignedUri, ...(signature !== undefined ? { signature } : {}) };
}

function signSep7UriInternal(unsignedUri: string, signerSecret: string): string {
  if (!StrKey.isValidEd25519SecretSeed(signerSecret)) {
    throw new StellarKitError(
      StellarErrorCode.BAD_AUTH,
      'Invalid Stellar Ed25519 secret seed for SEP-0007 signing.',
    );
  }
  const keypair = Keypair.fromSecret(signerSecret);
  const payload = buildSignaturePayload(unsignedUri);
  const signature = Buffer.from(keypair.sign(payload)).toString('base64');
  const separator = unsignedUri.includes('?') ? '&' : '?';
  return `${unsignedUri}${separator}signature=${encodeURIComponent(signature)}`;
}

/**
 * Builds a spec-compliant SEP-0007 `web+stellar:pay` URI.
 */
export function createSep7PayUri(params: Sep7PayParams): string {
  if (!params.destination || !isValidDestination(params.destination)) {
    throw malformed(`Invalid SEP-0007 destination public key: "${params.destination}".`);
  }
  if (params.amount !== undefined) {
    validateAmount(params.amount);
  }
  validateAsset(params.asset_code, params.asset_issuer);
  validateMemo(params.memo, params.memo_type);
  validateMsg(params.msg);
  validateCallback(params.callback);

  const searchParams = new URLSearchParams();
  searchParams.set('destination', params.destination);
  if (params.amount !== undefined) searchParams.set('amount', params.amount);
  if (params.asset_code !== undefined) searchParams.set('asset_code', params.asset_code);
  if (params.asset_issuer !== undefined) searchParams.set('asset_issuer', params.asset_issuer);
  if (params.memo !== undefined) searchParams.set('memo', params.memo);
  if (params.memo_type !== undefined) searchParams.set('memo_type', params.memo_type);
  if (params.callback !== undefined) searchParams.set('callback', params.callback);
  if (params.msg !== undefined) searchParams.set('msg', params.msg);
  if (params.network_passphrase !== undefined) {
    searchParams.set('network_passphrase', params.network_passphrase);
  }
  if (params.origin_domain !== undefined) searchParams.set('origin_domain', params.origin_domain);
  if (params.signature !== undefined && !params.signerSecret) {
    searchParams.set('signature', params.signature);
  }

  const uri = `${SEP7_SCHEME}pay?${searchParams.toString()}`;
  if (params.signerSecret) {
    return signSep7UriInternal(uri, params.signerSecret);
  }
  return uri;
}

/**
 * Builds a spec-compliant SEP-0007 `web+stellar:tx` URI.
 */
export function createSep7TxUri(params: Sep7TxParams): string {
  if (!params.xdr || typeof params.xdr !== 'string' || params.xdr.trim().length === 0) {
    throw malformed('SEP-0007 tx URI requires a non-empty base64 xdr parameter.');
  }
  if (params.pubkey !== undefined && !StrKey.isValidEd25519PublicKey(params.pubkey)) {
    throw malformed(`Invalid SEP-0007 pubkey: "${params.pubkey}".`);
  }
  validateMsg(params.msg);
  validateCallback(params.callback);

  const searchParams = new URLSearchParams();
  searchParams.set('xdr', params.xdr);
  if (params.replace !== undefined) searchParams.set('replace', params.replace);
  if (params.callback !== undefined) searchParams.set('callback', params.callback);
  if (params.pubkey !== undefined) searchParams.set('pubkey', params.pubkey);
  if (params.chain !== undefined) searchParams.set('chain', params.chain);
  if (params.msg !== undefined) searchParams.set('msg', params.msg);
  if (params.network_passphrase !== undefined) {
    searchParams.set('network_passphrase', params.network_passphrase);
  }
  if (params.origin_domain !== undefined) searchParams.set('origin_domain', params.origin_domain);
  if (params.signature !== undefined && !params.signerSecret) {
    searchParams.set('signature', params.signature);
  }

  const uri = `${SEP7_SCHEME}tx?${searchParams.toString()}`;
  if (params.signerSecret) {
    return signSep7UriInternal(uri, params.signerSecret);
  }
  return uri;
}

/**
 * Parses and validates a SEP-0007 `web+stellar:pay` or `web+stellar:tx` URI.
 */
export function parseSep7Uri(uri: string): ParsedSep7Uri {
  if (typeof uri !== 'string' || !uri.startsWith(SEP7_SCHEME)) {
    throw malformed(`Invalid SEP-0007 URI scheme. Expected URI starting with "${SEP7_SCHEME}".`);
  }

  const withoutScheme = uri.slice(SEP7_SCHEME.length);
  const queryIndex = withoutScheme.indexOf('?');
  const operation = queryIndex === -1 ? withoutScheme : withoutScheme.slice(0, queryIndex);
  const rawQuery = queryIndex === -1 ? '' : withoutScheme.slice(queryIndex + 1);
  const searchParams = new URLSearchParams(rawQuery);

  const getOpt = (key: string): string | undefined => {
    const val = searchParams.get(key);
    return val === null ? undefined : val;
  };

  if (operation === 'pay') {
    const destination = getOpt('destination');
    if (!destination || !isValidDestination(destination)) {
      throw malformed(`Invalid or missing SEP-0007 destination: "${destination ?? ''}".`);
    }
    const amount = getOpt('amount');
    if (amount !== undefined) {
      validateAmount(amount);
    }
    const asset_code = getOpt('asset_code');
    const asset_issuer = getOpt('asset_issuer');
    validateAsset(asset_code, asset_issuer);

    const memo = getOpt('memo');
    const rawMemoType = getOpt('memo_type');
    const memo_type = rawMemoType !== undefined ? validateMemo(memo, rawMemoType) : undefined;
    if (rawMemoType === undefined && memo !== undefined) {
      validateMemo(memo, undefined);
    }

    const callback = getOpt('callback');
    validateCallback(callback);
    const msg = getOpt('msg');
    validateMsg(msg);

    const networkPassphrase = getOpt('network_passphrase');
    const originDomain = getOpt('origin_domain');
    const signature = getOpt('signature');
    const result: ParsedSep7PayUri = {
      operation: 'pay',
      destination,
      ...(amount !== undefined ? { amount } : {}),
      ...(asset_code !== undefined ? { asset_code } : {}),
      ...(asset_issuer !== undefined ? { asset_issuer } : {}),
      ...(memo !== undefined ? { memo } : {}),
      ...(memo_type !== undefined ? { memo_type } : {}),
      ...(callback !== undefined ? { callback } : {}),
      ...(msg !== undefined ? { msg } : {}),
      ...(networkPassphrase !== undefined ? { network_passphrase: networkPassphrase } : {}),
      ...(originDomain !== undefined ? { origin_domain: originDomain } : {}),
      ...(signature !== undefined ? { signature } : {}),
    };
    return result;
  }

  if (operation === 'tx') {
    const xdr = getOpt('xdr');
    if (!xdr || xdr.trim().length === 0) {
      throw malformed('SEP-0007 tx URI is missing required "xdr" parameter.');
    }
    const pubkey = getOpt('pubkey');
    if (pubkey !== undefined && !StrKey.isValidEd25519PublicKey(pubkey)) {
      throw malformed(`Invalid SEP-0007 pubkey: "${pubkey}".`);
    }
    const callback = getOpt('callback');
    validateCallback(callback);
    const msg = getOpt('msg');
    validateMsg(msg);

    const replace = getOpt('replace');
    const chain = getOpt('chain');
    const networkPassphrase = getOpt('network_passphrase');
    const originDomain = getOpt('origin_domain');
    const signature = getOpt('signature');
    const result: ParsedSep7TxUri = {
      operation: 'tx',
      xdr,
      ...(replace !== undefined ? { replace } : {}),
      ...(callback !== undefined ? { callback } : {}),
      ...(pubkey !== undefined ? { pubkey } : {}),
      ...(chain !== undefined ? { chain } : {}),
      ...(msg !== undefined ? { msg } : {}),
      ...(networkPassphrase !== undefined ? { network_passphrase: networkPassphrase } : {}),
      ...(originDomain !== undefined ? { origin_domain: originDomain } : {}),
      ...(signature !== undefined ? { signature } : {}),
    };
    return result;
  }

  throw malformed(`Unsupported SEP-0007 operation "${operation}". Expected "pay" or "tx".`);
}

/**
 * Verifies the Ed25519 `signature` query parameter of a SEP-0007 URI against `signingPublicKey`.
 */
export function verifySep7UriSignature(uri: string, signingPublicKey: string): boolean {
  if (typeof uri !== 'string' || !uri.startsWith(SEP7_SCHEME)) {
    throw malformed(`Invalid SEP-0007 URI scheme. Expected URI starting with "${SEP7_SCHEME}".`);
  }
  if (!StrKey.isValidEd25519PublicKey(signingPublicKey)) {
    throw new StellarKitError(
      StellarErrorCode.BAD_AUTH,
      `Invalid Stellar Ed25519 signing public key: "${signingPublicKey}".`,
    );
  }

  const { unsignedUri, signature } = stripSignatureParam(uri);
  if (!signature) {
    return false;
  }

  try {
    const signatureBuffer = Buffer.from(signature, 'base64');
    if (signatureBuffer.length !== 64) {
      return false;
    }
    const payload = buildSignaturePayload(unsignedUri);
    const keypair = Keypair.fromPublicKey(signingPublicKey);
    return keypair.verify(payload, signatureBuffer);
  } catch {
    return false;
  }
}
