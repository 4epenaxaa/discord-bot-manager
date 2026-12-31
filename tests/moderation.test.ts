import { receivedOptions } from "./receivedOptions";
import { saveEntry, importAudit } from "../desktop/audit";
import { PermissionFlagsBits as P, PermissionsBitField } from "discord.js";
import test from "node:test";
import assert from "node:assert/strict";
import { Store } from "../desktop/store";
import {
  applyCommand,
  permissionError,
  localRecords,
  definition,
  syncCommand,
  expire,
  higherRole,
} from "../desktop/moderation";
import type { Guild, ChatInputCommandInteraction } from "discord.js";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("Права, подкоманды и иерархия", () => {
  const json = definition.toJSON();
  assert.equal(json.default_member_permissions, "0");
  assert.equal(json.options?.length, 19);
  assert.equal(higherRole(false, 0, false, false), false);
  assert.equal(higherRole(true, 1, true, false), false);
  assert.equal(higherRole(true, 1, false, true), false);
  assert.equal(higherRole(false, 1, false, false), true);
});
test("Только разрешённые предупреждения, изоляция серверов и порог", async () => {
  const db = new Store(":memory:");
  db.execute({ type: "create", name: "test" });
  const history = db.credentials.history;
  const scope = history.scope(1, "bot", "guild");
  let count = 0,
    allowed = false;
  const target = {
    id: "target",
    roles: { highest: {} },
    manageable: true,
    moderatable: true,
    isCommunicationDisabled: () => false,
    timeout: async () => count++,
  };
  const fake = {
    id: "0",
    commandName: "warn",
    user: { id: "actor" },
    options: {
      getString: () => null,
      getUser: () => target,
      getInteger: () => null,
    },
    guild: { members: { fetch: async () => target } },
    member: { roles: { highest: { comparePositionTo: () => 1 } } },
    memberPermissions: { has: () => allowed },
    appPermissions: { has: () => true },
  };
  const run = () =>
    applyCommand(
      fake as unknown as ChatInputCommandInteraction<"cached">,
      scope,
    );
  assert.match(await run(), /выключена/);
  scope.configure({ enabled: true, auto: true, days: 30 });
  assert.match(await run(), /недостаточно/);
  allowed = true;
  for (const id of ["1", "2", "3"]) {
    fake.id = id;
    await run();
  }
  assert.equal(count, 1);
  assert.equal(scope.warnings(target.id), 3);
  assert.equal(
    scope.recent().find((x) => x.action === "warn")?.reason,
    "Причина не указана",
  );
  assert.equal(history.scope(1, "bot", "other").recent().length, 0);
  assert.equal(scope.recent().length, 4);
  db.close();
});
test("Восстановление сроков и защита чужого бана", async () => {
  const dir = mkdtempSync(join(tmpdir(), "mod-"));
  const path = join(dir, "db");
  let db = new Store(path);
  try {
    db.execute({ type: "create", name: "test" });
    const scope = db.credentials.history.scope(1, "bot", "guild");
    for (const event of ["old", "new"])
      scope.record({
        action: "ban",
        event,
        reason: "test",
        actor: "a",
        target: event,
        created: 1,
        expires: 2,
      });
    assert.throws(() => db.execute({ type: "delete", id: 1 }), /банов/);
    db.close();
    db = new Store(path);
    const unbanned: string[] = [];
    const guild = {
      bans: {
        fetch: async ({ user }: { user: string }) => ({
          reason: user === "old" ? "DBM old · test" : "other",
        }),
      },
      members: { unban: async (id: string) => unbanned.push(id) },
    } as unknown as Guild;
    const restored = db.credentials.history.scope(1, "bot", "guild");
    await expire(guild, restored);
    await expire(guild, restored);
    assert.deepEqual(unbanned, ["old"]);
    assert.equal(db.credentials.history.pending(1), false);
    db.execute({ type: "delete", id: 1 });
    assert.equal(restored.recent().length, 0);
  } finally {
    db.close();
    rmSync(dir, { recursive: true });
  }
});

