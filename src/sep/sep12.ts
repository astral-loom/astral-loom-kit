import { StellarToml } from '@stellar/stellar-sdk';
import { mapStellarError, StellarErrorCode, StellarKitError } from '../errors';

export type CustomerStatus = 'ACCEPTED' | 'PROCESSING' | 'NEEDS_INFO' | 'REJECTED';
export interface Customer {
  status: CustomerStatus;
  id?: string;
  message?: string;
  fields?: Record<string, unknown>;
  provided_fields?: Record<string, unknown>;
}
type Params = Record<string, string | number | boolean>;
type Fields = Record<string, string | number | boolean | Uint8Array | Blob>;

export async function fetchStellarToml(domain: string) {
  try {
    return await StellarToml.Resolver.resolve(domain);
  } catch (error) {
    throw mapStellarError(error);
  }
}

function encode(fields: Fields): BodyInit {
  if (!Object.values(fields).some((v) => v instanceof Uint8Array || v instanceof Blob))
    return JSON.stringify(fields);
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    if (value instanceof Uint8Array) form.append(key, new Blob([new Uint8Array(value)]), key);
    else if (value instanceof Blob) form.append(key, value);
    else form.append(key, String(value));
  }
  return form;
}

function customer(data: unknown): Customer {
  if (
    !data ||
    typeof data !== 'object' ||
    !('status' in data) ||
    !['ACCEPTED', 'PROCESSING', 'NEEDS_INFO', 'REJECTED'].some((s) => s === data.status)
  )
    throw mapStellarError(new Error('Invalid SEP-12 customer status'));
  return data as Customer;
}

/** Instantiate with the anchor home domain, e.g. new Sep12Client('anchor.example'). */
export class Sep12Client {
  constructor(
    private readonly domain: string,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  private async request(
    method: 'PUT' | 'GET' | 'DELETE',
    jwt: string,
    path = '',
    query: Params = {},
    fields?: Fields,
  ): Promise<unknown> {
    try {
      if (!jwt.trim()) throw new StellarKitError(StellarErrorCode.BAD_AUTH, 'Missing bearer token');
      const toml = await fetchStellarToml(this.domain);
      const endpoint = toml.KYC_SERVER || toml.TRANSFER_SERVER;
      if (typeof endpoint !== 'string') throw new Error('Missing KYC_SERVER or TRANSFER_SERVER');
      const url = new URL(endpoint);
      if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash)
        throw new Error('Invalid KYC endpoint');
      const basePath = url.pathname;
      let end = basePath.length;
      while (end > 0 && basePath[end - 1] === '/') end--;
      url.pathname = basePath.slice(0, end) + '/customer' + path;
      for (const [key, value] of Object.entries(query)) url.searchParams.set(key, String(value));
      const headers = new Headers({ Authorization: 'Bearer ' + jwt });
      const body = fields ? encode(fields) : undefined;
      if (typeof body === 'string') headers.set('Content-Type', 'application/json');
      const response = await this.fetchFn(url, {
        method,
        headers,
        ...(body !== undefined ? { body } : {}),
        redirect: 'error',
      });
      if (!response.ok) {
        // Keep sensitive request and response bodies out of errors.
        const message = 'SEP-12 HTTP ' + response.status;
        if (response.status === 401 || response.status === 403)
          throw new StellarKitError(
            response.status === 401 ? StellarErrorCode.BAD_AUTH : StellarErrorCode.NOT_AUTHORIZED,
            message,
          );
        throw new Error(message);
      }
      if (method !== 'DELETE') return await response.json();
    } catch (error) {
      throw mapStellarError(error);
    }
  }

  async getCustomer(params: Params, jwt: string) {
    return customer(await this.request('GET', jwt, '', params));
  }
  async putCustomer(fields: Fields, jwt: string): Promise<{ id: string }> {
    const data = await this.request('PUT', jwt, '', {}, fields);
    if (
      !data ||
      typeof data !== 'object' ||
      !('id' in data) ||
      typeof data.id !== 'string' ||
      !data.id
    )
      throw mapStellarError(new Error('Invalid customer ID'));
    return { id: data.id };
  }
  async deleteCustomer(account: string, jwt: string): Promise<void> {
    if (!account.trim() || account === '.' || account === '..')
      throw mapStellarError(new Error('Invalid account'));
    await this.request('DELETE', jwt, '/' + encodeURIComponent(account));
  }
  async putCustomerVerification(params: Params, jwt: string) {
    return customer(await this.request('PUT', jwt, '/verification', {}, params));
  }
}
