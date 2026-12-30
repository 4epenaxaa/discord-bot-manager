import {
  Events,
  SlashCommandBuilder,
  type Guild,
  type Client,
  type GuildMember,
} from "discord.js";
import type { Scope, History } from "./history";
import type { Referral } from "../shared/people";
import { settings, note } from "./peopleStore";
import { listen } from "./interaction";
export const inviteCommand = new SlashCommandBuilder()
  .setName("invites")
  .setDescription("Статистика приглашений · DBM")
  .addSubcommand((x) => x.setName("me").setDescription("Мои приглашения"))
  .addSubcommand((x) => x.setName("top").setDescription("Рейтинг приглашающих"))
  .addSubcommand((x) =>
    x
      .setName("user")
      .setDescription("Приглашения участника")
      .addUserOption((o) =>
        o.setName("участник").setDescription("Участник").setRequired(true),
      ),
  );
export type Snapshot = { code: string; uses: number; by: string }[];
const cache = new WeakMap<Guild, Snapshot>(),
  busy = new WeakSet<Guild>();
async function snapshot(g: Guild) {
  return (await g.invites.fetch()).map((x) => ({
    code: x.code,
    uses: x.uses ?? 0,
    by: x.inviterId ?? "",
  }));
}
export function identify(before: Snapshot, after: Snapshot) {
  const changed = after.filter(
    (row) => row.uses > (before.find((x) => x.code === row.code)?.uses ?? 0),
  );
  if (changed.length !== 1) return;
  const x = changed[0];
  if (x.uses - (before.find((y) => y.code === x.code)?.uses ?? 0) === 1)
    return x;
}
export async function prime(g: Guild) {
  try {
    cache.set(g, await snapshot(g));
  } catch {
    cache.delete(g);
  }
}
export async function referral(m: GuildMember, s: Scope) {
  const g = m.guild,
    db = s.people,
    c = settings(s);
  if (!c.track) return;
  const old = db.get<Referral>("ref", m.id)?.value;
  let used: Snapshot[number] | undefined;
  if (busy.has(g)) cache.delete(g);
  else {
    busy.add(g);
    const before = cache.get(g);
    try {
      const next = await snapshot(g);
      if (before && before === cache.get(g)) used = identify(before, next);
      cache.set(g, next);
    } catch {
      cache.delete(g);
    } finally {
      busy.delete(g);
    }
  }
  if (m.user.bot) return;
  const valid =
    !!used?.by &&
    used.by !== m.id &&
    Date.now() - m.user.createdTimestamp >= c.age * 86400000;
  const ref: Referral = {
    user: m.id,
    active: true,
    counted: valid,
    by: used?.by ?? "",
    code: used?.code ?? "",
    uses: used?.uses ?? 0,
  };
  db.put("source", m.id, ref);
  const saved = old ? { ...old, active: true } : ref;
  db.put("ref", m.id, saved);
  if (saved.by && saved.counted) db.put("watch", saved.by, true);
  note(
    s,
    m.id,
    used
      ? "Приглашение · " +
          used.code +
          (old ? " · повторный вход" : valid ? "" : " · без зачёта")
      : "Источник приглашения неизвестен",
  );
}
export function left(s: Scope, user: string) {
  const ref = s.people.get<Referral>("ref", user)?.value;
  if (ref) s.people.put("ref", user, { ...ref, active: false });
}
export function attachInvites(client: Client, h: History, project: number) {
  const scope = (g: Guild) => h.scope(project, g.client.user!.id, g.id);
  client.on(Events.InviteDelete, (i) => {
    const g = i.guild;
    if (g && "invites" in g && settings(scope(g)).track) {
      cache.set(
        g,
        (cache.get(g) ?? []).filter((x) => x.code !== i.code),
      );
      note(scope(g), i.inviterId ?? "—", "Удалено приглашение · " + i.code);
    }
  });
  client.on(Events.InviteCreate, (i) => {
    const g = i.guild;
    if (g && "invites" in g && cache.has(g))
      cache
        .get(g)!
        .push({ code: i.code, by: i.inviterId ?? "", uses: i.uses ?? 0 });
  });
  listen(client, "invites", async (i) => {
    if (
      !i.isChatInputCommand() ||
      !i.inCachedGuild() ||
      i.commandName !== "invites"
    )
      return;
    const s = scope(i.guild),
      rows = s.people
        .list<Referral>("ref")
        .map((x) => x.value)
        .filter((x) => x.counted);
    const top = new Map<string, number>();
    for (const x of rows) if (x.active) top.set(x.by, (top.get(x.by) ?? 0) + 1);
    const user = i.options.getUser("участник")?.id ?? i.user.id,
      total = rows.filter((x) => x.by === user).length,
      active = top.get(user) ?? 0;
    const content =
      i.options.getSubcommand() === "top"
        ? [...top]
            .sort((a, b) => b[1] - a[1])
            .slice(0, 10)
            .map(([id, n], j) => j + 1 + ". <@" + id + "> · " + n)
            .join("\n") || "Пока нет приглашений."
        : "<@" +
          user +
          "> · всего " +
          total +
          " · осталось " +
          active +
          " · вышло " +
          (total - active);
    await i.reply({
      content: settings(s).track ? content : "Учёт приглашений отключён.",
      flags: 64,
      allowedMentions: { parse: [] },
    });
  });
}