test("Предупреждения проверяют модератора, тайм-аут также проверяет бота", () => {
  const check = (action: string, member: bigint) =>
    permissionError(
      {
        memberPermissions: new PermissionsBitField(member),
        appPermissions: new PermissionsBitField(0n),
      },
      P.ModerateMembers,
      localRecords.has(action),
    );
  assert.equal(check("warn", P.ModerateMembers), "");
  assert.match(check("warn", 0n), /У вас/);
  assert.match(check("timeout", P.ModerateMembers), /У бота/);
});
test("clear различает недостающие права канала для бота и модератора", () => {
  const check = (member: bigint, bot: bigint) =>
    permissionError(
      {
        memberPermissions: new PermissionsBitField(member),
        appPermissions: new PermissionsBitField(bot),
      },
      P.ManageMessages,
    );
  const all = P.ManageMessages | P.ViewChannel | P.ReadMessageHistory;
  assert.equal(check(P.ManageMessages, all), "");
  assert.match(check(0n, all), /У вас недостаточно/);
  assert.match(
    check(P.ManageMessages, P.ViewChannel),
    /У бота недостаточно.*Управлять сообщениями.*Читать историю/,
  );
  assert.match(check(0n, 0n), /У вас.*\nУ бота/);
});

test("Обновление старой /mod и порядок обязательных аргументов", async () => {
  const options = definition.toJSON().options!;
  for (const sub of options) {
    if (!("options" in sub)) throw Error();
    const params = sub.options!;
    assert.equal(params.at(-1)?.name, "причина");
    assert.ok(!params.at(-1)?.required);
    assert.ok(
      params.every((p) =>
        [
          "причина",
          "минуты",
          "участник",
          "количество",
          "включить",
          "номер",
          "секунды",
          "id",
        ].includes(p.name),
      ),
    );
  }
  const created: string[] = [];
  let deletes = 0;
  const legacy = {
    type: 1,
    name: "mod",
    description: definition.description,
    delete: async () => {
      deletes++;
      assert.equal(created.length, 19);
    },
  };
  const items = [legacy];
  const guild = {
    commands: {
      fetch: async () => items,
      create: async (c: { name: string }) => created.push(c.name),
    },
  } as unknown as Guild;
  await syncCommand(guild, true);
  assert.deepEqual(created.sort(), options.map((o) => o.name).sort());
  assert.equal(deletes, 1);
  items.push({ ...legacy, name: "warn", description: "Другая команда" });
  await assert.rejects(syncCommand(guild, true), /занято/);
  assert.equal(deletes, 1);
});

test("Импорт аудита требует включения, не дублирует события и соблюдает срок хранения", async () => {
  const db = new Store(":memory:");
  db.execute({ type: "create", name: "Audit" });
  const scope = db.credentials.history.scope(1, "123", "guild");
  const entry = {
    id: "42",
    action: 10 as const,
    createdTimestamp: Date.now(),
    targetId: "123",
    executorId: "456",
    reason: null,
  };
  assert.equal(saveEntry(scope, "123", entry), false);
  scope.configure({ enabled: false, auto: false, audit: true, days: 7 });
  await assert.rejects(
    importAudit({ members: {} } as Guild, scope, "123"),
    /право/,
  );
  assert.ok(saveEntry(scope, "123", entry));
  const guild = {
    members: { me: { permissions: { has: () => true } } },
    fetchAuditLogs: async () => ({
      entries: [
        entry,
        { ...entry, id: "43" },
        { ...entry, id: "1", createdTimestamp: 1 },
      ],
    }),
  } as unknown as Guild;
  assert.equal(await importAudit(guild, scope, "123"), 1);
  assert.equal(await importAudit(guild, scope, "123"), 0);
  assert.equal(scope.recent().length, 2);
  assert.equal(scope.recent()[0].reason, "Создан канал");
  db.close();
});
test("Очистка без причины сохраняет русский текст", async () => {
  const db = new Store(":memory:");
  db.execute({ type: "create", name: "Clear" });
  const scope = db.credentials.history.scope(1, "123", "g");
  scope.configure({ enabled: true, auto: false, days: 7 });
  const permissions = { has: () => true };
  const input = {
    commandName: "clear",
    options: {
      getString: () => null,
      getInteger: (name: string) => (name === "количество" ? 2 : null),
    },
    id: "44",
    user: { id: "45" },
    channelId: "46",
    memberPermissions: permissions,
    appPermissions: permissions,
    channel: {
      messages: { fetch: async () => [{ pinned: true }, { pinned: false }] },
      bulkDelete: async (rows: unknown[]) => ({ size: rows.length }),
    },
  } as unknown as ChatInputCommandInteraction<"cached">;
  assert.match(await applyCommand(input, scope), /Удалено сообщений: 1/);
  assert.match(scope.recent()[0].reason, /Причина не указана/);
  db.close();
});

