import { creatorId } from "../desktop/creator";
import { punish } from "../desktop/punishments";
import test from "node:test";
import { directoryFor } from "../desktop/directory";
test("Справочник различает тёзок и типы каналов и восстанавливает сохранённые имена", async () => {
  const users = ["alex", "alexander"].map((username, i) => ({
    id: String(i + 1),
    displayName: "Саша",
    user: { username },
    displayAvatarURL: () => "avatar",
  }));
  const channels = [
    { id: "4", name: "чат", isVoiceBased: () => false },
    { id: "5", name: "зал", isVoiceBased: () => true },
  ];
  const guild = {
    client: { guilds: { cache: new Map() } },
    members: {
      cache: new Map(users.map((x) => [x.id, x])),
      search: async () => new Map(),
    },
    channels: { cache: new Map(channels.map((x) => [x.id, x])) },
    roles: { cache: new Map([["6", { id: "6", name: "Гости" }]]) },
  } as unknown as import("discord.js").Guild;
  assert.deepEqual(
    (await directoryFor(guild, "Участники", "САША")).map((x) => x.hint),
    ["@alex", "@alexander"],
  );
  assert.deepEqual(
    (await directoryFor(guild, "Голосовые", "")).map((x) => x.id),
    ["5"],
  );
  assert.deepEqual(
    (await directoryFor(guild, "Имена", "1,4,6,9")).map((x) => x.name),
    ["Саша", "#чат", "Гости"],
  );
  assert.deepEqual(
    (await directoryFor(guild, "Роли", "гос")).map((x) => x.id),
    ["6"],
  );
});
import assert from "node:assert/strict";
import { Store } from "../desktop/store";
import {
  type GuildMember,
  type GuildBasedChannel,
  type Client,
  type Interaction,
  PermissionsBitField,
} from "discord.js";
import { registry } from "../desktop/commandRegistry";
import { evaluate } from "../desktop/evaluate";
import { validate, type Config, type Rule, effective } from "../shared/access";
import { installGate } from "../desktop/gate";
import { gates } from "../desktop/interaction";
const role = "123456789012345678",
  user = "223456789012345678",
  chan = "323456789012345678";
