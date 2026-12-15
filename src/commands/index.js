/**
 * Command registry.
 *
 * A command is a plain object. `src/commands/*.js` each default-export an
 * array of them; `loadCommands` flattens the arrays into one Map so dispatch
 * is an O(1) lookup by name or alias.
 *
 * Shape:
 * {
 *   name: 'ping',            // what the user types after the prefix
 *   aliases: ['p'],          // optional shortcuts
 *   category: 'main',        // used to group the menu
 *   description: '...',
 *   usage: '.ping',
 *   groupOnly: false,        // only usable inside a group chat
 *   adminOnly: false,        // requires the sender to be a group admin
 *   botAdmin: false,         // requires the BOT to be a group admin
 *   ownerOnly: false,        // restricted to the configured owner
 *   execute(ctx) {}          // ctx is built by the message handler
 * }
 */

import main from './main.js';
import group from './group.js';
import groupx from './groupx.js';
import tools from './tools.js';
import media from './media.js';
import moderation from './moderation.js';
import ops from './ops.js';
import ai from './ai.js';
import fun from './fun.js';
import economy from './economy.js';
import owner from './owner.js';
import settings from './settings.js';
import web from './web.js';
import remind from './remind.js';
import responder from './responder.js';
import activity from './activity.js';
import attack from './attack.js';

const MODULES = [
  main,
  group,
  groupx,
  tools,
  media,
  moderation,
  ops,
  ai,
  fun,
  economy,
  owner,
  settings,
  web,
  remind,
  responder,
  activity,
  attack,
];

const registry = new Map();
const categories = new Map();

export function loadCommands() {
  registry.clear();
  categories.clear();

  for (const list of MODULES) {
    for (const cmd of list) {
      if (!cmd?.name || typeof cmd.execute !== 'function') {
        console.warn('[commands] skipped malformed command:', cmd?.name ?? cmd);
        continue;
      }
      registry.set(cmd.name.toLowerCase(), cmd);
      for (const alias of cmd.aliases ?? []) {
        registry.set(String(alias).toLowerCase(), cmd);
      }
      const cat = cmd.category ?? 'main';
      if (!categories.has(cat)) categories.set(cat, []);
      // Register under the canonical name only, so aliases don't duplicate
      // in the menu.
      if (!categories.get(cat).some((c) => c.name === cmd.name)) {
        categories.get(cat).push(cmd);
      }
    }
  }
  return registry;
}

/** Resolve a typed command word to its definition, or undefined. */
export function findCommand(word) {
  return registry.get(String(word ?? '').toLowerCase());
}

/** Canonical names, in registration order — used for `.help <cmd>`. */
export function allCommands() {
  const seen = new Set();
  const out = [];
  for (const cmd of registry.values()) {
    if (seen.has(cmd.name)) continue;
    seen.add(cmd.name);
    out.push(cmd);
  }
  return out;
}

/** `{ main: [...], group: [...] }` in a stable order, for the menu. */
export function commandsByCategory() {
  const order = ['main', 'group', 'moderation', 'media', 'tools', 'ai', 'fun', 'economy', 'ops', 'owner', 'settings'];
  const out = {};
  for (const key of order) if (categories.has(key)) out[key] = categories.get(key);
  for (const [key, list] of categories) if (!(key in out)) out[key] = list;
  return out;
}

export function commandCount() {
  return allCommands().length;
}
