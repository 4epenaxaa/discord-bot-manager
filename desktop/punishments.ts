import { creatorId } from "./creator";
import { custom } from "./studioModules";
import type { Guild, GuildMember } from "discord.js";
import { randomUUID } from "node:crypto";
import type { Scope } from "./history";
import type { Request } from "../shared/moderation";
import { sanctions } from "../shared/moderation";

export async function punish(
  g: Guild,
  scope: Scope,
  input: Request,
  actor: string,
  event: string = randomUUID(),
  member?: GuildMember,
  automatic = false,
  channel?: string,
): Promise<string> {
  const { action, user, minutes = 0 } = input;
  if (
    (user === creatorId || member?.id === creatorId) &&
    ["warn", "timeout", "kick", "ban"].includes(action)
  )
    throw Error("Создатель DBM защищён от наказаний.");
  const policy = scope.policy();
  const reason = input.reason.trim() || "Причина не указана";
  if (
    !Object.hasOwn(sanctions, action) ||
    !Number.isInteger(minutes) ||
    minutes < 0 ||
    minutes > 40320 ||
    reason.length > 200
  )
    throw Error("Проверьте параметры наказания.");
  const record = {
    event,
    actor,
    action,
    target: user,
    created: Date.now(),
    reason,
  };
  const audit = "DBM " + event + " · " + actor + " · " + reason;
  if (action === "unban") {
    await g.members.unban(user, audit);
    scope.cancelBans(user);
    scope.record(record);
    return "Бан снят.";
  }
  if (action === "unwarn" || action === "clearwarns") {
    const n = scope.revoke(
      user,
      action === "unwarn" ? input.event || "" : undefined,
    );
    if (!n) throw Error("Активное предупреждение не найдено.");
    scope.record({ ...record, reason: reason + " · " + (input.event || n) });
    return "Снято предупреждений · " + n;
  }
  const m = member ?? (await g.members.fetch(user));
  if (!m.manageable || m.id === g.ownerId || m.id === actor)
    throw Error("Проверьте участника и иерархию ролей.");
  const duration =
    minutes && ["timeout", "ban"].includes(action)
      ? " · " + minutes + " мин"
      : "";
  const notify = async () => {
    if (policy.notify)
      await m
        .send(
          custom(
            g,
            scope,
            automatic ? "auto" : "moderation",
            channel ?? "",
            [g.name, sanctions[action] + duration, reason, "№ " + event].join(
              "\n",
            ),
            m,
            { reason, action: sanctions[action] },
          ) ?? {
            content:
              g.name +
              " · " +
              sanctions[action] +
              duration +
              "\n" +
              reason +
              "\n№ " +
              event,
            allowedMentions: { parse: [] },
          },
        )
        .catch(() => {});
  };
  if (action === "warn") {
    if (
      !scope.record(record, {
        channel,
        roles: m.roles?.cache ? [...m.roles.cache.keys()] : [],
      })
    )
      return "Уже записано.";
    const n = scope.warnings(user);
    const step =
      policy.steps?.find((s) => s.count === n) ??
      (!policy.steps?.length && policy.auto && n % 3 === 0
        ? { action: "timeout" as const, minutes: 10 }
        : undefined);
    await notify();
    let result = "Предупреждений · " + n + " · № " + event;
    if (step && step.action !== "warn" && scope.warnings(user) === n) {
      try {
        result +=
          "\n" +
          (await punish(
            g,
            scope,
            {
              action: step.action,
              user,
              minutes: step.minutes,
              reason: "Порог предупреждений · " + n,
            },
            "Автомодерация",
            event + "-auto",
            m,
            true,
          ));
      } catch {
        result +=
          "\nАвтонаказание не применено. Проверьте права и состояние участника.";
        scope.record({
          ...record,
          event: event + "-failed",
          action: "failed",
          reason: result.slice(-90),
        });
      }
    }
    return result;
  }
  if (action === "unmute" && m.moderatable) await m.timeout(null, audit);
  else if (action === "timeout" && minutes && m.moderatable) {
    if (automatic && m.isCommunicationDisabled())
      return "Действующий тайм-аут сохранён.";
    await m.timeout(minutes * 60000, audit);
  } else if (action === "kick" && m.kickable) await m.kick(audit);
  else if (action === "ban" && m.bannable) {
    if (
      minutes &&
      !scope.record({
        ...record,
        action: "pending",
        reason: reason + duration,
        expires: Date.now() + minutes * 60000,
      })
    )
      return "Действие уже зарегистрировано.";
    try {
      await m.ban({ reason: audit });
    } catch (e) {
      if (
        (e as { status: number }).status >= 400 &&
        (e as { status: number }).status < 500
      )
        scope.finish(event);
      throw e;
    }
    if (minutes) scope.confirmBan(event);
  } else throw Error("Действие недоступно для этого участника.");
  if (action !== "ban" || !minutes)
    scope.record({ ...record, reason: reason + duration });
  await notify();
  return sanctions[action] + duration + " · № " + event;
}
