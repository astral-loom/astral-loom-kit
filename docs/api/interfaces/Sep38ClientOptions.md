[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / Sep38ClientOptions

# Interface: Sep38ClientOptions

Defined in: sep/sep38.ts:278

Options accepted by the `Sep38Client` constructor.

## Example

```ts
import type { Sep38ClientOptions } from 'astral-loom-kit';

const options: Sep38ClientOptions = { fetch: fetch };
```

## Properties

### fetch?

> `optional` **fetch?**: \{(`input`, `init?`): `Promise`\<`Response`\>; (`input`, `init?`): `Promise`\<`Response`\>; \}

Defined in: sep/sep38.ts:280

Custom fetch implementation, useful for testing or custom HTTP clients.

#### Call Signature

> (`input`, `init?`): `Promise`\<`Response`\>

[MDN Reference](https://developer.mozilla.org/docs/Web/API/Window/fetch)

##### Parameters

###### input

`RequestInfo` \| `URL`

###### init?

`RequestInit`

##### Returns

`Promise`\<`Response`\>

#### Call Signature

> (`input`, `init?`): `Promise`\<`Response`\>

[MDN Reference](https://developer.mozilla.org/docs/Web/API/Window/fetch)

##### Parameters

###### input

`string` \| `Request` \| `URL`

###### init?

`RequestInit`

##### Returns

`Promise`\<`Response`\>
