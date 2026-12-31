import { creatorId } from "./creator";
import {
  type GuildMember,
  type GuildBasedChannel,
  PermissionFlagsBits as P,
} from "discord.js";
import type { MusicStatus } from "../shared/music";
import { effective, type Config, category } from "../shared/access";
import { progress } from "../shared/ranking";
import { botRight, actions, permissionNames, localRecords } from "./moderation";
import { allowed, rightFor } from "./memberInfo";
import type { Scope } from "./history";
export function evaluate(
  s: Scope,
  c: Config,
  id: string,
  m: GuildMember,
  ch: GuildBasedChannel,
  now = Date.now(),
  music?: MusicStatus,
) {
  const g = m.guild,
    r = effective(c, id),
    owner = m.id === g.ownerId,
    checks: { name: string; ok: boolean; code: string }[] = [];
  const check = (code: string, name: string, ok: boolean) =>
    checks.push({ name, ok, code });
  const has = (ids: string[] = []) => ids.some((x) => m.roles.cache.has(x)),
    matches = (users: string[] = [], roles: string[] = []) =>
      users.includes(m.id) || has(roles);
  const group = (names: string[] = []) =>
    c.groups?.some((x) => names.includes(x.name) && matches(x.users, x.roles));
  const perms = ch.permissionsFor(m),
    bot = g.members.me && ch.permissionsFor(g.members.me);
  const policy = s.policy(),
    modules = s.modules(),
    action = id.split(" ")[1],
    mod = id.startsWith("mod "),
    rank = category(id) === "Рейтинг";
  check(
    "disabled",
    "Команда включена в настройках",
    owner || r.enabled !== false,
  );
  check(
    "disabled",
    "Модуль включён",
    mod || id === "userinfo"
      ? policy.enabled
      : rank
        ? modules.ranking.enabled
        : id.startsWith("stats ")
          ? !!modules.stats?.enabled
          : true,
  );
  check(
    "role",
    "Пользователь и роли вне запретов",
    owner ||
      m.id === creatorId ||
      (!matches(r.denyUsers, r.denyRoles) && !group(r.denyGroups)),
  );
  check(
    "role",
    "Есть доступ по роли или ID",
    owner ||
      m.id === creatorId ||
      !(r.groups?.length || r.users?.length || r.roles?.length) ||
      matches(r.users, r.roles) ||
      !!group(r.groups),
  );
  const missing = (r.permissions ?? []).filter(
    (p) => !perms?.has(P[p as keyof typeof P]),
  );
  check(
    "permission",
    "Права участника " + missing.join(", "),
    owner || !missing.length,
  );
  check("permission", "Участник видит канал", !!perms?.has(P.ViewChannel));
  check("bot", "Бот видит канал", !!bot?.has(P.ViewChannel));
  if (id.startsWith("role ")) {
    check("permission", "Управление ролями", !!perms?.has(P.ManageRoles));
    if (action !== "list")
      check("bot", "Управление ролями", !!bot?.has(P.ManageRoles));
  }
  if (mod) {
    const required = actions[action as keyof typeof actions]?.[1];
    check(
      "role",
      "Роли модуля модерации",
      allowed(policy, rightFor(action), m),
    );
    check(
      "permission",
      "Обязательное право модератора · " +
        Object.keys(P).find((k) => P[k as keyof typeof P] === required),
      !!required && !!perms?.has(required),
    );
    const needed = required && botRight(action, required);
    if (!localRecords.has(action))
      check(
        "bot",
        "/mod " +
          action +
          " · В Discord проверьте права бота «" +
          permissionNames.get(needed) +
          "»" +
          (required === P.ManageMessages
            ? " и «Читать историю сообщений»"
            : ""),
        !!required &&
          !!bot?.has(
            needed === P.ManageMessages
              ? [required, P.ReadMessageHistory]
              : needed,
          ),
      );
  }
  if (/^(level|xp) /.test(id))
    check("permission", "Управление сервером", !!perms?.has(P.ManageGuild));
  if (r.level)
    check(
      "level",
      "Уровень от " + r.level,
      owner ||
        progress(s.scores.get(m.id)?.xp ?? 0, modules.ranking).level >= r.level,
    );
  if (r.joined)
    check(
      "age",
      "Дней на сервере от " + r.joined,
      owner ||
        (!!m.joinedTimestamp && now - m.joinedTimestamp >= 86400000 * r.joined),
    );
  if (r.age)
    check(
      "age",
      "Возраст аккаунта в днях от " + r.age,
      owner || now - m.user.createdTimestamp >= 86400000 * r.age,
    );
  const path = [ch.id, ch.parentId, ch.isThread() ? ch.parent?.parentId : null],
    voice = m.voice?.channelId ?? "";
  const inPath = (ids: string[] = []) => ids.some((x) => path.includes(x));
  check(
    "channel",
    "Канал, ветка и категория",
    owner ||
      (!inPath(r.blocked) && (!r.channels?.length || inPath(r.channels))),
  );
  check(
    "voice",
    "Разрешённый голосовой канал",
    owner ||
      (!r.noVoice?.includes(voice) &&
        (!r.voices?.length || r.voices.includes(voice))),
  );
  if (r.same)
    check(
      "voice",
      "В одном голосовом канале с ботом",
      owner || (!!voice && voice === g.members.me?.voice.channelId),
    );
  if (music) {
    check(
      "voice",
      "Голосовой канал проигрывателя",
      !!voice && (!music.channel || voice === music.channel),
    );
    const rules = music.rules;
    check(
      "channel",
      "Каналы музыкального модуля",
      (!rules?.voice.length || rules.voice.includes(voice)) &&
        (!rules?.text.length || rules.text.includes(ch.id)),
    );
    if (
      !["queue", "history", "library"].includes(action) &&
      !(action === "skip" && rules?.votes)
    )
      check(
        "role",
        "Права DJ",
        m.id === creatorId ||
          !music.dj ||
          has([music.dj]) ||
          m.permissions.has(P.ManageGuild),
      );
  }
  let wait = 0;
  if (mod) {
    const recent = s.usage.lastMod(m.id, now - 3000);
    if (recent) wait = Math.ceil((recent + 3000 - now) / 1000);
    check(
      "cooldown",
      wait
        ? "Модерация · подождите " + wait + " сек."
        : "Задержка модерации прошла",
      !wait,
    );
  }
  if (
    !owner &&
    !matches(r.freeUsers, r.freeRoles) &&
    (r.userDelay || r.channelDelay || r.serverDelay || r.burst || r.daily)
  ) {
    const history = s.usage.recent(
      now -
        Math.max(
          r.userDelay ?? 0,
          r.channelDelay ?? 0,
          r.serverDelay ?? 0,
          r.daily ? 86400 : 60,
        ) *
          1000,
      id,
    );
    const mine = history.filter((x) => x.user === m.id);
    function limit(at: number | undefined, seconds = 0) {
      if (at !== undefined && seconds)
        wait = Math.max(wait, Math.ceil((at + seconds * 1000 - now) / 1000));
    }
    limit(history[0]?.at, r.serverDelay);
    limit(history.find((x) => x.channel === ch.id)?.at, r.channelDelay);
    limit(mine[0]?.at, r.userDelay);
    if (r.burst) limit(mine[r.burst - 1]?.at, 60);
    if (r.daily) limit(mine[r.daily - 1]?.at, 86400);
    check(
      "cooldown",
      wait ? "Подождите " + wait + " сек." : "Лимиты не исчерпаны",
      wait === 0,
    );
  }
  return { checks, wait, failed: checks.find((x) => !x.ok) };
}
