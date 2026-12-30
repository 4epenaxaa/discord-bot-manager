import { syncOptions } from "./syncOptions";
import { listen, outcome, publicResponse } from "./interaction";
import {
  SlashCommandBuilder,
  PermissionFlagsBits as P,
  Events,
  MessageFlags,
  type Guild,
  type Client,
  type SlashCommandSubcommandBuilder,
} from "discord.js";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { fetchAvatar } from "./card";
import type { History } from "./history";
import { dashboard } from "./statsDashboard";
import {
  metrics,
  leaders,
  display,
  sorted,
  iso,
  type Metric,
  type Dashboard,
} from "../shared/stats";
function period(b: SlashCommandSubcommandBuilder) {
  return b.addIntegerOption((o) =>
    o
      .setName("days")
      .setDescription("Период · по умолчанию 7 дней")
      .addChoices(
        ...[1, 7, 30, 90, 365, 0].map((value, i) => ({
          name: [
            "Сегодня",
            "7 дней",
            "30 дней",
            "90 дней",
            "365 дней",
            "Всё время",
          ][i],
          value,
        })),
      ),
  );
}
export const command = new SlashCommandBuilder()
  .setName("stats")
  .setDescription("Статистика активности · DBM")
  .addSubcommand((b) =>
    period(b.setName("server").setDescription("Активность сервера")),
  )
  .addSubcommand((b) =>
    period(
      b
        .setName("user")
        .setDescription("Моя активность или статистика участника")
        .addUserOption((o) =>
          o.setName("user").setDescription("Участник, по умолчанию вы"),
        ),
    ),
  )
  .addSubcommand((b) =>
    period(
      b
        .setName("channel")
        .setDescription("Статистика канала")
        .addChannelOption((o) =>
          o.setName("channel").setDescription("Канал").setRequired(true),
        ),
    ),
  )
  .addSubcommand((b) =>
    period(
      b
        .setName("top")
        .setDescription("Лидеры")
        .addStringOption((o) =>
          o
            .setName("metric")
            .setDescription("Показатель")
            .addChoices(
              ...leaders.map((value) => ({ name: metrics[value], value })),
            ),
        ),
    ),
  );