import { defaultRaid, validateOptions } from "../shared/moderation";
import { punish } from "../desktop/punishments";
import { JoinWindow, activate, raidGuard } from "../desktop/raid";
import {
  allowed,
  userCard,
  canView,
  infoCommand,
  rightFor,
} from "../desktop/memberInfo";
import { Detector, validateRules, suspicious } from "../desktop/automod";
import { defaults, type Filter, type Rules } from "../shared/modules";
import type { GuildMember } from "discord.js";

function fixture(t: import("node:test").TestContext) {
  const db = new Store(":memory:");
  t.after(() => db.close());
  db.execute({ type: "create", name: "test" });
  const scope = db.credentials.history.scope(1, "bot", "g");
  const policy = { enabled: true, auto: false, days: 30 };
  scope.configure(policy);
  return { scope, policy, db };
}
test("Пороги, снятие по номеру, истечение, изоляция и отсутствие дублей", async (t) => {
  const { scope, policy, db } = fixture(t);
  scope.configure({
    ...policy,
    ttl: 1,
    notify: true,
    steps: [{ count: 2, action: "timeout", minutes: 7 }],
  });
  const calls: number[] = [];
  const m = {
    id: "target",
    manageable: true,
    moderatable: true,
    timeout: async (n: number) => calls.push(n),
    isCommunicationDisabled: () => false,
    send: async () => {
      throw Error("DM disabled");
    },
  } as unknown as GuildMember;
  const warn = (event: string) =>
    punish(
      {} as Guild,
      scope,
      { action: "warn", reason: "test", user: "target" },
      "mod",
      event,
      m,
    );
  await warn("one");
  await warn("two");
  await warn("two");
  assert.deepEqual(calls, [420000]);
  assert.equal(scope.counts("target").mutes, 1);
  assert.equal(scope.revoke("other", "one"), 0);
  assert.equal(scope.revoke("target", "one"), 1);
  assert.equal(scope.revoke("target", "one"), 0);
  assert.equal(scope.warnings("target"), 1);
  assert.equal(
    db.credentials.history.scope(1, "other", "g").warnings("target"),
    0,
  );
  scope.record({
    event: "old",
    target: "target",
    reason: "test",
    actor: "mod",
    action: "warn",
    created: Date.now() - 86401000,
  });
  assert.equal(scope.warningsFor("target").length, 1);
  assert.equal(scope.revoke("target"), 1);
  assert.equal(scope.warnings("target"), 0);
  assert.equal(
    scope.cases("target").filter((x) => x.action === "revoked").length,
    2,
  );
});
test("Временный бан вручную отменяется вместе с таймером", async (t) => {
  const { scope, db } = fixture(t);
  let reason = "";
  const g = { members: { unban: async () => {} } } as unknown as Guild;
  const m = {
    id: "a",
    manageable: true,
    bannable: true,
    ban: async (data: { reason: string }) => {
      reason = data.reason;
    },
  } as unknown as GuildMember;
  await punish(
    g,
    scope,
    { user: "a", action: "ban", minutes: 10, reason: "test" },
    "mod",
    "123",
    m,
  );
  assert.match(reason, /^DBM 123 · /);
  assert.ok(db.credentials.history.pending(1));
  await punish(g, scope, { user: "a", action: "unban", reason: "" }, "mod");
  assert.ok(!db.credentials.history.pending(1));
  assert.equal(scope.counts("a").bans, 1);
});
test("Нельзя задать два действия на один порог, нулевой мут и чрезмерный срок", () => {
  const step = { count: 2, action: "timeout" as const, minutes: 1 };
  assert.throws(() => validateOptions({ steps: [step, step] }, 30));
  assert.throws(() => validateOptions({ ttl: 31 }, 30));
  assert.throws(() =>
    validateOptions({ steps: [{ ...step, minutes: 0 }] }, 30),
  );
  assert.throws(() =>
    validateOptions({ raid: { ...defaultRaid, minutes: 1441 } }, 30),
  );
});
test("Права и приватность карточки", (t) => {
  const { scope, policy } = fixture(t);
  assert.equal(infoCommand.toJSON().name, "userinfo");
  assert.equal(rightFor("unban"), "undo");
  const roles = new Map<string, boolean>();
  const m = {
    id: "a",
    displayName: "User",
    user: { createdTimestamp: 123456 },
    displayAvatarURL: () => "https://example.org/a.png",
    roles: { cache: roles },
    permissions: new PermissionsBitField(P.ModerateMembers),
  } as unknown as GuildMember;
  scope.configure({ ...policy, access: { history: ["123"] } });
  assert.ok(!canView(scope, m));
  assert.equal(userCard(scope, m, false).components.length, 0);
  assert.doesNotMatch(userCard(scope, m, false).embeds[0].description, /Банов/);
  roles.set("123", true);
  assert.ok(canView(scope, m));
  assert.equal(userCard(scope, m, true).components[0].components.length, 2);
  roles.clear();
  assert.ok(!allowed(scope.policy(), "history", m));
});
test("Антирейд разделяет серверы, повторы и границы интервала", () => {
  const window = new JoinWindow(),
    r = { ...defaultRaid, count: 2, seconds: 5 };
  assert.ok(!window.hit("a", "u", r, 0));
  assert.ok(!window.hit("a", "u", r, 1));
  assert.ok(!window.hit("b", "v", r, 1));
  assert.ok(!window.hit("a", "v", r, 5001));
  assert.ok(window.hit("a", "w", r, 5002));
});
test("Ручная защита сохраняет чужую приостановку приглашений", async (t) => {
  const { scope, policy } = fixture(t);
  scope.configure({
    ...policy,
    raid: { ...defaultRaid, enabled: true, pause: true },
  });
  let current = 0;
  const calls: number[] = [];
  const g = {
    id: "g",
    fetch: async () => ({
      incidentsData: { invitesDisabledUntil: new Date(current) },
    }),
    setIncidentActions: async (x: { invitesDisabledUntil: number }) => {
      current = x.invitesDisabledUntil ?? 0;
      calls.push(current);
      return { invitesDisabledUntil: new Date(current) };
    },
  } as unknown as Guild;
  await activate(g, scope, true, "test");
  assert.equal(calls.length, 1);
  assert.ok(current > Date.now());
  await activate(g, scope, false, "test");
  assert.equal(current, 0);
  current = Date.now() + 100000;
  await activate(g, scope, true, "test");
  await activate(g, scope, false, "test");
  assert.equal(calls.length, 2);
});
test("Молодой аккаунт попадает в журнал даже вне рейда", async (t) => {
  const { scope, policy } = fixture(t);
  scope.configure({
    ...policy,
    raid: { ...defaultRaid, enabled: true, age: 7 },
  });
  const guard = raidGuard(assert.fail);
  await guard(
    {
      id: "a",
      guild: { id: "g" },
      user: { bot: false, createdTimestamp: Date.now() },
    } as GuildMember,
    scope,
  );
  assert.equal(scope.cases("a")[0].action, "raid");
});
test("Пороги вложений, ловушка, исключения и доменные границы", () => {
  const r: Rules = {
    ...defaults,
    enabled: true,
    checks: ["trap", "links", "files", "invites"],
    options: {
      trap: { channel: "1", roles: ["2"] },
      links: { allow: ["example.org"] },
      files: { limit: 2, seconds: 2 },
    },
  };
  validateRules(r);
  const d = new Detector();
  assert.equal(d.detect("a", "", r, 1, false, { channel: "1" }), "trap");
  assert.equal(
    d.detect("a", "", r, 2, false, { channel: "1", roles: ["2"] }),
    undefined,
  );
  assert.equal(d.detect("a", "", r, 3, false, { files: 1 }), undefined);
  assert.equal(d.detect("a", "", r, 4, false, { files: 1 }), "files");
  assert.equal(d.detect("a", "", r, 2004, false, { files: 1 }), undefined);
  assert.equal(
    d.detect("a", "discord.gg/test", r, 3000, false, { allowedInvites: true }),
    undefined,
  );
  assert.equal(
    d.detect("a", "https://sub.example.org", r, 3001, false, {}),
    undefined,
  );
  assert.equal(
    d.detect("a", "https://notexample.org", r, 3002, false, {}),
    "links",
  );
  assert.ok(!suspicious("cdn.discord.com"));
  assert.ok(suspicious("discord.example.org"));
  assert.throws(() =>
    validateRules({ ...r, options: { files: { limit: -1 } } }),
  );
});
test("Блокировка восстанавливает прежнее разрешение, повторное открытие безопасно", async (t) => {
  const { scope } = fixture(t);

  let send: boolean | null = true;
  const i = {
    id: "l",
    user: { id: "mod" },
    guild: { id: "g" },
    memberPermissions: new PermissionsBitField(P.ManageRoles),
    appPermissions: new PermissionsBitField(P.ManageRoles),
    commandName: "lock",
    options: { getString: () => null },
    channel: {
      id: "c",
      setRateLimitPerUser: async () => {},
      permissionOverwrites: {
        cache: {
          get: () => ({
            allow: { has: () => send === true },
            deny: { has: () => send === false },
          }),
        },
        edit: async (_: string, next: { SendMessages: boolean | null }) => {
          send = next.SendMessages;
        },
      },
    },
  };
  const run = () =>
    applyCommand(i as unknown as ChatInputCommandInteraction<"cached">, scope);
  await run();
  assert.equal(send, false);
  i.commandName = "unlock";
  i.id = "u";
  await run();
  assert.equal(send, true);
  assert.match(await run(), /не закрывался/);
});

