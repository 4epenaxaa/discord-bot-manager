import { creatorId } from "./creator";
import { syncOptions } from "./syncOptions";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  SlashCommandBuilder,
  PermissionFlagsBits as P,
  type Guild,
  type GuildMember,
} from "discord.js";
import type { Scope } from "./history";
import { formatVoiceTime, progress } from "../shared/ranking";
import { caseLabels, type Options, type Right } from "../shared/moderation";

export const infoCommand = new SlashCommandBuilder()
  .setName("userinfo")
  .setDescription("Карточка участника · DBM")
  .addUserOption((o) =>
    o.setName("участник").setDescription("Чью карточку открыть"),
  );
export async function syncInfo(g: Guild, on: boolean) {
  const list = await g.commands.fetch();
  const cmd = list.find((c) => c.type === 1 && c.name === "userinfo");
  if (cmd && cmd.description !== infoCommand.description) {
    if (on) throw Error("Команда /userinfo уже занята.");
    return;
  }
  if (on && cmd) await syncOptions(cmd, infoCommand.toJSON().options);
  if (on && !cmd) await g.commands.create(infoCommand);
  if (!on && cmd) await cmd.delete();
}
export function rightFor(action: string): Right {
  switch (action) {
    case "warn":
    case "ban":
    case "kick":
    case "clear":
      return action;
    case "history":
    case "warnings":
      return "history";
    case "voicemute":
    case "mute":
    case "timeout":
      return "timeout";
    case "slowmode":
    case "lock":
    case "unlock":
      return "channel";
    case "raid":
      return "settings";
    default:
      return "undo";
  }
}
export function allowed(p: Options, right: Right, m: GuildMember) {
  const roles = p.access?.[right];
  return (
    !roles?.length ||
    m.id === creatorId ||
    m.permissions.has(P.Administrator) ||
    roles.some((id) => m.roles.cache.has(id))
  );
}
export function canView(scope: Scope, m: GuildMember) {
  return (
    m.permissions.has(P.ModerateMembers) &&
    allowed(scope.policy(), "history", m)
  );
}
export function userCard(scope: Scope, m: GuildMember, privateInfo: boolean) {
  const r = scope.modules().ranking;
  const score = scope.scores.get(m.id)?.xp ?? 0;
  const lines = [
    "Регистрация · <t:" + Math.floor(m.user.createdTimestamp / 1000) + ":D>",
    m.joinedTimestamp
      ? "На сервере <t:" + Math.floor(m.joinedTimestamp / 1000) + ":R>"
      : "",
  ];
  if (r.enabled)
    lines.push(
      "Уровень " + progress(score, r).level + " · " + score + " XP",
      "В голосовых каналах · " + formatVoiceTime(scope.voiceTime.total(m.id)),
    );
  const components: ActionRowBuilder<ButtonBuilder>[] = [];
  if (privateInfo) {
    const counts = scope.counts(m.id);
    lines.push(
      "Активных предупреждений · " + scope.warnings(m.id),
      "Мутов · " +
        counts.mutes +
        " · Банов · " +
        counts.bans +
        " за срок хранения",
    );
    components.push(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        ...["history", "warnings"].map((kind, i) =>
          new ButtonBuilder()
            .setStyle(ButtonStyle.Secondary)
            .setCustomId("mod:" + kind + ":" + m.id)
            .setLabel(i ? "Предупреждения" : "История наказаний"),
        ),
      ),
    );
  }
  return {
    embeds: [
      {
        color: 0x9284fc,
        title: m.displayName,
        thumbnail: { url: m.displayAvatarURL() },
        description: lines.filter(Boolean).join("\n"),
      },
    ],
    components,
  };
}
export function historyText(scope: Scope, id: string, warnings: boolean) {
  const rows = warnings ? scope.warningsFor(id) : scope.punishments(id);
  return rows.length
    ? rows
        .slice(0, 10)
        .map(
          (x) =>
            "#" +
            x.event +
            " · " +
            caseLabels[x.action] +
            " · " +
            new Date(x.created).toLocaleDateString("ru") +
            " · " +
            x.reason.slice(0, 90),
        )
        .join("\n")
        .slice(0, 1900)
    : warnings
      ? "Активных предупреждений нет."
      : "Наказаний нет.";
}
