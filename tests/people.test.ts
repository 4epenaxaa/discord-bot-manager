import { receivedOptions } from "./receivedOptions";
import { EventEmitter } from "node:events";
import { setImmediate as pause } from "node:timers/promises";
import { type Client, Events, ChannelType } from "discord.js";
import { attachPeople } from "../desktop/peopleService";
import test from "node:test";
import assert from "node:assert/strict";
import { Store } from "../desktop/store";
import {
  Collection,
  type Guild,
  type GuildMember,
  PermissionsBitField,
} from "discord.js";
import {
  initial,
  type Panel,
  type Notice,
  type Auto,
  type Pending,
} from "../shared/people";
import { renderBanner } from "../desktop/welcomeBanner";
import { design, checkDesign } from "../shared/banner";
import { identify, referral, left } from "../desktop/invites";
import { lease, expire } from "../desktop/leases";
import { selection } from "../desktop/rolePanels";
import { activeInvites, automate } from "../desktop/autoRoles";
import {
  beginCheck,
  approve,
  eligibleCheck,
  expireChecks,
} from "../desktop/verification";
import { remember, resume } from "../desktop/returning";
import { selectNotices, extras } from "../desktop/notices";
import { registry } from "../desktop/commandRegistry";
function setup() {
  const db = new Store(":memory:");
  db.execute({ type: "create", name: "Test" });
  const h = db.credentials.history,
    s = h.scope(1, "bot", "g");
  const cache = new Collection<string, any>(),
    roles = new Collection<string, any>();
  const g = {
    id: "g",
    name: "Test",
    roles: { cache: roles },
    channels: { cache: new Collection() },
    members: { fetch: async () => m },
  } as unknown as Guild;
  for (const id of ["r", "temp", "admin"])
    roles.set(id, {
      guild: g,
      id,
      name: id,
      editable: true,
      permissions: new PermissionsBitField(
        id === "admin" ? ["Administrator"] : [],
      ),
    });
  const m = {
    guild: g,
    id: "u",
    user: { id: "u", bot: false, createdTimestamp: 1 },
    joinedTimestamp: Date.now() - 100000,
    manageable: true,
    roles: {
      cache,
      add: async (r: { id: string }) => cache.set(r.id, r),
      remove: async (r: { id: string }) => cache.delete(r.id),
    },
  } as unknown as GuildMember;
  return { db, h, s, g, m, cache, roles };
}
test("Notice variants, return fallback and exclusions", () => {
  const n = {
    event: "join",
    random: false,
    exclude: [],
    channel: "c",
    text: "Привет",
    template: "",
    banner: "",
    delay: 0,
    remove: 0,
  } satisfies Notice;
  assert.equal(
    selectNotices(
      [n, { ...n, random: true }, { ...n, random: true }],
      "return",
      [],
    ).length,
    2,
  );
  assert.equal(
    selectNotices([{ ...n, exclude: ["skip"] }], "join", ["skip"]).length,
    0,
  );
  assert.equal(selectNotices([{ ...n, event: "leave" }], "ban", []).length, 1);
});
test("Render preset with substituted text, stroke, gradients and no network", async () => {
  const d = design();
  d.layers[1].stroke = 2;
  const b = await renderBanner(d, { nickname: "Test" }, "");
  assert.equal(b.readUInt32BE(16), 960);
  assert.equal(b.readUInt32BE(20), 360);
  assert.throws(() => checkDesign({ ...d, width: 99999 }));
  assert.throws(() => checkDesign({ ...d, background: "file:///invalid" }));
});
test("Temporary grants cannot replace permanent roles and overdue leases expire", async () => {
  const { db, g, s, cache, roles } = setup();
  try {
    cache.set("r", roles.get("r"));
    await assert.rejects(lease(g, s, "temp", "u", "r", 1));
    await assert.rejects(lease(g, s, "temp", "u", "admin", 1));
    await lease(g, s, "temp", "u", "temp", 5);
    const first = s.people.get("lease", "u:temp")!;
    await lease(g, s, "extend", "u", "temp", 5);
    assert.equal(s.people.get("lease", "u:temp")!.due, first.due + 300000);
    s.people.put("lease", "u:temp", first.value, 1);
    await expire(g, s);
    assert.equal(cache.has("temp"), false);
    assert.equal(s.people.get("lease", "u:temp"), undefined);
  } finally {
    db.close();
  }
});
test("Panel enforces mutual exclusion, minimum, maximum and membership", () => {
  const p = {
    mode: "buttons",
    items: [{ role: "a" }, { role: "b" }],
    min: 1,
    max: 1,
  } as Panel;
  assert.deepEqual([...selection(p, ["a"], ["b"])], ["b"]);
  assert.throws(() => selection(p, ["a"], ["a"]));
  assert.throws(() => selection({ ...p, mode: "menu" }, [], ["a", "b"]));
  assert.throws(() => selection(p, [], ["c"]));
});
test("Automatic rules wait and reverse only managed grants", async () => {
  const { db, s, m, cache, roles } = setup();
  try {
    const r: Auto = {
      id: "1",
      role: "r",
      remove: false,
      reverse: true,
      when: [
        { kind: "role", value: "temp" },
        { kind: "join", value: "" },
      ],
      any: false,
      delay: 1,
      exclude: [],
    };
    cache.set("temp", roles.get("temp"));
    await automate(s, m, 0, [r]);
    assert.ok(!cache.has("r"));
    await automate(s, m, 1100, [r]);
    assert.ok(cache.has("r"));
    cache.delete("temp");
    await automate(s, m, 2000, [r]);
    await automate(s, m, 3100, [r]);
    assert.ok(!cache.has("r"));
    cache.set("r", roles.get("r"));
    await automate(s, m, 5000, [r]);
    await automate(s, m, 6500, [r]);
    assert.ok(cache.has("r"));
    assert.equal(extras(s, m).messages, "0");
  } finally {
    db.close();
  }
});
test("Screening checks join identity, attempt limit, approval and pending role", async () => {
  const { db, s, m, g, cache } = setup();
  try {
    const c = initial(),
      v = c.verify;
    v.mode = "manual";
    v.roles = ["r"];
    v.pending = "temp";
    s.state("people17", JSON.stringify(c));
    await beginCheck(m, s, v);
    assert.ok(cache.has("temp"));
    const p = s.people.get<Pending>("pending", "u")!.value;
    assert.ok(!eligibleCheck(v, { ...p, joined: 1 }, m));
    assert.ok(!eligibleCheck(v, { ...p, tries: v.attempts }, m));
    await expireChecks(g, s, v);
    await assert.rejects(approve(m, s, resume));
    await approve(m, s, resume, true);
    assert.ok(cache.has("r"));
    assert.ok(!cache.has("temp"));
    assert.ok(s.people.get("verified", "u"));
    await assert.rejects(approve(m, s, resume, true));
  } finally {
    db.close();
  }
});
test("Restore excludes privileged roles, isolates guilds, preserves scores", async () => {
  const { db, s, h, m, cache, roles } = setup();
  try {
    const c = initial();
    c.restore.roles = true;
    s.state("people17", JSON.stringify(c));
    cache.set("r", roles.get("r"));
    cache.set("admin", roles.get("admin"));
    s.scores.change("u", "User", 777, "set", 1, 0);
    remember(m, s);
    cache.clear();
    assert.equal(h.scope(1, "bot", "other").people.list("memory").length, 0);
    await resume(m, s);
    assert.ok(cache.has("r"));
    assert.ok(!cache.has("admin"));
    assert.equal(s.scores.get("u")?.xp, 777);
  } finally {
    db.close();
  }
});
test("Ambiguous invite changes stay unknown and returning members count once", async () => {
  const a = { code: "a", uses: 1, by: "b" };
  assert.equal(identify([], [a])?.by, "b");
  assert.equal(identify([], [a, { ...a, code: "z" }]), undefined);
  assert.equal(identify([], [{ ...a, uses: 2 }]), undefined);
  const { db, s, m, g } = setup();
  try {
    const c = initial();
    c.track = true;
    s.state("people17", JSON.stringify(c));
    Object.assign(g, {
      invites: { fetch: async () => [{ ...a, inviterId: "b" }] },
    });
    s.people.put("ref", "u", { user: "u", ...a, active: true, counted: true });
    left(s, "u");
    assert.equal(activeInvites(s, "b"), 0);
    await referral(m, s);
    assert.equal(activeInvites(s, "b"), 1);
    assert.equal(s.people.list("ref").length, 1);
  } finally {
    db.close();
  }
});
test("Members service registers commands, sends a welcome, screens and restores a returning user", async () => {
  const { db, h, s, g, m, cache } = setup();
  const messages: string[] = [],
    commands: string[] = [],
    errors: string[] = [];
  const client = Object.assign(new EventEmitter(), {
    user: { id: "bot" },
    isReady: () => false,
    options: { intents: { has: () => true } },
  });
  Object.assign(g, {
    client,
    commands: {
      fetch: async () => [],
      create: async (b: { name: string }) => commands.push(b.name),
    },
  });
  Object.assign(g.members, { cache: new Collection([["u", m]]), me: {} });
  Object.assign(m, { displayName: "Alice", displayAvatarURL: () => "" });
  Object.assign(g.channels, {
    cache: new Collection([
      [
        "channel",
        {
          id: "channel",
          type: ChannelType.GuildText,
          permissionsFor: () => new PermissionsBitField("Administrator"),
          send: async (data: { content: string }) => {
            messages.push(data.content);
            return { id: String(messages.length) };
          },
        },
      ],
    ]),
  });
  const service = attachPeople(client as unknown as Client, h, 1, (msg) =>
    errors.push(msg),
  );
  try {
    const cfg = initial();
    cfg.restore.roles = true;
    cfg.designs = [design()];
    cfg.verify = {
      ...cfg.verify,
      mode: "manual",
      channel: "channel",
      pending: "temp",
      roles: ["r"],
    };
    cfg.notices = (["join", "return", "leave"] as const).map((event) => ({
      event,
      text: event + " {nickname} {member_number}",
      channel: "channel",
      delay: 0,
      remove: 0,
      random: false,
      exclude: [],
      template: "",
      banner: "",
    }));
    await service.execute(g, { op: "save", config: cfg });
    assert.deepEqual(commands, ["role"]);
    assert.equal(
      (await service.execute(g, { op: "list" })).config.designs[0].name,
      design().name,
    );
    assert.ok(s.modules().peopleEnabled);
    client.emit(Events.GuildMemberAdd, m);
    await pause();
    assert.deepEqual(messages, ["join Alice 1"]);
    assert.ok(cache.has("temp"));
    await service.execute(g, { op: "approve", user: "u" });
    assert.ok(cache.has("r"));
    client.emit(Events.GuildMemberRemove, m);
    await pause();
    assert.equal(messages[1], "leave Alice 1");
    cache.clear();
    client.emit(Events.GuildMemberAdd, m);
    await pause();
    assert.equal(messages[2], "return Alice 2");
    assert.ok(!cache.has("r"));
    assert.deepEqual(errors, []);
  } finally {
    service.stop();
    db.close();
  }
});
test("Missing verification panel and pending manual review never kick users", async () => {
  const { db, g, s, m } = setup();
  try {
    const c = initial();
    c.verify = { ...c.verify, mode: "manual", kick: 1, channel: "ch" };
    s.state("people17", JSON.stringify(c));
    const p = {
      user: m.id,
      joined: m.joinedTimestamp,
      tries: 0,
      requested: false,
    };
    let kicked = 0;
    Object.assign(m, { kickable: true, kick: async () => kicked++ });
    s.people.put("pending", m.id, p, 1);
    await expireChecks(g, s, c.verify);
    c.verify.message = "msg";
    s.state("people17", JSON.stringify(c));
    s.people.put("pending", m.id, { ...p, requested: true }, 1);
    await expireChecks(g, s, c.verify);
    assert.equal(kicked, 0);
  } finally {
    db.close();
  }
});
test("New commands registered in access control", () => {
  for (const id of [
    "role give",
    "role remove",
    "role temp",
    "role extend",
    "role list",
    "invites me",
    "invites user",
    "invites top",
  ])
    assert.ok(registry.some((x) => x.id === id));
});

