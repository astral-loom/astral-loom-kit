[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / subscribeContractEvents

# Function: subscribeContractEvents()

> **subscribeContractEvents**(`options`): [`ContractEventsSubscription`](../interfaces/ContractEventsSubscription.md)

Defined in: soroban/events.ts:127

Polls Soroban RPC `getEvents` for contract events and pushes decoded events to `onEvent`.
Supports pause/resume without losing the pagination cursor and cleans up all timers
and listeners when unsubscribed.

## Parameters

### options

[`SubscribeContractEventsOptions`](../interfaces/SubscribeContractEventsOptions.md)

## Returns

[`ContractEventsSubscription`](../interfaces/ContractEventsSubscription.md)