function setup() {
  const db = new Store(":memory:");
  db.execute({ type: "create", name: "Test" });
  const h = db.credentials.history,
    s = h.scope(1, "bot", "g");
  const perms = new PermissionsBitField([
    "ViewChannel",
    "ManageMessages",
    "ReadMessageHistory",
  ]);
  const g = {
    id: "g",
    ownerId: "owner",
    members: { me: { voice: { channelId: "v" } } },
    name: "Guild",
    roles: { cache: new Map() },
  };
  const member = {
    guild: g,
    id: user,
    user: { id: user, createdTimestamp: 0 },
    joinedTimestamp: 1,
    roles: { cache: new Map([[role, {}]]) },
    permissions: perms,
    voice: { channelId: "v" },
  } as unknown as GuildMember;
  const channel = {
    id: chan,
    parentId: "parent",
    parent: { parentId: "category" },
    isThread: () => true,
    isDMBased: () => false,
    permissionsFor: () => perms,
  } as unknown as GuildBasedChannel;
  const check = (r: Rule, now = Date.now()) =>
    evaluate(s, { rules: { ping: r } }, "ping", member, channel, now);
  return { db, s, h, check, member, channel, perms, g };
}
test("Личная сборка защищает только создателя и сохраняет проверки прав", async () => {
  const { db, s, check, member } = setup();
  try {
    const rule = { roles: ["999999999999999999"] };
    assert.equal(check(rule).failed?.code, "role");
    Object.assign(member, { id: creatorId });
    assert.ok(!check(rule).failed);
    assert.equal(
      check({ permissions: ["BanMembers"] }).failed?.code,
      "permission",
    );
    for (const action of ["warn", "timeout", "kick", "ban"] as const)
      await assert.rejects(
        punish(
          member.guild,
          s,
          { action, user: creatorId, reason: "test" },
          user,
        ),
        /Создатель DBM/,
      );
  } finally {
    db.close();
  }
});
test("Модерация проверяет права бота отдельно для каждой операции", () => {
  const { s, db, member, channel, perms } = setup();
  try {
    perms.add("Administrator");
    const bot = new PermissionsBitField(["ViewChannel", "ManageChannels"]);
    Object.assign(channel, {
      permissionsFor: (m: unknown) => (m === member ? perms : bot),
    });
    const denied = (action: string) =>
      evaluate(
        s,
        { rules: {} },
        "mod " + action,
        member,
        channel,
        Date.now(),
      ).checks.some((x) => x.code === "bot" && !x.ok);
    assert.equal(denied("timeout"), true);
    assert.equal(denied("warn"), false);
    assert.equal(denied("slowmode"), false);
    assert.equal(denied("lock"), true);
    bot.add("ManageRoles", "ModerateMembers");
    assert.equal(denied("timeout"), false);
    assert.equal(denied("lock"), false);
  } finally {
    db.close();
  }
});
test("Command registry includes all families and rejects bad imports", () => {
  const ids = registry.map((x) => x.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ["music next", "stats voice", "stats me"])
    assert.ok(!ids.includes(id));
  for (const id of [
    "mod clear",
    "music play",
    "stats user",
    "userinfo",
    "ping",
    "xp give",
    "level set",
    "top",
    "banner set",
  ])
    assert.ok(ids.includes(id));
  assert.throws(() => validate({ rules: { ping: { burst: -1 } } }, registry));
  assert.throws(() =>
    validate(
      { rules: { "*": { roles: [role] }, ping: { denyRoles: [role] } } },
      registry,
    ),
  );
  assert.throws(() =>
    validate({ rules: { ping: { groups: ["missing"] } } }, registry),
  );
});
test("Inheritance, groups, account age, level and threads", () => {
  const { db, s, check, member, channel } = setup();
  try {
    const c: Config = {
      groups: [{ name: "DJ", users: [], roles: [role] }],
      rules: {
        "*": { enabled: false },
        "@Общие": { groups: ["DJ"] },
        ping: { enabled: true },
      },
    };
    validate(c, registry);
    assert.equal(effective(c, "ping").enabled, true);
    assert.ok(!evaluate(s, c, "ping", member, channel).failed);
    assert.equal(check({ denyRoles: [role] }).failed?.code, "role");
    assert.equal(check({ age: 1 }, 2).failed?.code, "age");
    assert.equal(check({ level: 20 }).failed?.code, "level");
    assert.ok(!check({ channels: ["category"], same: true }).failed);
    assert.equal(check({ blocked: ["parent"] }).failed?.code, "channel");
    assert.equal(check({ voices: ["other"] }).failed?.code, "voice");
    assert.equal(
      check({ permissions: ["BanMembers"] }).failed?.code,
      "permission",
    );
  } finally {
    db.close();
  }
});
test("Rolling limits isolate users, channels, bots, exempt roles and denied calls", () => {
  const { db, s, h, check } = setup();
  try {
    const t = Date.now();
    assert.ok(s.usage.start("1", "ping", user, chan, t));
    assert.ok(!s.usage.start("1", "ping", user, chan, t));
    s.usage.finish("1", "ok", "", t + 3);
    assert.equal(check({ userDelay: 10 }, t + 1000).wait, 9);
    assert.equal(check({ burst: 1 }, t).wait, 60);
    assert.equal(check({ daily: 1 }, t).wait, 86400);
    assert.equal(check({ channelDelay: 2 }, t).wait, 2);
    assert.equal(check({ serverDelay: 10, freeRoles: [role] }, t).wait, 0);
    assert.equal(check({ daily: 1 }, t + 86400000).wait, 0);
    assert.equal(h.scope(1, "other", "g").usage.recent(0, "ping").length, 0);
    s.usage.start("2", "ping", user, chan, t);
    s.usage.finish("2", "denied", "", t);
    assert.equal(check({ burst: 2 }, t).wait, 0);
  } finally {
    db.close();
  }
});
test("Disabled command returns private studio response, with independent usage per server", async () => {
  const { db, h, s, member, channel, g } = setup();
  try {
    const client = {} as Client;
    installGate(client, h, 1, () => {});
    s.state(
      "commands16",
      JSON.stringify({ rules: { ping: { enabled: false } } }),
    );
    s.studio.put("binding", "denyDisabled", {
      content: "{command} · {content}",
      attachments: [],
      cards: [],
      controls: [],
    });
    let response: { content: string; flags: number } | undefined;
    let executed = false;
    const i = {
      id: "deny",
      user: member.user,
      member,
      guild: g,
      guildId: "g",
      applicationId: "bot",
      inCachedGuild: () => true,
      isRepliable: () => true,
      isChatInputCommand: () => true,
      channel,
      channelId: chan,
      commandName: "ping",
      options: { getSubcommand: () => null },
      reply: async (body: { content: string; flags: number }) => {
        response = body;
      },
    } as unknown as Interaction;
    await gates.get(client)!(i, async () => {
      executed = true;
    });
    assert.equal(executed, false);
    assert.equal(response?.content, "/ping · Команда отключена.");
    assert.equal(response?.flags, 64);
    assert.equal(s.usage.report(0).rows[0].result, "denied");
    assert.equal(h.scope(1, "bot", "other").usage.report(0).rows.length, 0);
  } finally {
    db.close();
  }
});
test("Owner bypass cannot grant Discord powers", () => {
  const { db, s, member, channel, g } = setup();
  try {
    g.ownerId = user;
    s.configure({ enabled: true, days: 30, auto: false });
    assert.equal(
      evaluate(
        s,
        { rules: { "*": { enabled: false } } },
        "mod ban",
        member,
        channel,
      ).failed?.code,
      "permission",
    );
  } finally {
    db.close();
  }
});
test("Gate blocks duplicate delivery, enforces confirmation and never logs options", async () => {
  const { db, h, s, member, channel, g } = setup();
  try {
    const client = {} as Client;
    installGate(client, h, 1, () => {});
    s.configure({ enabled: true, days: 30, auto: false });
    s.state(
      "commands16",
      JSON.stringify({ rules: { "mod clear": { confirm: true } } }),
    );
    let n = 0;
    const exec = async (id: string, value: string) =>
      gates.get(client)!(
        {
          id,
          user: member.user,
          member,
          guild: g,
          guildId: "g",
          applicationId: "bot",
          inCachedGuild: () => true,
          isRepliable: () => true,
          isChatInputCommand: () => true,
          channel,
          channelId: chan,
          commandName: "mod",
          options: {
            getSubcommand: () => "clear",
            data: [{ name: "reason", value }],
          },
          reply: async () => {},
        } as unknown as Interaction,
        async () => {
          n++;
        },
      );
    await exec("1", "secret");
    await exec("2", "secret2");
    assert.equal(n, 0);
    await exec("3", "secret2");
    await exec("3", "secret2");
    assert.equal(n, 1);
    assert.ok(!JSON.stringify(s.usage.report(0)).includes("secret"));
  } finally {
    db.close();
  }
});

