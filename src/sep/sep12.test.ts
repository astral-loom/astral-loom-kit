import { StellarToml } from '@stellar/stellar-sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Sep12Client, StellarKitError, StellarErrorCode } from '../index';

function getTestItem<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) throw new Error(`Expected test item at index ${index}`);
  return item;
}
function setup(
  response: Response,
  server: Record<string, string> = {
    KYC_SERVER: 'https://kyc.example/v1/',
    TRANSFER_SERVER: 'https://fallback.example',
  },
) {
  vi.spyOn(StellarToml.Resolver, 'resolve').mockResolvedValue(server);
  const send = vi.fn<typeof fetch>().mockResolvedValue(response);
  return { client: new Sep12Client('anchor.example', send), send };
}
afterEach(() => {
  vi.restoreAllMocks();
});
describe('SEP-12', () => {
  it.each(['NEEDS_INFO', 'ACCEPTED', 'PROCESSING', 'REJECTED'])('reads %s', async (status) => {
    const { client, send } = setup(Response.json({ status }));
    expect(await client.getCustomer({ id: 'a+b' }, 'test')).toEqual({ status });
    const [url, init] = getTestItem(send.mock.calls, 0);
    expect(String(url)).toBe('https://kyc.example/v1/customer?id=a%2Bb');
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer test');
  });
  it('removes only trailing slashes from the KYC base path', async () => {
    const { client, send } = setup(Response.json({ status: 'ACCEPTED' }), {
      KYC_SERVER: 'https://kyc.example/api//v1' + '/'.repeat(10000),
    });
    await client.getCustomer({}, 'test');
    expect(String(getTestItem(send.mock.calls, 0)[0])).toBe('https://kyc.example/api//v1/customer');
  });
  it('uses JSON for scalar fields', async () => {
    const { client, send } = setup(Response.json({ id: '1' }));
    expect(await client.putCustomer({ name: 'Example' }, 'test')).toEqual({ id: '1' });
    expect(getTestItem(send.mock.calls, 0)[1]?.body).toBe('{"name":"Example"}');
  });
  it.each([new Uint8Array([1, 2]), new Blob([new Uint8Array([1, 2])])])(
    'uploads bytes with a browser-generated boundary',
    async (photo) => {
      const { client, send } = setup(Response.json({ id: '1' }));
      await client.putCustomer({ photo, id: 5 }, 'test');
      const init = getTestItem(send.mock.calls, 0)[1];
      expect(new Headers(init?.headers).has('Content-Type')).toBe(false);
      const body = init?.body as FormData;
      expect(body.get('id')).toBe('5');
      expect(new Uint8Array(await (body.get('photo') as Blob).arrayBuffer())).toEqual(
        new Uint8Array([1, 2]),
      );
    },
  );
  it('falls back to the transfer server and handles empty deletion responses', async () => {
    const { client, send } = setup(new Response(null, { status: 204 }), {
      TRANSFER_SERVER: 'https://fallback.example',
    });
    await client.deleteCustomer('account', 'test');
    expect(String(getTestItem(send.mock.calls, 0)[0])).toBe(
      'https://fallback.example/customer/account',
    );
    expect(getTestItem(send.mock.calls, 0)[1]?.method).toBe('DELETE');
  });
  it('verifies customer fields', async () => {
    const { client, send } = setup(Response.json({ status: 'ACCEPTED' }));
    expect(await client.putCustomerVerification({ id: '1' }, 'test')).toEqual({
      status: 'ACCEPTED',
    });
    expect(String(getTestItem(send.mock.calls, 0)[0])).toContain('/customer/verification');
  });
  it.each([
    [401, StellarErrorCode.BAD_AUTH],
    [403, StellarErrorCode.NOT_AUTHORIZED],
    [400, StellarErrorCode.UNKNOWN_ERROR],
  ] as const)('maps HTTP %i', async (status, code) => {
    const { client } = setup(new Response(null, { status }));
    await expect(client.getCustomer({}, 'test')).rejects.toMatchObject({
      code,
      message: 'SEP-12 HTTP ' + status,
    });
  });
  it('never sends credentials over HTTP', async () => {
    const { client, send } = setup(Response.json({}), { KYC_SERVER: 'http://unsafe.example' });
    await expect(client.getCustomer({}, 'test')).rejects.toBeInstanceOf(StellarKitError);
    expect(send).not.toHaveBeenCalled();
  });
  it('rejects unknown statuses', async () => {
    await expect(
      setup(Response.json({ status: 'OTHER' })).client.getCustomer({}, 'test'),
    ).rejects.toBeInstanceOf(StellarKitError);
  });
});
