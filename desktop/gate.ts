import { shortcutGroup } from "./shortcuts";
import { createHash } from "node:crypto";
import type { MusicStatus } from "../shared/music";
import type { Guild, Client, Interaction } from "discord.js";
import type { History } from "./history";
import { gates, outcome, publicResponse } from "./interaction";
import { config } from "./access";
import { evaluate } from "./evaluate";
import { commandLabel, effective } from "../shared/access";
import { custom } from "./studioModules";
import type { Target } from "../shared/studio";
const reasons: Record<string, Target> = {
  disabled: "denyDisabled",
  channel: "denyChannel",
  voice: "denyChannel",
  level: "denyLevel",
  age: "denyLevel",
  cooldown: "denyLimit",
  bot: "denyBot",
  error: "denyError",
};
function denial(check: { code: string; name: string }) {
  if (check.code === "disabled")
    return check.name.includes("Модуль")
      ? "Модуль отключён."
      : "Команда отключена.";
  if (check.code === "cooldown") return check.name;
  return "Не пройдена проверка «" + check.name + "».";
}
export function commandId(i: Interaction) {
  if (i.isChatInputCommand() && shortcutGroup(i.commandName))
    return shortcutGroup(i.commandName) + " " + i.commandName;
  if (i.isChatInputCommand())
    return [i.commandName, i.options.getSubcommand(false)]
      .filter(Boolean)
      .join(" ");
  if (!i.isButton() && !i.isStringSelectMenu()) return "";
  const [prefix, action] = i.customId.split(":");
  if (prefix === "mod") return "userinfo";
  if (prefix !== "dbmusic") return "";
  const map: Record<string, string> = {
    up: "volume",
    down: "volume",
    favorite: "library",
    choose: "play",
    replay: "play",
    cycle: "repeat",
    page: "queue",
  };
  return "music " + (map[action] ?? action);
}
export function installGate(
  client: Client,
  h: History,
  project: number,
  log: (s: string) => void,
  music?: (g: Guild) => MusicStatus | undefined,
) {
  const clicks = new Map<string, number>();
  const pending = new Map<string, { hash: string; until: number }>();
  const cleaned = new Map<string, number>();
  gates.set(client, async (i, fn) => {
    if (!i.guildId) return fn(i);
    if (!i.inCachedGuild() || !i.isRepliable()) return;
    const s = h.scope(project, i.applicationId, i.guildId),
      usage = s.usage,
      now = Date.now();
    let started = false;
    function finish(result: string, reason: string) {
      const end = Date.now();
      usage.finish(i.id, result, reason, end);
      started = false;
      const opt = s.modules().journal;
      if (opt?.enabled && i.inCachedGuild())
        s.journal.add(opt, {
          category: "commands",
          kind: commandId(i) || "Кнопка",
          event: "cmd:" + i.id,
          actor: i.user.id,
          channel: i.channelId ?? undefined,
          roles: [...i.member.roles.cache.keys()],
          parent: i.channel?.parentId ?? undefined,
          created: now,
          detail: [
            result === "ok"
              ? "Выполнено"
              : result === "denied"
                ? "Отказ"
                : result === "confirm"
                  ? "Подтверждение"
                  : "Ошибка",
            reason,
            end - now + " мс",
          ]
            .filter(Boolean)
            .join(" · "),
        });
    }
    try {
      const requested = commandId(i),
        player = requested.startsWith("music ") ? music?.(i.guild) : undefined,
        id =
          requested === "music repeat" &&
          i.isButton() &&
          i.customId === "dbmusic:cycle" &&
          (player?.repeat || player?.loop)
            ? "music loop"
            : requested,
        c = config(s),
        r = effective(c, id),
        ch = i.channel;
      if (!ch || ch.isDMBased()) throw Error();
      if (now > (cleaned.get(i.guildId) ?? 0)) {
        for (const [k, v] of pending) if (v.until < now) pending.delete(k);
        usage.prune(now);
        cleaned.set(i.guildId, now + 60000);
        for (const [k, t] of clicks) if (t < now - 1000) clicks.delete(k);
      }
      const result = id
        ? evaluate(s, c, id, i.member, ch, now, player)
        : undefined;
      if (!usage.start(i.id, id || "Кнопка", i.user.id, ch.id, now)) return;
      started = true;
      let failed = result?.failed;
      if (!i.isChatInputCommand()) {
        const key = i.guildId + ":" + i.user.id;
        if (now - (clicks.get(key) ?? 0) < 800)
          failed = { name: "Подождите секунду.", code: "cooldown", ok: false };
        else clicks.set(key, now);
      }
      if (failed) {
        const reason = denial(failed);
        finish("denied", reason);
        const body = custom(
          i.guild,
          s,
          reasons[failed.code] ?? "denyRole",
          ch.id,
          reason,
          i.member,
          {
            command: commandLabel(id),
            cooldown: String(result?.wait || 1),
            required_level: String(r.level ?? 0),
            required_role: (r.roles ?? [])
              .map((x) => i.guild.roles.cache.get(x)?.name ?? x)
              .join(", "),
            allowed_channels: (r.channels ?? [])
              .map((x) => "<#" + x + ">")
              .join(", "),
            missing_permissions: failed.name,
          },
        );
        await i.reply({
          ...body,
          ...(!body ? { content: reason } : {}),
          flags: r.publicReply ? undefined : 64,
          allowedMentions: { parse: [] },
        });
        return;
      }
      if (
        r.confirm &&
        i.isChatInputCommand() &&
        /^(mod (clear|ban|kick|raid|lock|unlock|timeout|untimeout|voicemute|voiceunmute|mute|slowmode|clearwarns|unban|unmute|unwarn|warn)|role (give|remove|temp|extend)|level |xp )/.test(
          id,
        )
      ) {
        const key = i.guildId + ":" + i.user.id,
          hash = createHash("sha256")
            .update(
              JSON.stringify([id, ch.id, i.options.data], (k, v) =>
                ["member", "user", "role", "channel", "attachment"].includes(k)
                  ? undefined
                  : v,
              ),
            )
            .digest("hex"),
          previous = pending.get(key);
        if (!previous || previous.hash !== hash || previous.until < now) {
          pending.set(key, { hash, until: now + 20000 });
          finish("confirm", "Ожидает подтверждения");
          await i.reply({
            content:
              "Повторите /" +
              id +
              " с теми же параметрами в этом канале в течение 20 секунд для подтверждения.",
            flags: 64,
          });
          return;
        }
        pending.delete(key);
      }
      if (["stats server", "stats top", "rank", "top"].includes(id))
        publicResponse(i, !!r.publicReply);
      if (id === "ping" && r.publicReply === false)
        await i.reply({
          content: "Pong! " + client.ws.ping + " мс",
          flags: 64,
        });
      else await fn(i);
      const problem = outcome(i);
      if (
        problem &&
        i.ephemeral &&
        i.replied &&
        s.studio.get("binding", "denyError")
      ) {
        const response = custom(
          i.guild,
          s,
          "denyError",
          ch.id,
          problem,
          i.member,
          { command: commandLabel(id) },
        );
        if (response) await i.editReply(response).catch(() => {});
      }
      finish(problem ? "error" : "ok", problem ?? "");
    } catch {
      if (started) finish("error", "Ошибка выполнения");
      log("Не удалось выполнить команду");
      if (i.deferred && !i.replied && i.ephemeral)
        await i.editReply(customError(i, s)).catch(() => {});
      else if (!i.deferred && !i.replied)
        await i.reply({ ...customError(i, s), flags: 64 }).catch(() => {});
    }
  });
}
function customError(i: Interaction, s: ReturnType<History["scope"]>) {
  const msg = "Не удалось выполнить команду.";
  return i.inCachedGuild()
    ? (custom(i.guild, s, "denyError", i.channelId ?? "", msg, i.member, {
        command: commandLabel(commandId(i)),
      }) ?? { content: msg })
    : { content: msg };
}
