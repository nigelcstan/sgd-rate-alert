import { defineDurable } from '@zapier/zapier-durable';
import { createZapierSdk } from '@zapier/zapier-sdk';

const sdk = createZapierSdk();

// Scheduled rate updates are sent at these Singapore hours, whether or not a target is reached.
const SUMMARY_HOURS = [10, 13, 18, 22];
const TARGETS: Record<string, number> = { MYR: 3.25, THB: 26.25, TWD: 25.6, KRW: 1018, JPY: 124.2, CNY: 5.18, IDR: 14240, AUD: 1.18, USD: 0.775, EUR: 0.713 };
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

    const codes = Object.keys(TARGETS);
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

    const hits = codes.filter((code) => rates[code] >= TARGETS[code]);
    if (!sendSummary && hits.length === 0) { return { sent: false, hour, rates }; }

    const lines = codes.map((code) => {
      const reached = rates[code] >= TARGETS[code];
      return `SGD→${code}: ${rates[code].toFixed(4)} (target ${TARGETS[code]})${reached ? ' TARGET REACHED' : ''}`;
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
    return { sent: true, hour, summary: sendSummary, hits, rates, followers, recipients: chatIds.length };
  },
});
export default workflow;
