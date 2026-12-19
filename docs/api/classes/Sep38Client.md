[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / Sep38Client

# Class: Sep38Client

Defined in: sep/sep38.ts:453

Client for a SEP-0038 anchor quote server.

It covers `GET /info`, `GET /prices`, `GET /price`, `POST /quote` and
`GET /quote/:id`. Asset identifiers are validated before any HTTP call. All
HTTP failures are thrown as `StellarKitError`.

## Example

```ts
import { Sep38Client } from 'astral-loom-kit';

const client = new Sep38Client('https://anchor.example.com/sep38');
const info = await client.getInfo();
console.log(info.assets);
```

## Constructors

### Constructor

> **new Sep38Client**(`baseUrl`, `options?`): `Sep38Client`

Defined in: sep/sep38.ts:471

Create a SEP-38 client.

#### Parameters

##### baseUrl

`string`

Base URL of the anchor quote server, without a trailing slash.

##### options?

[`Sep38ClientOptions`](../interfaces/Sep38ClientOptions.md) = `{}`

Optional client options such as a custom fetch implementation.

#### Returns

`Sep38Client`

#### Throws

When the base URL is invalid.

#### Example

```ts
import { Sep38Client } from 'astral-loom-kit';

const client = new Sep38Client('https://anchor.example.com/sep38');
```

## Methods

### createFirmQuote()

> **createFirmQuote**(`params`, `jwt`): `Promise`\<[`Sep38Quote`](../interfaces/Sep38Quote.md)\>

Defined in: sep/sep38.ts:579

Request a firm quote from `POST /quote`.

#### Parameters

##### params

[`Sep38QuoteParams`](../interfaces/Sep38QuoteParams.md)

Asset pair, one amount and optional quote options.

##### jwt

`string`

Required SEP-10 JWT for authentication.

#### Returns

`Promise`\<[`Sep38Quote`](../interfaces/Sep38Quote.md)\>

The firm quote with its expiration timestamp.

#### Throws

When the JWT or parameters are invalid, or the HTTP call fails.

#### Example

```ts
import { Sep38Client } from 'astral-loom-kit';

const client = new Sep38Client('https://anchor.example.com/sep38');
const quote = await client.createFirmQuote(
  { sell_asset: 'iso4217:USD', buy_asset: 'stellar:native', sell_amount: '100' },
  'sep10-jwt',
);
```

***

### getIndicativePrice()

> **getIndicativePrice**(`params`, `jwt?`): `Promise`\<[`Sep38IndicativePrice`](../interfaces/Sep38IndicativePrice.md)\>

Defined in: sep/sep38.ts:554

Fetch an indicative price from `GET /price`.

#### Parameters

##### params

[`Sep38PriceParams`](../interfaces/Sep38PriceParams.md)

Asset pair and one amount for the trade.

##### jwt?

`string`

Optional SEP-10 JWT for a personalized response.

#### Returns

`Promise`\<[`Sep38IndicativePrice`](../interfaces/Sep38IndicativePrice.md)\>

The indicative price response.

#### Throws

When parameters or asset identifiers are invalid, or the HTTP call fails.

#### Example

```ts
import { Sep38Client } from 'astral-loom-kit';

const client = new Sep38Client('https://anchor.example.com/sep38');
const price = await client.getIndicativePrice({
  sell_asset: 'iso4217:USD',
  buy_asset: 'stellar:native',
  sell_amount: '100',
});
```

***

### getInfo()

> **getInfo**(`jwt?`): `Promise`\<[`Sep38InfoResponse`](../interfaces/Sep38InfoResponse.md)\>

Defined in: sep/sep38.ts:508

Fetch the anchor's supported assets from `GET /info`.

#### Parameters

##### jwt?

`string`

Optional SEP-10 JWT for a personalized response.

#### Returns

`Promise`\<[`Sep38InfoResponse`](../interfaces/Sep38InfoResponse.md)\>

The anchor info response with supported assets.

#### Example

```ts
import { Sep38Client } from 'astral-loom-kit';

const client = new Sep38Client('https://anchor.example.com/sep38');
const { assets } = await client.getInfo();
```

***

### getPrices()

> **getPrices**(`params`, `jwt?`): `Promise`\<[`Sep38PricesResponse`](../interfaces/Sep38PricesResponse.md)\>

Defined in: sep/sep38.ts:528

Fetch indicative prices from `GET /prices`.

#### Parameters

##### params

[`Sep38PricesParams`](../interfaces/Sep38PricesParams.md)

Query parameters with either `sell_asset` or `buy_asset`.

##### jwt?

`string`

Optional SEP-10 JWT for a personalized response.

#### Returns

`Promise`\<[`Sep38PricesResponse`](../interfaces/Sep38PricesResponse.md)\>

Indicative prices for the requested side of the trade.

#### Throws

When parameters or asset identifiers are invalid, or the HTTP call fails.

#### Example

```ts
import { Sep38Client } from 'astral-loom-kit';

const client = new Sep38Client('https://anchor.example.com/sep38');
const prices = await client.getPrices({ sell_asset: 'iso4217:USD', sell_amount: '100' });
```

***

### getQuote()

> **getQuote**(`id`, `jwt`): `Promise`\<[`Sep38Quote`](../interfaces/Sep38Quote.md)\>

Defined in: sep/sep38.ts:609

Fetch an existing firm quote from `GET /quote/:id`.

#### Parameters

##### id

`string`

Quote identifier returned by `createFirmQuote`.

##### jwt

`string`

Required SEP-10 JWT for authentication.

#### Returns

`Promise`\<[`Sep38Quote`](../interfaces/Sep38Quote.md)\>

The firm quote details.

#### Throws

When the id or JWT is invalid, or the HTTP call fails.

#### Example

```ts
import { Sep38Client } from 'astral-loom-kit';

const client = new Sep38Client('https://anchor.example.com/sep38');
const quote = await client.getQuote('quote-1', 'sep10-jwt');
```
