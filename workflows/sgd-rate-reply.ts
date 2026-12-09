import { defineDurable } from '@zapier/zapier-durable';
import { createZapierSdk } from '@zapier/zapier-sdk';

const sdk = createZapierSdk();

// Starting targets. The live targets are kept under 'sgd-targets' in Storage by Zapier and move after each hit.
const DEFAULT_TARGETS: Record<string, number> = { MYR: 3.25, THB: 26.25, TWD: 25.6, KRW: 1018, JPY: 124.2, CNY: 5.18, IDR: 14240, AUD: 1.18, USD: 0.775, EUR: 0.713 };

// Names shown in replies where the code alone is not enough. TWD is also called New Taiwan dollar (NTD).
const LABELS: Record<string, string> = { TWD: 'TWD (NTD)' };

const ALIASES: Record<string, string[]> = {
  MYR: ['myr', 'ringgit', 'malaysian', 'malaysia'],
  THB: ['thb', 'baht', 'thai'],
  TWD: ['twd', 'ntd', 'new taiwan dollar', 'taiwan', 'taiwanese'],
  KRW: ['krw', 'korean won', 'korean'],
  JPY: ['jpy', 'yen', 'japanese'],
  CNY: ['cny', 'rmb', 'yuan', 'renminbi', 'chinese'],
  IDR: ['idr', 'rupiah', 'indonesian'],
  AUD: ['aud', 'australian'],
  USD: ['usd', 'us dollar', 'american'],
  EUR: ['eur', 'euro'],
};

// Messages that ask about rates but do not name a supported pair get a short hint.
const RATE_QUESTION = /\b(rate|rates|currency|exchange|fx)\b/i;

// Returns the first supported currency code whose name or code appears as a whole word in the message.
function findTargetCode(text: string): string | null {
  const lower = text.toLowerCase();
  for (const code of Object.keys(ALIASES)) {
    for (const word of ALIASES[code]) {
      if (new RegExp('\\b' + word + '\\b').test(lower)) { return code; }
    }
  }
  return null;
}

const workflow = defineDurable({
  name: 'sgd-rate-reply',
  run: async (ctx, rawInput) => {
    const msg = (rawInput ?? {}) as any;
    const chatId = String(msg?.chat?.id ?? '');
    const text = String(msg?.text ?? '');
    if (!chatId || msg?.from?.is_bot === true) { return { skipped: true, reason: 'no-chat-or-bot' }; }
    // Remember every chat that messages the bot, so the scheduled updates reach it too.
    await ctx.step('remember-follower', async () =>
      sdk.runAction({
        appKey: 'StorageCLIAPI', actionType: 'write', actionKey: 'list_push', connection: 'storage',
        inputs: { key: 'sgd-followers', value: chatId, location: 'tail_set' },
      }),
    );

    const code = findTargetCode(text);
    if (!code) {
      if (!RATE_QUESTION.test(text)) { return { skipped: true, reason: 'not-a-rate-question' }; }
      await ctx.step('reply-pair-help', async () => sdk.runAction({ appKey: 'TelegramCLIAPI', actionType: 'write', actionKey: 'send_message', connection: 'telegram_bot',
        inputs: { text: 'Name a currency pair, for example: SGD to MYR or SGD to Thai baht.', format: 'plaintext', chat_id: chatId, disable_link_preview: 'true' } }));
      return { replied: 'help' };
    }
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

    const rate: number = await ctx.step('fetch-sgd-pair-rate', async () => {
      const result = await sdk.runAction({ appKey: 'App234120CLIAPI', actionType: 'write', actionKey: 'latest_rates', connection: 'currencyapi',
        inputs: { base_currency: 'SGD', currencies: code, precision: 4 } });
      const quotes = (result.data[0] as any).data;
      return quotes[code].value;
    });
    const target = targets[code];
    const reached = rate >= target;
    const label = LABELS[code] ?? code;
    const reply = `SGD→${label}: ${rate.toFixed(4)} (target ${target})${reached ? ' TARGET REACHED' : ''}`;
    await ctx.step('reply-pair-rate', async () => sdk.runAction({ appKey: 'TelegramCLIAPI', actionType: 'write', actionKey: 'send_message', connection: 'telegram_bot',
      inputs: { text: reply, format: 'plaintext', chat_id: chatId, disable_link_preview: 'true' } }));
    return { replied: code, rate, target };
  },
});
export default workflow;
