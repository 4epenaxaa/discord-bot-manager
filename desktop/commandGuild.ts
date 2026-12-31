import { Events, type Client, type Guild } from "discord.js";

export function onCommandGuild(
  client: Client,
  register: (g: Guild) => Promise<void>,
  log: (message: string) => void,
  label: string,
) {
  const pending = new Set<string>();
  function run(g: Guild) {
    if (!g.available || pending.has(g.id)) return;
    pending.add(g.id);
    void register(g)
      .catch(() => log("Не удалось обновить " + label + " · " + g.name))
      .finally(() => pending.delete(g.id));
  }
  function start() {
    for (const g of client.guilds.cache.values()) run(g);
  }
  client.once(Events.ClientReady, start);
  client.on(Events.GuildCreate, run);
  client.on(Events.GuildAvailable, run);
  return () => {
    client.off(Events.ClientReady, start);
    client.off(Events.GuildCreate, run);
    client.off(Events.GuildAvailable, run);
  };
}