test("/role регистрируется без сохранения участников при запуске и добавлении бота", async () => {
  const { db, h, g } = setup();
  const created: string[] = [];
  const client = Object.assign(new EventEmitter(), {
    user: { id: "bot" },
    isReady: () => true,
    guilds: { cache: new Map([[g.id, g]]) },
  });
  const guild = (id: string) => {
    const commands: { name: string; type: number; description: string }[] = [];
    return {
      id,
      client,
      available: true,
      commands: {
        fetch: async () => commands,
        create: async (b: {
          toJSON(): {
            name: string;
            description: string;
            options?: import("discord.js").APIApplicationCommandOption[];
          };
          name: string;
        }) => {
          const data = b.toJSON();
          const stored = {
            ...data,
            type: 1,
            options: receivedOptions(data.options),
          };
          commands.push(stored);
          created.push(id + ":" + b.name);
        },
      },
    };
  };
  Object.assign(g, guild(g.id));
  const service = attachPeople(client as unknown as Client, h, 1, assert.fail);
  try {
    client.emit(Events.ClientReady);
    await pause();
    const added = guild("second");
    client.emit(Events.GuildCreate, added);
    await pause();
    client.emit(Events.GuildAvailable, added);
    await pause();
    assert.deepEqual(created, ["g:role", "second:role"]);
  } finally {
    service.stop();
    db.close();
  }
});

