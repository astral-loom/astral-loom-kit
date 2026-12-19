import {
  Address,
  buildAuthorizationEntryPreimage,
  hash,
  Keypair,
  scValToNative,
  StellarToml,
  StrKey,
  xdr,
} from '@stellar/stellar-sdk';
import { getNetwork, type NetworkName } from '../network';
import { mapStellarError, StellarErrorCode, StellarKitError } from '../errors';

type Entry = xdr.SorobanAuthorizationEntry;
export interface Sep45Options {
  domain: string;
  contractAccountId: string;
  network: NetworkName;
  webAuthContractId?: string;
  clientDomain?: string;
  fetchFn?: typeof fetch;
  /** Sign only the client and optional client-domain entries, preserving their order. */
  signAuthEntries: (entries: Entry[]) => Promise<Entry[]>;
}

function requireAuth(ok: unknown): asserts ok {
  if (!ok) throw new StellarKitError(StellarErrorCode.BAD_AUTH, 'Invalid SEP-45 challenge');
}

function credentials(entry: Entry) {
  const c = entry.credentials;
  requireAuth(c.type === 'sorobanCredentialsAddress');
  return c.address;
}

function verifyServer(entry: Entry, key: string, passphrase: string) {
  const c = credentials(entry);
  requireAuth(c.signatureExpirationLedger > 0);
  const signatures = scValToNative(c.signature);
  requireAuth(Array.isArray(signatures) && signatures.length === 1);
  const signer = Keypair.fromPublicKey(key);
  const sig = signatures[0];
  requireAuth(sig?.public_key instanceof Uint8Array && sig.signature instanceof Uint8Array);
  requireAuth(StrKey.encodeEd25519PublicKey(sig.public_key) === key);
  const payload = buildAuthorizationEntryPreimage(entry, c.signatureExpirationLedger, passphrase);
  requireAuth(signer.verify(hash(payload.toXDR()), sig.signature));
}

function validateInvocation(entry: Entry, contract: string, expected: Record<string, string>) {
  const root = entry.rootInvocation;
  requireAuth(
    !root.subInvocations.length && root.function.type === 'sorobanAuthorizedFunctionTypeContractFn',
  );
  const call = root.function.contractFn;
  requireAuth(
    Address.fromScAddress(call.contractAddress).toString() === contract &&
      call.functionName.toString() === 'web_auth_verify',
  );
  const arg = call.args[0];
  requireAuth(call.args.length === 1 && arg?.type === 'scvMap' && arg.map);
  const fields = new Map<string, string>();
  for (const { key, val } of arg.map) {
    requireAuth(
      key.type === 'scvSymbol' && val.type === 'scvString' && !fields.has(key.sym.toString()),
    );
    fields.set(key.sym.toString(), val.str.toString());
  }
  requireAuth(fields.size === Object.keys(expected).length + 1 && fields.get('nonce')?.trim());
  for (const [name, value] of Object.entries(expected)) requireAuth(fields.get(name) === value);
}

export async function authenticateSep45(options: Sep45Options): Promise<string> {
  try {
    const { domain, contractAccountId, clientDomain, network, fetchFn = fetch } = options;
    requireAuth(StrKey.isValidContract(contractAccountId));
    const toml = await StellarToml.Resolver.resolve(domain);
    const {
      WEB_AUTH_FOR_CONTRACTS_ENDPOINT: endpoint,
      WEB_AUTH_CONTRACT_ID: contract,
      SIGNING_KEY: key,
    } = toml;
    requireAuth(
      typeof endpoint === 'string' &&
        typeof contract === 'string' &&
        StrKey.isValidContract(contract) &&
        typeof key === 'string' &&
        StrKey.isValidEd25519PublicKey(key),
    );
    requireAuth(options.webAuthContractId === undefined || options.webAuthContractId === contract);
    const url = new URL(endpoint);
    requireAuth(url.protocol === 'https:' && !url.username && !url.password && !url.hash);
    const query = new URL(url);
    const expected: Record<string, string> = {
      account: contractAccountId,
      home_domain: domain,
      web_auth_domain: url.host,
      web_auth_domain_account: key,
    };
    const clients = new Set([contractAccountId]);
    query.searchParams.set('account', contractAccountId);
    query.searchParams.set('home_domain', domain);
    if (clientDomain) {
      const clientKey = (await StellarToml.Resolver.resolve(clientDomain)).SIGNING_KEY;
      requireAuth(
        typeof clientKey === 'string' &&
          StrKey.isValidEd25519PublicKey(clientKey) &&
          clientKey !== key,
      );
      expected.client_domain = clientDomain;
      expected.client_domain_account = clientKey;
      clients.add(clientKey);
      query.searchParams.set('client_domain', clientDomain);
    }
    const response = await fetchFn(query, { redirect: 'error' });
    requireAuth(response.ok);
    const { authorization_entries: encoded } = await response.json();
    requireAuth(typeof encoded === 'string' && encoded.length < 65536);
    const entries = xdr.decodeArray(xdr.SorobanAuthorizationEntry, encoded, 'base64', {
      maxLength: 3,
    });
    requireAuth(entries.length === clients.size + 1);
    const firstEntry = entries[0];
    requireAuth(firstEntry !== undefined);
    const unsigned: Entry[] = [];
    let server: Entry | undefined;
    for (const entry of entries) {
      validateInvocation(entry, contract, expected);
      requireAuth(
        entry.rootInvocation.toXDR('base64') === firstEntry.rootInvocation.toXDR('base64'),
      );
      const c = credentials(entry);
      const address = Address.fromScAddress(c.address).toString();
      if (address === key) {
        requireAuth(!server);
        verifyServer(entry, key, getNetwork(network).networkPassphrase);
        server = entry;
      } else {
        requireAuth(clients.delete(address) && c.signature.type === 'scvVoid');
        unsigned.push(entry);
      }
    }
    requireAuth(server && clients.size === 0);
    const signed = await options.signAuthEntries(unsigned);
    requireAuth(signed.length === unsigned.length);
    for (const [i, entry] of signed.entries()) {
      const unsignedEntry = unsigned[i];
      requireAuth(unsignedEntry !== undefined);
      const original = credentials(unsignedEntry),
        updated = credentials(entry);
      requireAuth(
        updated.nonce === original.nonce &&
          updated.address.toXDR('base64') === original.address.toXDR('base64') &&
          entry.rootInvocation.toXDR('base64') === server.rootInvocation.toXDR('base64'),
      );
    }
    const result = await fetchFn(url, {
      method: 'POST',
      redirect: 'error',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        authorization_entries: xdr.encodeArray(
          xdr.SorobanAuthorizationEntry,
          [server, ...signed],
          'base64',
        ),
      }),
    });
    requireAuth(result.ok);
    const { token } = await result.json();
    requireAuth(typeof token === 'string' && token.trim());
    return token;
  } catch (error) {
    throw mapStellarError(error);
  }
}
