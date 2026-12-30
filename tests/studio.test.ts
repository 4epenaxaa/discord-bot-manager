import { components, attachStudio } from "../desktop/studioControls";
import type { Client } from "discord.js";
import test from "node:test";
import assert from "node:assert/strict";
import { Store } from "../desktop/store";
import { type Guild, ChannelType } from "discord.js";
import { studioCommand } from "../desktop/studioCommand";
import { blank, card, button, type StudioTask } from "../shared/studio";
import { validateLetter } from "../shared/studioText";
import { custom } from "../desktop/studioModules";
function setup() {
  const db = new Store(":memory:");
  db.execute({ type: "create", name: "Test" });
  const h = db.credentials.history,
    s = h.scope(1, "bot", "g"),
    q = h.publications;
  const msg = {
    id: "42",
    author: { id: "bot" },
    channelId: "c",
    edit: async () => msg,
    delete: async () => {},
  };
  const dest = {
    id: "c",
    type: ChannelType.GuildText,
    name: "test",
    permissionsFor: () => ({ has: () => true }),
    messages: { fetch: async () => msg },
    send: async () => msg,
  };
  const g = {
    id: "g",
    name: "Server",
    memberCount: 10,
    client: { user: { id: "bot" } },
    members: { me: {} },
    emojis: { cache: { map: () => [] } },
    channels: { cache: new Map([["c", dest]]) },
    roles: { cache: new Map() },
  } as unknown as Guild;
  const run = (t: StudioTask) => studioCommand(g, s, t, q, 1);
  const base = {
    name: "Test",
    channel: "c",
    target: "post" as const,
    folder: "",
    doc: { ...blank(), content: "{server}" },
  };
  return { db, s, q, g, run, base, msg };
}
test("Studio limits", () => {
  assert.throws(() => validateLetter(blank()));
  assert.throws(() =>
    validateLetter({ ...blank(), content: "x".repeat(2001) }),
  );
  assert.throws(() =>
    validateLetter({
      ...blank(),
      cards: [1, 2].map(() => ({ ...card(), description: "a".repeat(3001) })),
    }),
  );
});
test("Studio isolation, module fallback and mentions", async () => {
  const { db, g, s, run, base } = setup();
  try {
    assert.equal(custom(g, s, "welcome", "c", "text"), undefined);
    await run({
      ...base,
      op: "bind",
      target: "welcome",
      doc: { ...blank(), content: "{content} · {server}" },
    });
    const body = custom(g, s, "welcome", "c", "@everyone");
    assert.equal(body?.content, "@everyone · Server");
    assert.deepEqual(body?.allowedMentions.parse, []);
    assert.equal(
      db.credentials.history.scope(1, "bot", "other").studio.list().length,
      0,
    );
    await assert.rejects(
      run({
        ...base,
        op: "bind",
        target: "roles",
        doc: { ...base.doc, controls: [button()] },
      }),
    );
  } finally {
    db.close();
  }
});
test("Studio edits and deletion require original author", async () => {
  const { db, s, run, base, msg } = setup();
  try {
    await run({ ...base, op: "test" });
    assert.equal(s.studio.list().length, 0);
    await run({ ...base, op: "send" });
    assert.equal(s.studio.get("sent", "42")?.doc.content, "Server");
    await run({ ...base, op: "edit", id: "42" });
    msg.author.id = "another";
    await assert.rejects(run({ ...base, op: "edit", id: "42" }));
    await assert.rejects(run({ op: "remove", kind: "sent", id: "42" }));
    msg.author.id = "bot";
    await run({ op: "remove", kind: "sent", id: "42" });
    assert.equal(s.studio.list().length, 0);
  } finally {
    db.close();
  }
});
test("Scheduled snapshot survives draft changes and expires on completion", async () => {
  const { db, s, q, run, base } = setup();
  try {
    const due = Date.now() + 60000;
    await run({
      ...base,
      op: "schedule",
      plan: { period: "once", zone: "UTC", due },
    });
    base.doc.content = "updated";
    const id = q.list(1, "bot", "g")[0].layout!.studioId!;
    assert.equal(s.studio.get("scheduled", id)?.doc.content, "{server}");
    await q.tick(
      1,
      "bot",
      () => async () => {},
      () => {},
      () => true,
      () => due + 1,
    );
    assert.equal(s.studio.get("scheduled", id), undefined);
  } finally {
    db.close();
  }
});

test("Interactive buttons enforce current gate, author and version", async () => {
  const { db, g, s, base } = setup();
  try {
    const b = {
      ...button(),
      kind: "private" as const,
      label: "Нажми",
      value: "Ответ",
      gate: "role",
    };
    assert.throws(() => components(g, [b], "v"));
    const roles = new Set<string>();
    const member = { user: { bot: false }, roles: { cache: roles } };
    Object.assign(g.members, { fetch: async () => member });
    let click!: (i: unknown) => Promise<void>;
    attachStudio(
      {
        on: (_: unknown, fn: typeof click) => {
          click = fn;
        },
      } as unknown as Client,
      db.credentials.history,
      1,
    );
    s.studio.put(
      "sent",
      "42",
      { ...base.doc, controls: [b] },
      "Test",
      "c",
      "v",
    );
    let reply: unknown;
    const event = {
      isButton: () => true,
      isStringSelectMenu: () => false,
      inCachedGuild: () => true,
      guild: g,
      guildId: g.id,
      user: { id: "u" },
      channelId: "c",
      message: { id: "42", author: { id: "bot" } },
      customId: "studio:v:0",
      deferReply: async () => {},
      editReply: async (v: unknown) => {
        reply = v;
      },
    };
    await click(event);
    assert.equal(typeof reply, "string");
    roles.add("role");
    await click(event);
    assert.deepEqual(reply, {
      content: "Ответ",
      allowedMentions: { parse: [] },
    });
    await click({ ...event, customId: "studio:old:0" });
    assert.equal(typeof reply, "string");
    event.message.author.id = "other";
    await click(event);
    assert.equal(typeof reply, "string");
  } finally {
    db.close();
  }
});
test("Invalid schedule leaves no queued task and cancellation removes data", async () => {
  const { db, s, q, run, base } = setup();
  try {
    const task = {
      ...base,
      op: "schedule" as const,
      plan: { period: "week" as const, zone: "UTC", due: 0 },
    };
    await assert.rejects(run(task));
    assert.equal(q.list(1, "bot", "g").length, 0);
    task.plan.due = Date.now() + 60000;
    await run(task);
    const job = q.list(1, "bot", "g")[0];
    q.change(1, "bot", "g", job.id, "remove");
    assert.equal(s.studio.get("scheduled", job.layout!.studioId!), undefined);
  } finally {
    db.close();
  }
});