import { attachModeration } from "../desktop/moderation";
import { attachRanking } from "../desktop/ranking";
import { attachStatsCommands } from "../desktop/statsCommands";

test("Регистрация команд модулей при запуске, входе на сервер и восстановлении связи", async () => {
  const { db, h, g } = setup();
  const client = Object.assign(new EventEmitter(), {
    user: { id: "bot" },
    isReady: () => false,
    guilds: { cache: new Map([[g.id, g]]) },
  }) as unknown as Client;
  const logs: string[] = [];
  const log = (msg: string) => logs.push(msg);
  const names = [
    "ban",
    "kick",
    "warn",
    "clear",
    "timeout",
    "untimeout",
    "mute",
    "unmute",
    "voicemute",
    "voiceunmute",
    "unwarn",
    "clearwarns",
    "warnings",
    "history",
    "unban",
    "slowmode",
    "lock",
    "unlock",
    "raid",
    "userinfo",
    "rank",
    "top",
    "banner",
    "level",
    "xp",
    "stats",
  ].sort();
  const created: string[] = [];
  let enabled = true;
  const history = {
    scope: () => ({
      policy: () => ({ enabled }),
      modules: () => ({ ranking: { enabled }, stats: { enabled } }),
    }),
  } as unknown as typeof h;
  Object.assign(g, {
    client,
    available: true,
    commands: {
      fetch: async () => [],
      create: async (b: { name: string }) => created.push(b.name),
    },
  });
  const stopMod = attachModeration(client, history, 1, log);
  const stopRank = attachRanking(client, history, 1, log);
  attachStatsCommands(client, history, 1, log);
  try {
    for (const event of [
      Events.ClientReady,
      Events.GuildCreate,
      Events.GuildAvailable,
    ]) {
      (client as unknown as EventEmitter).emit(event, g);
      await pause();
      assert.deepEqual(created.splice(0).sort(), names, logs.join(", "));
    }
    enabled = false;
    client.emit(Events.GuildAvailable, g);
    await pause();
    assert.deepEqual(created, []);
  } finally {
    stopMod();
    stopRank();
    db.close();
  }
});
