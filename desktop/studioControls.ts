import { listen, outcome } from "./interaction";
import {
  ActionRowBuilder,
  ButtonBuilder,
  StringSelectMenuBuilder,
  MessageFlags,
  type Guild,
  type Client,
} from "discord.js";
import type { History } from "./history";
import { safeRole, setRole } from "./community";
import { https } from "../shared/layout";
import type { Control } from "../shared/studio";
export function components(
  g: Guild,
  controls: Control[],
  version: string,
  test = false,
) {
  const rows: (
    | ActionRowBuilder<ButtonBuilder>
    | ActionRowBuilder<StringSelectMenuBuilder>
  )[] = [];
  let row: ActionRowBuilder<ButtonBuilder> | undefined;
  for (const [i, b] of controls.entries()) {
    const id = "studio:" + version + ":" + i;
    if (!b.label.trim() || b.label.length > 80 || b.style < 1 || b.style > 4)
      throw Error("Проверьте подпись и цвет кнопки.");
    if (b.gate && !g.roles.cache.has(b.gate))
      throw Error("Переназначьте роль доступа.");
    if (b.kind === "menu") {
      if (
        !b.roles.length ||
        new Set(b.roles).size !== b.roles.length ||
        b.roles.length > 25 ||
        b.min < 0 ||
        b.max < 1 ||
        b.max > b.roles.length ||
        b.min > b.max
      )
        throw Error("Проверьте роли и границы выбора в меню.");
      const menu = new StringSelectMenuBuilder()
        .setCustomId(id)
        .setDisabled(test)
        .setPlaceholder(b.label)
        .setMinValues(b.min)
        .setMaxValues(b.max)
        .addOptions(
          b.roles.map((value) => ({ value, label: safeRole(g, value).name })),
        );
      rows.push(
        new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu),
      );
      row = undefined;
    } else {
      const item = new ButtonBuilder().setLabel(b.label).setDisabled(test);
      if (b.kind === "link") {
        if (b.gate) throw Error("Для ссылок нельзя ограничить доступ ролью.");
        if (!https(b.value)) throw Error("Укажите ссылку HTTPS.");
        item.setStyle(5).setURL(b.value);
      } else {
        if (["give", "take", "toggle"].includes(b.kind)) safeRole(g, b.value);
        else if (!b.value.trim() || b.value.length > 2000)
          throw Error("Введите ответ до 2000 символов.");
        item.setStyle(b.style).setCustomId(id);
      }
      if (b.emoji) item.setEmoji(b.emoji);
      if (!row || row.components.length === 5) {
        row = new ActionRowBuilder<ButtonBuilder>();
        rows.push(row);
      }
      row.addComponents(item);
    }
  }
  if (rows.length > 5) throw Error("Максимум пять рядов кнопок и меню.");
  return rows;
}
export function attachStudio(client: Client, h: History, project: number) {
  const busy = new Set<string>();
  listen(client, "studio", async (i) => {
    if (
      !(i.isButton() || i.isStringSelectMenu()) ||
      !i.inCachedGuild() ||
      !i.customId.startsWith("studio:")
    )
      return;
    const key = i.guildId + ":" + i.user.id;
    if (busy.has(key)) {
      outcome(i, "Действие уже выполняется");
      await i
        .reply({ content: "Дождитесь предыдущего действия.", flags: 64 })
        .catch(() => {});
      return;
    }
    busy.add(key);
    try {
      await i.deferReply({ flags: MessageFlags.Ephemeral });
      const [, version, index] = i.customId.split(":");
      const scope = h.scope(project, i.guild.client.user.id, i.guildId);
      const entry = scope.studio.get("sent", i.message.id),
        b = entry?.doc.controls[Number(index)];
      if (
        !b ||
        entry?.folder !== version ||
        entry.channel !== i.channelId ||
        i.message.author.id !== i.guild.client.user.id
      )
        throw Error();
      const member = await i.guild.members.fetch({
        user: i.user.id,
        force: true,
      });
      if (
        member.pending ||
        (["give", "take", "toggle", "menu"].includes(b.kind) &&
          (scope.people.get("pending", i.user.id) ||
            (b.kind === "menu" ? b.roles : [b.value]).some((id) =>
              scope.people.get("lease", i.user.id + ":" + id),
            ))) ||
        member.user.bot ||
        (b.gate && !member.roles.cache.has(b.gate))
      )
        throw Error();
      let content = "Роли обновлены.";
      if (i.isStringSelectMenu() && b.kind === "menu") {
        const values = new Set(i.values);
        if (
          values.size < b.min ||
          values.size > b.max ||
          i.values.some((x) => !b.roles.includes(x))
        )
          throw Error();
        for (const role of b.roles) safeRole(i.guild, role);
        for (const role of b.roles)
          if (member.roles.cache.has(role) !== values.has(role))
            await setRole(scope, member, role, values.has(role));
      } else if (i.isButton() && ["give", "take", "toggle"].includes(b.kind))
        content = await setRole(
          scope,
          member,
          b.value,
          b.kind === "toggle" ? undefined : b.kind === "give",
        );
      else if (i.isButton() && ["private", "info"].includes(b.kind))
        content = b.value;
      else throw Error();
      await i.editReply({ content, allowedMentions: { parse: [] } });
    } catch {
      outcome(i, "Действие недоступно");
      await i
        .editReply("Проверьте доступ, актуальность сообщения и права бота.")
        .catch(() => {});
    } finally {
      busy.delete(key);
    }
  });
}