export async function syncStats(g: Guild, on: boolean) {
  const existing = (await g.commands.fetch()).find(
    (x) => x.type === 1 && x.name === command.name,
  );
  if (existing && existing.description !== command.description) {
    if (on) throw Error("Команда /stats уже занята.");
    return;
  }
  if (on && !existing) await g.commands.create(command);
  if (!on && existing) await existing.delete();
  if (on && existing) await syncOptions(existing, command.toJSON().options);
}
export async function statsCard(
  d: Dashboard,
  title: string,
  keys: Metric[],
  top?: Metric,
  avatar?: Buffer,
) {
  const rows = top
    ? sorted(d.people, top)
        .slice(0, 10)
        .map((p, i) => [i + 1 + ". " + p.name, display(top, p[top])])
    : keys.map((k) => [metrics[k], display(k, d.current[k])]);
  if (!rows.length) rows.push(["Нет активности", "—"]);
  const canvas = createCanvas(760, 156 + rows.length * 50),
    ctx = canvas.getContext("2d");
  ctx.fillStyle = "#171821";
  ctx.fillRect(0, 0, 760, canvas.height);
  ctx.fillStyle = "#a593ff";
  ctx.fillRect(0, 0, 7, canvas.height);
  let left = 34;
  if (avatar)
    try {
      const img = await loadImage(avatar);
      ctx.drawImage(img, 34, 25, 72, 72);
      left = 126;
    } catch {}
  ctx.font = "bold 29px sans-serif";
  ctx.fillStyle = "#faf9ff";
  ctx.fillText(title.replace(/[\r\n]/g, " "), left, 56, 725 - left);
  ctx.fillStyle = "#c6bcff";
  ctx.font = "19px sans-serif";
  ctx.fillText(
    iso(d.start) +
      " — " +
      iso(d.end) +
      "   ·   UTC" +
      (d.zone >= 0 ? "+" : "") +
      d.zone,
    left,
    89,
  );
  rows.forEach(([label, value], i) => {
    const y = 152 + i * 50;
    ctx.fillStyle = i % 2 ? "#212230" : "#292a3a";
    ctx.fillRect(28, y - 32, 704, 48);
    ctx.fillStyle = "#ededfa";
    ctx.font = "21px sans-serif";
    ctx.textAlign = "left";
    ctx.fillText(label, 48, y, 416);
    ctx.fillStyle = "#b9acff";
    ctx.font = "bold 22px sans-serif";
    ctx.textAlign = "right";
    ctx.fillText(value, 707, y, 230);
  });
  return canvas.toBuffer("image/png");
}
export function attachStatsCommands(
  client: Client,
  history: History,
  project: number,
  log: (s: string) => void,
) {
  const scope = (g: Guild) => history.scope(project, g.client.user.id, g.id);
  const register = (g: Guild) => {
    if (scope(g).modules().stats?.enabled)
      void syncStats(g, true).catch(() =>
        log("Не удалось зарегистрировать /stats · " + g.name),
      );
  };
  client.once(Events.ClientReady, (c) => {
    for (const g of c.guilds.cache.values()) register(g);
  });
  client.on(Events.GuildCreate, register);
  listen(client, "stats", async (i) => {
    if (
      !i.isChatInputCommand() ||
      i.commandName !== "stats" ||
      !i.inCachedGuild()
    )
      return;
    try {
      await i.deferReply(
        publicResponse(i) ? {} : { flags: MessageFlags.Ephemeral },
      );
      const g = i.guild,
        s = scope(g),
        sub = i.options.getSubcommand(),
        days = i.options.getInteger("days") ?? 7;
      if (!s.modules().stats?.enabled) {
        await i.editReply("Статистика выключена.");
        return;
      }
      const user =
        sub === "user" ? (i.options.getUser("user") ?? i.user) : undefined;
      const ch = i.options.getChannel("channel");
      if (ch && !ch.permissionsFor(i.member)?.has(P.ViewChannel)) {
        outcome(i, "Нет доступа к каналу");
        await i.editReply("Канал недоступен.");
        return;
      }
      const d = dashboard(g, s, {
        period: { days },
        user: user?.id,
        channel: ch?.id,
      });
      const metric =
        sub === "top"
          ? ((i.options.getString("metric") ?? "messages") as Metric)
          : undefined;
      const title = metric
        ? "Лидеры · " + metrics[metric]
        : ch
          ? "#" + ch.name
          : user
            ? (g.members.cache.get(user.id)?.displayName ?? user.displayName)
            : g.name + " · " + g.memberCount + " участников";
      const keys: Metric[] = user
        ? ["messages", "voice", "sessions", "average", "days", "xp"]
        : ch
          ? ["messages", "authors", "voice", "sessions", "average", "peak"]
          : ["active", "messages", "voice", "joins", "leaves", "growth"];
      const avatar = user
        ? await fetchAvatar(
            user.displayAvatarURL({ extension: "png", size: 128 }),
          )
        : undefined;
      await i.editReply({
        files: [
          {
            attachment: await statsCard(d, title, keys, metric, avatar),
            name: "stats.png",
          },
        ],
      });
    } catch (error) {
      // Only include known codes. Discord error messages may contain request URLs.
      const code =
        error instanceof Error && "code" in error ? error.code : undefined;
      const reason =
        code === 10062
          ? "Discord больше не принимает ответ. Повторите команду."
          : code === 40060
            ? "Команда уже подтверждена. Проверьте, не запущена ли вторая копия бота."
            : !i.deferred && !i.replied
              ? "Не удалось подтвердить команду в Discord. Проверьте соединение."
              : code === 50013
                ? "Проверьте права на отправку файлов."
                : "Не удалось подготовить или отправить карточку статистики.";
      outcome(i, reason);
      log("/stats · " + reason);
      if (code === 10062 || code === 40060) return;
      if (i.deferred || i.replied) await i.editReply(reason).catch(() => {});
      else
        await i
          .reply({ content: reason, flags: MessageFlags.Ephemeral })
          .catch(() => {});
    }
  });
}
