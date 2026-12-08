# SGD rate alert

A currency rate page and the Zapier workflows that send Telegram alerts for SGD exchange rates.

## Contents

- `index.html` is the rate page. Open it in a browser. It needs no server and fetches no live rates. Type in the rate you can see, set a target, and it tells you when the rate has reached it. Settings and the log stay in that browser only.
- `workflows/sgd-rate-alert.ts` is a Zapier workflow that runs every hour. It fetches SGD reference rates from CurrencyAPI and sends a Telegram message at 10:00, 13:00, 18:00 and 22:00 Singapore time, and at any other hour when a pair reaches its target.
- `workflows/sgd-rate-reply.ts` is a Zapier workflow that replies in Telegram. When someone names a supported currency, the bot replies with that pair's rate only. A rate question without a pair gets a short hint.

## Pairs and targets

A rate is units of the foreign currency per 1 SGD. A target is reached when the rate is at or above it, because a higher rate means SGD buys more.

| Pair | Target |
| --- | --- |
| SGD→MYR | 3.25 |
| SGD→THB | 26.25 |
| SGD→TWD | 25.6 |
| SGD→KRW | 1018 |
| SGD→JPY | 124.2 |
| SGD→CNY | 5.18 |
| SGD→IDR | 14240 |
| SGD→AUD | 1.18 |
| SGD→USD | 0.775 |
| SGD→EUR | 0.713 |

## Setup

1. In Zapier, create a workflow from each file, or import the code into the Zapier workflow editor.
2. Connect Telegram (a bot created with BotFather) and CurrencyAPI.
3. Replace the connection IDs in the workflow with your own connections.
4. Set `CHAT_ID` in `sgd-rate-alert.ts` to your own Telegram chat ID with the bot.
5. Turn on the workflows. The alert workflow uses an hourly Schedule by Zapier trigger, and the reply workflow uses a Telegram new message trigger.

No tokens or passwords are in this repo. The chat ID and connection IDs are in the code, which is why the repo is private.

## Notes

- CurrencyAPI's free plan updates rates daily, so the rates may lag the market.
- The reply workflow answers anyone who messages the bot, which uses up the CurrencyAPI quota. Keep an eye on usage.
