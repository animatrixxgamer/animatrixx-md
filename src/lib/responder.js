/**
 * AUTO-RESPONDER RULES
 * ====================
 * Per-chat "if a message contains X, answer Y" rules. Useful for FAQs
 * ("price", "location", "opening hours") without writing a command for each.
 *
 * Kept intentionally dumb: plain case-insensitive substring match, no regex.
 * A regex field in a chat-controlled config is how bots get ReDoS'd, and
 * nobody setting up a support group needs lookaheads.
 *
 * Stored as `rules:<chat>` -> [{ trigger, reply, at }].
 */

const MAX_RULES = 30;
const key = (chat) => `rules:${chat}`;

export async function listRules(store, chat) {
  return (await store.get(key(chat), [])) ?? [];
}

export async function addRule(store, chat, trigger, reply) {
  const cleanTrigger = String(trigger ?? '').trim();
  const cleanReply = String(reply ?? '').trim();
  if (!cleanTrigger) throw new Error('the trigger is empty');
  if (!cleanReply) throw new Error('the reply is empty');

  const rules = await listRules(store, chat);
  if (rules.length >= MAX_RULES) throw new Error(`this chat already has ${MAX_RULES} rules`);
  if (rules.some((r) => r.trigger.toLowerCase() === cleanTrigger.toLowerCase())) {
    throw new Error(`a rule for "${cleanTrigger}" already exists`);
  }

  const next = [...rules, { trigger: cleanTrigger, reply: cleanReply, at: Date.now() }];
  await store.set(key(chat), next);
  return next;
}

export async function removeRule(store, chat, ref) {
  const rules = await listRules(store, chat);
  const idx = Number(ref) - 1;
  if (!rules[idx]) return null;
  const [gone] = rules.splice(idx, 1);
  await store.set(key(chat), rules);
  return gone;
}

export async function clearRules(store, chat) {
  const rules = await listRules(store, chat);
  await store.delete(key(chat));
  return rules.length;
}

/** First rule whose trigger appears in `text`, or null. */
export async function matchRule(store, chat, text) {
  const rules = await listRules(store, chat);
  if (!rules.length) return null;
  const lower = String(text).toLowerCase();
  return rules.find((r) => lower.includes(r.trigger.toLowerCase())) ?? null;
}