import { syncMusic, musicCommand as musicSchema } from "../desktop/music";
import { syncStats, command as statsSchema } from "../desktop/statsCommands";
import type { ApplicationCommandManager } from "discord.js";

for (const schema of [musicSchema, statsSchema]) {
  test(
    "Обновление устаревших параметров без перезаписи /" + schema.name,
    async () => {
      const latest = schema.toJSON().options!;
      let edits = 0;
      const item = {
        type: 1,
        name: schema.name,
        description: schema.description,
        options: [
          ...latest,
          { type: 1, name: schema.name === "music" ? "next" : "me" },
        ] as unknown[],
        async edit(patch: { options: unknown[] }) {
          assert.deepEqual(Object.keys(patch), ["options"]);
          // discord.js converts REST numeric constraints to camelCase on read.
          this.options = JSON.parse(
            JSON.stringify(patch.options)
              .replaceAll('"min_value":', '"minValue":')
              .replaceAll('"max_value":', '"maxValue":'),
          );
          edits++;
        },
      };
      const commands = { fetch: async () => [item], create: async () => {} };
      const run = () =>
        schema.name === "music"
          ? syncMusic(commands as unknown as ApplicationCommandManager)
          : syncStats(
              { commands } as unknown as import("discord.js").Guild,
              true,
            );
      await run();
      assert.equal(edits, 1);
      assert.equal(item.options.length, latest.length);
      // Simulate Discord dropping empty option arrays.
      for (const o of item.options as { options?: unknown[] }[])
        if (o.options?.length === 0) delete o.options;
      await run();
      assert.equal(edits, 1);
      item.description = "Другой обработчик";
      await assert.rejects(run());
      assert.equal(edits, 1);
    },
  );
}