test("После спама файлами обычное сообщение не наказывается повторно", () => {
  const d = new Detector(),
    r: Rules = {
      ...defaults,
      checks: ["files"],
      options: { files: { limit: 1 } },
    };
  assert.equal(d.detect("a", "", r, 1, false, { files: 1 }), "files");
  assert.equal(d.detect("a", "Привет", r, 2, false, {}), undefined);
});
test("Разрешения фильтра и ручное снятие мута", async (t) => {
  const { scope } = fixture(t);
  const calls: unknown[] = [];
  const m = {
    id: "target",
    manageable: true,
    moderatable: true,
    timeout: async (n: unknown) => calls.push(n),
  } as unknown as GuildMember;
  await punish(
    {} as Guild,
    scope,
    { action: "unmute", reason: "", user: m.id },
    "mod",
    "remove",
    m,
  );
  assert.deepEqual(calls, [null]);
  assert.equal(scope.cases(m.id)[0].action, "unmute");
  const r: Rules = {
    ...defaults,
    checks: ["repeat"],
    options: { repeat: { users: ["1"], limit: 2 } },
  };
  const d = new Detector();
  for (let n = 0; n < 3; n++)
    assert.equal(
      d.detect("same", "hello", r, n, false, { user: "1" }),
      undefined,
    );
  assert.equal(
    d.detect("same", "hello", r, 4, false, { user: "1", roles: [] }),
    undefined,
  );
});
test("Антирейд выдаёт роль только после порога", async (t) => {
  const { scope, policy } = fixture(t);
  scope.configure({
    ...policy,
    raid: { ...defaultRaid, enabled: true, count: 2, role: "1" },
  });
  const calls: string[] = [];
  const guild = {
    id: "g",
    channels: { cache: { some: () => false } },
    roles: { cache: new Map<string, unknown>() },
  };
  guild.roles.cache.set("1", {
    id: "1",
    guild,
    permissions: new PermissionsBitField(),
    editable: true,
  });
  const guard = raidGuard(() => {});
  for (const id of ["a", "b", "c"]) {
    const member = {
      id,
      guild,
      manageable: true,
      user: { createdTimestamp: 1, bot: false },
      roles: { add: async () => calls.push(id) },
    } as unknown as GuildMember;
    await guard(member, scope);
  }
  assert.deepEqual(calls, ["b", "c"]);
  assert.ok(Number(scope.state("raid")) > Date.now());
});

