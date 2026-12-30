import {
  ActionRowBuilder,
  ButtonBuilder,
  StringSelectMenuBuilder,
  Events,
  type Guild,
  type Client,
} from "discord.js";
import type { Panel } from "../shared/people";
import { progress } from "../shared/ranking";
import type { Scope, History } from "./history";
import { channel, safeRole, setRole } from "./community";
import { settings, note } from "./peopleStore";
import { variables, payload } from "./studioPayload";
import { blank } from "../shared/studio";
import { listen, outcome } from "./interaction";
import { blocked } from "./autoRoles";
export function panelBody(g: Guild, s: Scope, p: Panel) {
  const doc = p.template
    ? s.studio.get("template", p.template)?.doc
    : { ...blank(), content: p.title };
  if (!doc || doc.controls.length)
    throw Error("Используйте шаблон без кнопок.");
  const desc = p.items
    .map(
      (x) =>
        (x.emoji || "") +
        " " +
        x.label +
        (x.description ? " · " + x.description : ""),
    )
    .join("\n");
  const body = payload(
    g,
    doc,
    variables(g, s, p.channel, undefined, { content: p.title }),
    "",
  );
  const prefix = "pick17:" + p.id + ":";
  if (p.mode === "menu")
    body.components.push(
      new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId(prefix + "menu")
          .setPlaceholder(p.category || "Выбор ролей")
          .setMinValues(p.min)
          .setMaxValues(p.max)
          .addOptions(
            p.items.map((x) => ({
              label: x.label,
              value: x.role,
              description: x.description || undefined,
              emoji: x.emoji || undefined,
            })),
          ),
      ),
    );
  else {
    body.content = [body.content, p.category, desc].filter(Boolean).join("\n");
    if (body.content.length > 2000) throw Error("Сократите текст панели.");
    if (p.mode === "buttons")
      for (let i = 0; i < p.items.length; i += 5)
        body.components.push(
          new ActionRowBuilder<ButtonBuilder>().addComponents(
            p.items.slice(i, i + 5).map((x) => {
              const b = new ButtonBuilder()
                .setCustomId(prefix + x.role)
                .setLabel(x.label)
                .setStyle(x.color);
              if (x.emoji) b.setEmoji(x.emoji);
              return b;
            }),
          ),
        );
  }
  return body;
}
export async function publishPanel(g: Guild, s: Scope, p: Panel) {
  const dest = channel(g, p.channel),
    body = panelBody(g, s, p);
  let msg;
  if (p.message) {
    msg = await dest.messages.fetch(p.message);
    if (msg.author.id !== g.client.user.id) throw Error("Чужая панель.");
    await msg.edit({ ...body, content: body.content ?? null, attachments: [] });
  } else msg = await dest.send(body);
  const cfg = settings(s);
  const saved = cfg.panels.find((x) => x.id === p.id);
  if (!saved) throw Error("Панель удалена.");
  saved.message = msg.id;
  s.state("people17", JSON.stringify(cfg));
  if (p.mode === "reaction") for (const x of p.items) await msg.react(x.emoji);
  note(s, "Бот", "Панель · " + p.title);
}
export function selection(
  p: Panel,
  old: string[],
  values: string[],
  add?: boolean,
) {
  const selected = new Set(old);
  if (p.mode === "menu") {
    selected.clear();
    for (const id of values) selected.add(id);
  } else {
    const id = values[0];
    if (add ?? !selected.has(id)) {
      if (p.max === 1) selected.clear();
      selected.add(id);
    } else selected.delete(id);
  }
  if (
    selected.size < p.min ||
    selected.size > p.max ||
    [...selected].some((id) => !p.items.some((x) => x.role === id))
  )
    throw Error("Проверьте количество выбранных ролей.");
  return selected;
}
const busy = new WeakSet<Guild>();
async function pick(
  g: Guild,
  s: Scope,
  p: Panel,
  user: string,
  values: string[],
  add?: boolean,
) {
  if (busy.has(g)) throw Error("Повторите выбор.");
  busy.add(g);
  try {
    if (p.items.some((x) => x.limit) && g.members.cache.size < g.memberCount)
      await g.members.fetch();
    const m = await g.members.fetch({ user, force: true });
    if (
      blocked(s, m) ||
      (p.required && !m.roles.cache.has(p.required)) ||
      progress(s.scores.get(user)?.xp ?? 0, s.modules().ranking).level < p.level
    )
      throw Error("Требования не выполнены.");
    const old = p.items
        .filter((x) => m.roles.cache.has(x.role))
        .map((x) => x.role),
      next = selection(p, old, values, add);
    for (const x of p.items) {
      const role = safeRole(g, x.role);
      if (old.includes(x.role) === next.has(x.role)) continue;
      if (
        s.people.get("lease", user + ":" + x.role) ||
        (x.limit && next.has(x.role) && role.members.size >= x.limit)
      )
        throw Error("Роль недоступна.");
    }
    for (const id of old) if (!next.has(id)) await setRole(s, m, id, false);
    for (const id of next) if (!old.includes(id)) await setRole(s, m, id, true);
    note(s, user, "Выбор ролей · " + p.title);
  } finally {
    busy.delete(g);
  }
}
export function attachPanels(client: Client, h: History, project: number) {
  listen(client, "pick17", async (i) => {
    if (
      !(i.isButton() || i.isStringSelectMenu()) ||
      !i.inCachedGuild() ||
      !i.customId.startsWith("pick17:")
    )
      return;
    await i.deferReply({ flags: 64 });
    const s = h.scope(project, i.applicationId, i.guildId);
    try {
      const [, id, role] = i.customId.split(":"),
        p = settings(s).panels.find(
          (x) =>
            x.id === id &&
            x.message === i.message.id &&
            x.channel === i.channelId,
        );
      if (
        !p ||
        i.message.author.id !== i.applicationId ||
        p.mode !== (i.isButton() ? "buttons" : "menu")
      )
        throw Error();
      await pick(i.guild, s, p, i.user.id, i.isButton() ? [role] : i.values);
      await i.editReply("Роли обновлены.");
    } catch {
      outcome(i, "Выбор недоступен");
      await i.editReply("Проверьте требования, лимит и доступность ролей.");
    }
  });
  for (const event of [
    Events.MessageReactionAdd,
    Events.MessageReactionRemove,
  ] as const)
    client.on(event, async (r, u, _details) => {
      const g = r.message.guild;
      if (!g || u.bot) return;
      const s = h.scope(project, g.client.user!.id, g.id),
        p = settings(s).panels.find(
          (x) =>
            x.mode === "reaction" &&
            x.message === r.message.id &&
            x.channel === r.message.channelId,
        );
      const item = p?.items.find(
        (x) => x.emoji === r.emoji.toString() || x.emoji === r.emoji.id,
      );
      if (p && item)
        try {
          await pick(
            g,
            s,
            p,
            u.id,
            [item.role],
            event === Events.MessageReactionAdd,
          );
        } catch {
          note(s, u.id, "Выбор реакции отклонён");
        }
    });
}
