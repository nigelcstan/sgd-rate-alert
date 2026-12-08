import { defineDurable } from '@zapier/zapier-durable';
import { createZapierSdk } from '@zapier/zapier-sdk';

const sdk = createZapierSdk();

// Scheduled rate updates are sent at these Singapore hours, whether or not a target is reached.
const SUMMARY_HOURS = [10, 13, 18, 22];
const TARGETS: Record<string, number> = { MYR: 3.25, THB: 26.25, TWD: 25.6, KRW: 1018, JPY: 124.2, CNY: 5.18, IDR: 14240, AUD: 1.18, USD: 0.775, EUR: 0.713 };
// Every Telegram chat that follows the bot gets each update and alert. Add a chat ID here when someone new messages the bot.
const CHAT_IDS = ['761932504', '541950261', '1233193880', '7420011309'];

const workflow = defineDurable({
  name: 'sgd-rate-alert',
  run: async (ctx, rawInput) => {
    const force = (rawInput as { force?: boolean } | null)?.force === true;
    const hour = await ctx.step('get-singapore-hour', async () =>
      Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hour12: false, timeZone: 'Asia/Singapore' }).format(new Date())),
    );
    // Test runs (force) never send a scheduled update; they only send if a target is reached.
    const sendSummary = !force && SUMMARY_HOURS.includes(hour);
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
    for (const chatId of CHAT_IDS) {
      await ctx.step(`send-telegram-message-${chatId}`, async () =>
        sdk.runAction({
          appKey: 'TelegramCLIAPI', actionType: 'write', actionKey: 'send_message', connection: 'telegram_bot',
          inputs: { text: header + '\n' + lines.join('\n'), format: 'plaintext', chat_id: chatId, disable_link_preview: 'true' },
        }),
      );
    }
    return { sent: true, hour, summary: sendSummary, hits, rates, recipients: CHAT_IDS.length };
  },
});
export default workflow;
