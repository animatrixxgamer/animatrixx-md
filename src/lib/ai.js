import config from '../../config.js';

/**
 * AI BRIDGE
 * =========
 * One thin wrapper over any OpenAI-compatible `/chat/completions` endpoint.
 * Point `AI_BASE_URL` + `AI_API_KEY` at OpenAI, OpenRouter, Groq, Together or
 * a local llama.cpp server and everything in `commands/ai.js` just works.
 *
 * No SDK: a `fetch` keeps the dependency list at zero, which matters when the
 * whole bot has to install on a phone.
 */

export function aiReady() {
  return Boolean(config.ai.apiKey);
}

/** Human-readable reason the AI commands are off. */
export function aiStatus() {
  if (!config.ai.apiKey) {
    return 'AI is not configured. Set `AI_API_KEY` (and optionally `AI_MODEL`, `AI_BASE_URL`) and restart.';
  }
  return `AI ready — model \`${config.ai.model}\``;
}

/**
 * @param {object[]} messages  [{ role: 'user'|'assistant'|'system', content }]
 * @param {object}   opts      { system, temperature, maxTokens, timeout }
 */
export async function chat(messages, opts = {}) {
  if (!aiReady()) throw new Error('AI_API_KEY is not set');

  const {
    system = config.ai.persona,
    temperature = 0.8,
    maxTokens = config.ai.maxTokens,
    timeout = 60_000,
  } = opts;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);

  try {
    const res = await fetch(`${config.ai.baseUrl.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${config.ai.apiKey}`,
      },
      body: JSON.stringify({
        model: config.ai.model,
        temperature,
        max_tokens: maxTokens,
        messages: [{ role: 'system', content: system }, ...messages],
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`AI endpoint ${res.status}: ${body.slice(0, 180)}`);
    }

    const data = await res.json();
    const text = data?.choices?.[0]?.message?.content?.trim();
    if (!text) throw new Error('AI returned an empty reply');
    return text;
  } finally {
    clearTimeout(timer);
  }
}

/** Per-chat conversation memory kept in the JSON store. */
export async function getHistory(store, chat) {
  return (await store.get(`ai:${chat}`)) ?? [];
}

export async function pushHistory(store, chat, role, content) {
  const history = await getHistory(store, chat);
  history.push({ role, content });
  const max = config.ai.memoryTurns * 2;
  const trimmed = history.slice(-max);
  await store.set(`ai:${chat}`, trimmed);
  return trimmed;
}

export async function clearHistory(store, chat) {
  await store.delete(`ai:${chat}`);
}

/**
 * Turn a transcript into one dense summary. Used by `.summarize`.
 */
export async function summarize(lines, { lang = 'English' } = {}) {
  const transcript = lines.join('\n').slice(-12_000);
  return chat(
    [
      {
        role: 'user',
        content:
          `Summarise this WhatsApp conversation in ${lang}.\n` +
          'Format: 5-8 bullet points, then "Action items:" with anything that ' +
          `someone committed to do.\n\n---\n${transcript}`,
      },
    ],
    { system: 'You are a precise meeting-notes assistant.', temperature: 0.3, maxTokens: 700 }
  );
}