import { historyText } from "../desktop/memberInfo";
test("История наказаний исключает XP, роли и прочий аудит до ограничения выдачи", (t) => {
  const { scope } = fixture(t);
  const add = (action: string, n: number) =>
    scope.record({
      action,
      event: "case" + n,
      actor: "mod",
      reason: "test",
      target: "u",
      created: Date.now() - 10000 + n,
    });
  add("warn", 1);
  add("unmute", 2);
  for (let n = 3; n < 120; n++)
    add(
      ["xp", "role", "discord", "filter", "raid", "failed", "pending"][n % 7],
      n,
    );
  assert.ok(scope.recent().some((x) => x.action === "xp"));
  const text = historyText(scope, "u", false);
  assert.match(text, /Предупреждение/);
  assert.match(text, /Тайм-аут снят/);
  assert.equal(text.split("\n").length, 2);
  assert.equal(historyText(scope, "other", false), "Наказаний нет.");
  assert.equal(historyText(scope, "u", true).split("\n").length, 1);
  for (let n = 120; n < 132; n++) add("kick", n);
  assert.equal(historyText(scope, "u", false).split("\n").length, 10);
});

for (const k of ["flood", "repeat", "stickers", "files"] as const) {
  test("Исключённые события не учитываются после снятия роли · " + k, () => {
    const d = new Detector();
    const r: Rules = {
      ...defaults,
      enabled: true,
      checks: [k],
      options: { [k]: { roles: ["7"], limit: 2 } },
    };
    validateRules(r);
    const ctx = { files: 1, stickers: 1 };
    assert.equal(
      d.detect("a", "тест", r, 1, false, { ...ctx, roles: ["7"] }),
      undefined,
    );
    assert.equal(d.detect("a", "тест", r, 2, false, ctx), undefined);
    assert.equal(d.detect("a", "тест", r, 3, false, ctx), k);
  });
}
test("Исключение из повтора не отменяет независимый подсчёт флуда", () => {
  const d = new Detector();
  const r: Rules = {
    ...defaults,
    enabled: true,
    checks: ["repeat", "flood"],
    options: { repeat: { roles: ["7"], limit: 2 }, flood: { limit: 3 } },
  };
  assert.equal(d.detect("a", "тест", r, 1, false, { roles: ["7"] }), undefined);
  assert.equal(d.detect("a", "тест", r, 2, false, {}), undefined);
  assert.equal(d.detect("a", "ещё", r, 3, false, {}), "flood");
});

