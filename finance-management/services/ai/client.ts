// One request to Cloudflare Workers AI. Errors never quote the prompt or the answer: both hold the user's own words.
import keys from '../../config/keys';

const MODEL = '@cf/google/gemma-4-26b-a4b-it';
const NEURONS_PER_INPUT_TOKEN = 9091 / 1e6;
const NEURONS_PER_OUTPUT_TOKEN = 27273 / 1e6;
export const AI_TIMEOUT_MS = 30_000;

export interface AiRequest {
  system: string;
  user: string;
  schema: { name: string; schema: object };
  maxTokens: number;
}

export const isAiConfigured = (): boolean => Boolean(keys.CF_AI_ACCOUNT_ID && keys.CF_AI_API_TOKEN);

// The most a request can cost: a token is never less than one byte.
export const maxNeurons = ({ system, user, schema, maxTokens }: AiRequest): number =>
  Buffer.byteLength(system + user + JSON.stringify(schema)) * NEURONS_PER_INPUT_TOKEN + maxTokens * NEURONS_PER_OUTPUT_TOKEN;

// `neurons` is null when the answer does not say what it used.
export const askAi = async ({ system, user, schema, maxTokens }: AiRequest): Promise<{ content: string; neurons: number | null }> => {
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${keys.CF_AI_ACCOUNT_ID}/ai/run/${MODEL}`, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(AI_TIMEOUT_MS),
    headers: { Authorization: `Bearer ${keys.CF_AI_API_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
      max_completion_tokens: maxTokens,
      temperature: 0,
      // Reasoning is on by default and would use up the output limit.
      chat_template_kwargs: { enable_thinking: false },
      response_format: { type: 'json_schema', json_schema: { ...schema, strict: true } },
    }),
  });
  const body: any = await res.json().catch(() => null);
  if (!res.ok || !body?.success) {
    throw new Error(`Workers AI answered ${res.status}, code ${Number(body?.errors?.[0]?.code) || 'none'}`);
  }
  const content = body.result?.choices?.[0]?.message?.content;
  if (typeof content !== 'string') throw new Error('Workers AI sent no text');
  const { prompt_tokens: input, completion_tokens: output } = body.result.usage || {};
  const known = Number.isFinite(input) && Number.isFinite(output);
  return { content, neurons: known ? input * NEURONS_PER_INPUT_TOKEN + output * NEURONS_PER_OUTPUT_TOKEN : null };
};
