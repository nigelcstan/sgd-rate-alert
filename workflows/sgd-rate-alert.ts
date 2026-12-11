import { defineDurable } from '@zapier/zapier-durable';
import { createZapierSdk } from '@zapier/zapier-sdk';

const sdk = createZapierSdk();

// Fixed-time updates are off: everyone gets a message only when a target is reached. Add hours here to bring them back.
const SUMMARY_HOURS: number[] = [];
// Starting targets. The live targets are kept under 'sgd-targets' in Storage by Zapier and move after each hit.
const DEFAULT_TARGETS: Record<string, number> = { MYR: 3.25, THB: 26.25, TWD: 25.6, KRW: 1018, JPY: 124.2, CNY: 5.18, IDR: 14240, AUD: 1.18, USD: 0.775, EUR: 0.713 };
// Names shown in messages where the code alone is not enough. TWD is also called New Taiwan dollar (NTD).
const LABELS: Record<string, string> = { TWD: 'TWD (NTD)' };
// After a target is hit, it moves up to the hit rate plus this share, so the next alert needs SGD to get stronger again.
const STEP_UP = 0.0025;
// Your own Telegram chat. Every other chat that follows the bot is read from the 'sgd-followers' list in Storage by Zapier,
// which the reply workflow fills in whenever someone messages the bot.
const OWNER_CHAT_ID = '761932504';

const workflow = defineDurable({
  name: 'sgd-rate-alert',
  run: async (ctx, rawInput) => {
    const input = (rawInput ?? {}) as { force?: boolean; testChatId?: string };
    const force = input.force === true;
    // Test runs can name one chat (testChatId) and then send a summary to that chat only.
    const testChatId = String(input.testChatId ?? '');

    const hour = await ctx.step('get-singapore-hour', async () =>
      Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hour12: false, timeZone: 'Asia/Singapore' }).format(new Date())),
    );

    // Test runs (force) never send a scheduled update; they only send if a target is reached.
    const sendSummary = testChatId !== '' || (!force && SUMMARY_HOURS.includes(hour));

    const codes = Object.keys(DEFAULT_TARGETS);

    const targets: Record<string, number> = await ctx.step('read-targets', async () => {
      const result = await sdk.runAction({
        appKey: 'StorageCLIAPI', actionType: 'search', actionKey: 'get_value', connection: 'storage',
        inputs: { key: 'sgd-targets' },
      });
      const raw = String((result.data[0] as any)?.value ?? '');
      try {
        return { ...DEFAULT_TARGETS, ...JSON.parse(raw) };
      } catch {
        return { ...DEFAULT_TARGETS };
      }
    });

    const rates: Record<string, number> = await ctx.step('fetch-sgd-rates', async () => {
      const result = await sdk.runAction({
        appKey: 'App234120CLIAPI', actionType: 'write', actionKey: 'latest_rates', connection: 'currencyapi',
        inputs: { base_currency: 'SGD', currencies: codes.join(','), precision: 4 },
      });
      const quotes = (result.data[0] as any).data;
      const out: Record<string, number> = {};
      for (const code of codes) { out[code] = quotes[code].value; }
      return out;
    });

    const hits = codes.filter((code) => rates[code] >= targets[code]);
    if (!sendSummary && hits.length === 0) { return { sent: false, hour, rates }; }

    const lines = codes.map((code) => {
      const reached = rates[code] >= targets[code];
      const label = LABELS[code] ?? code;
      return `SGD→${label}: ${rates[code].toFixed(4)} (target ${targets[code]})${reached ? ' TARGET REACHED' : ''}`;
    });
    const header = hits.length > 0 ? 'SGD rate alert: target reached' : 'SGD rate update';

    const followers = await ctx.step('read-followers', async () => {
      const result = await sdk.runAction({
        appKey: 'StorageCLIAPI', actionType: 'search', actionKey: 'get_list_values', connection: 'storage',
        inputs: { key: 'sgd-followers', item_format: '%s', item_separator: '[:newline:]' },
      });
      const output = String((result.data[0] as any)?.output ?? '');
      return output.split('\n').map((id) => id.trim()).filter((id) => id.length > 0);
    });
    const chatIds = testChatId !== ''
      ? [testChatId]
      : Array.from(new Set([OWNER_CHAT_ID, ...followers]));

    for (const chatId of chatIds) {
      await ctx.step(`send-telegram-message-${chatId}`, async () =>
        sdk.runAction({
          appKey: 'TelegramCLIAPI', actionType: 'write', actionKey: 'send_message', connection: 'telegram_bot',
          inputs: { text: header + '\n' + lines.join('\n'), format: 'plaintext', chat_id: chatId, disable_link_preview: 'true' },
        }),
      );
    }

    // Move each hit target up, so the next alert for that pair needs a further rise.
    let moved: Record<string, number> = targets;
    if (hits.length > 0) {
      moved = { ...targets };
      for (const code of hits) {
        moved[code] = Number((rates[code] * (1 + STEP_UP)).toPrecision(6));
      }
      await ctx.step('move-targets', async () =>
        sdk.runAction({
          appKey: 'StorageCLIAPI', actionType: 'write', actionKey: 'set_value', connection: 'storage',
          inputs: { key: 'sgd-targets', value: JSON.stringify(moved) },
        }),
      );
    }

    return { sent: true, hour, summary: sendSummary, hits, rates, targets: moved, recipients: chatIds.length };
  },
});
export default workflow;