const filterSamples: Record<
  Filter,
  [string, number, { files?: number; stickers?: number; channel?: string }?]
> = {
  flood: ["пример", 6],
  repeat: ["повтор", 3],
  links: ["https://example.org/", 1],
  invites: ["discord.gg/example", 1],
  mentions: ["<@123>".repeat(5), 1],
  caps: ["ЗАГЛАВНЫЕ БУКВЫ", 1],
  emoji: ["😀".repeat(10), 1],
  zalgo: ["A" + "\u0301".repeat(6), 1],
  stickers: ["", 4, { stickers: 1 }],
  files: ["", 5, { files: 1 }],
  phishing: ["https://d1sc0rd.example.org/", 1],
  trap: ["привет", 1, { channel: "1" }],
  words: ["ТеСт", 1],
};
for (const k of Object.keys(filterSamples) as Filter[]) {
  test("Фильтр и исключение участника · " + k, () => {
    const [text, n, ctx] = filterSamples[k];
    const r: Rules = {
      ...defaults,
      enabled: true,
      checks: [k],
      words: k === "words" ? "тест" : "",
      options: {
        [k]: { users: ["2"], ...(k === "trap" ? { channel: "1" } : {}) },
      },
    };
    validateRules(r);
    const d = new Detector();
    assert.equal(
      d.detect("normal", "привет", r, 1, false, { channel: "9", user: "1" }),
      undefined,
    );
    for (let i = 1; i <= n; i++) {
      assert.equal(
        d.detect("exempt", text, r, i, false, { ...ctx, user: "2" }),
        undefined,
      );
      assert.equal(
        d.detect("member", text, r, i, false, { ...ctx, user: "1" }),
        i === n ? k : undefined,
      );
    }
  });
}

