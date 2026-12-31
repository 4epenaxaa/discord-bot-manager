import { shortcutGroup } from "./shortcuts";
import { Events, type Client, type Interaction } from "discord.js";
type Handler = (i: Interaction) => Promise<void>;
export type Gate = (i: Interaction, fn: Handler) => Promise<void>;
export const gates = new WeakMap<Client, Gate>();
const visibility = new WeakMap<Interaction, boolean>();
export function publicResponse(i: Interaction, enabled?: boolean) {
  if (enabled !== undefined) visibility.set(i, enabled);
  return visibility.get(i) === true;
}
const results = new WeakMap<Interaction, string>();
export function outcome(i: Interaction, reason?: string) {
  if (reason) results.set(i, reason);
  return results.get(i);
}
const routes = new WeakMap<Client, Map<string, Handler>>();
export function listen(client: Client, group: string, fn: Handler) {
  const gate = gates.get(client);
  if (!gate) {
    client.on(Events.InteractionCreate, fn);
    return;
  }
  const existing = routes.get(client);
  if (existing) {
    existing.set(group, fn);
    return;
  }
  const handlers = new Map([[group, fn]]);
  routes.set(client, handlers);
  client.on(Events.InteractionCreate, (i) => {
    let key = "";
    if (i.isChatInputCommand()) {
      if (i.commandName === "mod") return;
      const n = shortcutGroup(i.commandName) ?? i.commandName;
      key = ["banner", "level", "xp", "rank", "top"].includes(n)
        ? "rank"
        : n === "userinfo"
          ? "mod"
          : n;
    } else if (i.isButton() || i.isStringSelectMenu()) {
      const prefix = i.customId.split(":")[0];
      key = prefix === "dbmusic" ? "music" : prefix;
    }
    const handler = handlers.get(key);
    if (handler) return gate(i, handler);
  });
}