import { commandId } from "../desktop/gate";
import { creatorId } from "../desktop/creator";
import { shortcuts } from "../desktop/shortcuts";
import { syncMusic } from "../desktop/music";
import {
  textMute,
  voiceMute,
  expireTextMutes,
  setupMuteChannel,
} from "../desktop/mutes";

test("Короткие команды наследуют идентификаторы правил и параметры", async () => {
  for (const [group, names] of Object.entries(shortcuts)) {
    for (const name of names) {
      assert.equal(
        commandId({
          isChatInputCommand: () => true,
          commandName: name,
        } as unknown as ChatInputCommandInteraction),
        group + " " + name,
      );
    }
  }
  const created = new Map<string, any>();
  const manager = {
    fetch: async () => [],
    create: async (c: any) => created.set(c.name, c),
  };
  await syncMusic(manager as unknown as Parameters<typeof syncMusic>[0]);
  await syncCommand({ commands: manager } as unknown as Guild, true);
  assert.deepEqual(
    [...created.keys()].sort(),
    ["music", ...shortcuts.mod, ...shortcuts.music].sort(),
  );
  assert.equal(created.get("play").options[0].name, "query");
  assert.equal(created.get("ban").defaultMemberPermissions, P.BanMembers);
  assert.equal(
    created.get("voicemute").defaultMemberPermissions,
    P.MuteMembers,
  );
  assert.equal(created.get("mute").options[1].required, false);
  assert.equal(created.get("timeout").options[1].required, true);
});

test("Текстовая роль, голос и тайм-аут независимы, временная роль снимается по сроку", async (t) => {
  const db = new Store(":memory:");
  t.after(() => db.close());
  db.execute({ type: "create", name: "Test" });
  const s = db.credentials.history.scope(1, "bot", "g");
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const permissions = new PermissionsBitField([P.MuteMembers, P.ViewChannel]);
  const role = {
    id: "r",
    editable: true,
    permissions: new PermissionsBitField(),
  };
  let writes = 0;
  const channel = {
    name: "chat",
    isThread: () => false,
    isTextBased: () => true,
    permissionsFor: () => permissions,
    permissionOverwrites: {
      cache: new Map(),
      edit: async (_: unknown, block: Record<string, boolean>) => {
        assert.equal(block.SendMessages, false);
        assert.equal(block.SendMessagesInThreads, false);
        assert.equal(block.Speak, undefined);
        writes++;
      },
    },
  };
  const held = new Set<string>();
  const voice = {
    channel,
    serverMute: false,
    setMute: async (on: boolean) => {
      voice.serverMute = on;
    },
  };
  const guild = {
    available: true,
    roles: { cache: new Map([["r", role]]), create: async () => role },
    channels: { cache: new Map([["c", channel]]) },
    members: {
      me: { permissionsIn: () => permissions },
      fetch: async (): Promise<unknown> => member,
    },
  };
  const member = {
    id: "u",
    guild,
    permissions,
    voice,
    roles: {
      cache: held,
      add: async () => held.add("r"),
      remove: async () => held.delete("r"),
    },
  } as unknown as import("discord.js").GuildMember;
  const creator = { ...member, id: creatorId } as GuildMember;
  assert.equal((await textMute(creator, s, true, 1, "test")).ok, false);
  assert.equal((await voiceMute(creator, member, true, "test")).ok, false);
  assert.equal(writes, 0);
  assert.equal(held.size, 0);
  assert.equal(voice.serverMute, false);
  assert.ok((await textMute(member, s, true, 1, "test")).ok);
  assert.ok(held.has("r"));
  await setupMuteChannel(
    { ...channel, guild } as unknown as import("discord.js").GuildChannel,
    s,
  );
  assert.equal(writes, 2);
  assert.ok((await voiceMute(member, member, true, "test")).ok);
  await expireTextMutes(guild as unknown as Guild, s);
  assert.ok(held.has("r"));
  now += 61000;
  await expireTextMutes(guild as unknown as Guild, s);
  assert.ok(!held.has("r"));
  assert.ok(voice.serverMute);
  assert.ok((await textMute(member, s, true, 0, "test")).ok);
  assert.ok((await voiceMute(member, member, false, "test")).ok);
  assert.ok(held.has("r"));
  assert.ok((await textMute(member, s, false, 0, "test")).ok);
  assert.equal(held.size, 0);
  held.add("r");
  voice.serverMute = true;
  assert.ok((await textMute(creator, s, false, 0, "test")).ok);
  assert.ok((await voiceMute(creator, member, false, "test")).ok);
  assert.equal(held.size, 0);
  assert.equal(voice.serverMute, false);
  permissions.remove(P.MuteMembers);
  assert.equal((await voiceMute(member, member, true, "test")).ok, false);
  assert.equal(voice.serverMute, false);
});

test("Обновление коротких команд сохраняет ID и не дублирует их при перезапуске", async () => {
  const rows = new Map<string, any>();
  let edits = 0;
  const manager = {
    fetch: async () => [...rows.values()],
    create: async (c: any) => {
      assert.ok(!rows.has(c.name));
      rows.set(c.name, {
        ...c,
        type: 1,
        options: receivedOptions(c.options),
        delete: async () => rows.delete(c.name),
        edit: async (p: object) => {
          edits++;
          Object.assign(rows.get(c.name), p);
        },
      });
    },
  };
  const g = { commands: manager } as unknown as Guild;
  await syncCommand(g, true);
  const ban = rows.get("ban");
  ban.description = "Заблокировать участника · DBM /mod";
  await syncCommand(g, true);
  await syncCommand(g, true);
  assert.equal(rows.size, 19);
  assert.equal(rows.get("ban"), ban);
  assert.equal(edits, 1);
  assert.ok(!ban.description.includes("/mod"));
  await syncCommand(g, false);
  assert.equal(rows.size, 0);
});
