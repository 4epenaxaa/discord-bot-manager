import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { EventEmitter, once } from "node:events";
import { Events, type Guild, type Client } from "discord.js";
import type { VoiceConnection } from "@discordjs/voice";
import { Room, MusicStore, musicCommand } from "../desktop/music";
import { MusicUI, playerView, libraryView } from "../desktop/musicUI";
import { AudioBuffer } from "../desktop/audioBuffer";
import { chime, decode } from "../desktop/audio";
import { parseCatalog, playlistTarget } from "../desktop/youtubeAudio";
import {
  defaultMusic,
  allowedMusic,
  checkMusicRules,
  queueTime,
} from "../shared/music";
const channel = "100",
  owner = { id: "1", name: "Listener" };
function fixture(t: TestContext) {
  const db = new DatabaseSync(":memory:");
  db.exec(
    "CREATE TABLE projects(id INTEGER PRIMARY KEY);INSERT INTO projects VALUES(1)",
  );
  const store = new MusicStore(db),
    settings = store.settings(1, "bot", "g");
  const guild = {
    id: "g",
    members: { me: {} },
    client: { user: { id: "bot" } },
    channels: {
      cache: new Map([
        [
          channel,
          {
            type: 2,
            permissionsFor: () => ({ has: () => true }),
            isVoiceBased: () => true,
            members: { some: () => true },
          },
        ],
      ]),
    },
  } as unknown as Guild;
  let retries = 0;
  const voice = Object.assign(new EventEmitter(), {
    joinConfig: { channelId: channel },
    state: { status: "ready" },
    subscribe() {},
    destroy() {},
    rejoin() {
      retries++;
      return true;
    },
  });
  const room = new Room(
    guild,
    settings,
    async (_t, signal) =>
      new Promise<Buffer>((_, reject) =>
        signal.addEventListener("abort", () => reject(Error("abort"))),
      ),
    () => voice as unknown as VoiceConnection,
  );
  const play = (name: string, next = false) =>
    room.act(
      {
        action: "play",
        url: "https://example.org/" + name + ".wav",
        channel,
        next,
      },
      owner,
    );
  t.after(() => {
    room.close();
    db.close();
  });
  return { settings, store, room, play, guild, voice, retries: () => retries };
}
test("music panel renders ten controls, metadata and valid subcommands", (t) => {
  const { room, play } = fixture(t);
  play("hello");
  const view = playerView({
    ...room.status(),
    song: { title: "hello", id: "abcdefghijk", by: "Alice", duration: 100 },
    seconds: 20,
  });
  assert.match(view.embeds[0].toJSON().description!, /Alice/);
  assert.equal(
    view.components.flatMap((r) => r.toJSON().components).length,
    10,
  );
  assert.match(view.embeds[0].toJSON().image!.url, /abcdefghijk/);
  assert.equal(
    new Set(musicCommand.toJSON().options?.map((x) => x.name)).size,
    20,
  );
});
test("library: private and shared selectors, no empty menus", () => {
  assert.equal(libraryView({ personal: [], shared: [] }).components.length, 1);
  const rows = libraryView({ personal: ["Mine"], shared: ["All"] }).components;
  assert.equal(rows.length, 3);
  assert.match(JSON.stringify(rows[0].toJSON()), /dbmusic:library:personal/);
  assert.match(JSON.stringify(rows[1].toJSON()), /dbmusic:library:shared/);
});
test("music playlist parsing rejects other hosts, live and private tracks", () => {
  const items = parseCatalog(
    [
      { id: "abcdefghijk", title: "A", duration: 123, channel: "Artist" },
      { id: "abcdefghijk", title: "B", is_live: true },
      { id: "abcdefghijk", title: "C", availability: "private" },
    ]
      .map((x) => JSON.stringify(x))
      .join("\n"),
  );
  assert.equal(items.length, 1);
  assert.equal(items[0].author, "Artist");
  assert.equal(queueTime(items), "2:03");
  assert.throws(() =>
    playlistTarget("https://example.org/playlist?list=PLabcdefgh"),
  );
  assert.equal(
    playlistTarget("https://youtu.be/abcdefghijk?list=PLabcdefgh&si=test"),
    "https://www.youtube.com/playlist?list=PLabcdefgh",
  );
});
test("music queue ordering, stale operations, previous and manual recovery", (t) => {
  const { room, play, settings } = fixture(t);
  play("a");
  play("b");
  play("c", true);
  const revision = room.status().revision;
  assert.deepEqual(room.status().queue, ["c.wav", "b.wav"]);
  room.act({ action: "edit", op: "move", index: 1, to: 0, revision });
  assert.throws(() => room.act({ action: "edit", op: "clear", revision }));
  room.act({ action: "skip" });
  assert.equal(room.status().current, "b.wav");
  room.act({ action: "previous" });
  assert.equal(room.status().current, "a.wav");
  room.act({ action: "edit", op: "delete", index: 1 });
  room.close();
  assert.equal(settings.data.saved?.length, 2);
  room.act({ action: "restore", channel });
  assert.deepEqual(room.status().queue, ["b.wav"]);
  room.act({ action: "edit", op: "clear" });
  assert.equal(room.status().queue.length, 0);
  room.act({ action: "stop" });
  assert.throws(() => room.act({ action: "restore", channel }));
});
test("previous in queue loop does not duplicate items", (t) => {
  const { room, play } = fixture(t);
  play("one");
  play("two");
  room.act({ action: "loop" });
  room.act({ action: "skip" });
  room.act({ action: "previous" });
  assert.equal(room.status().current, "one.wav");
  assert.deepEqual(room.status().queue, ["two.wav"]);
});
test("music personal lists and signed links stay isolated", (t) => {
  const { room, play, settings, store } = fixture(t);
  play("a");
  room.personal("1", "favorite", "");
  room.personal("1", "save", "Mine");
  assert.equal(settings.library.get("1", "Mine").length, 1);
  assert.equal(settings.library.names("2").length, 0);
  assert.equal(store.settings(1, "bot", "other").library.names("1").length, 0);
  room.personal("1", "favorite", "");
  assert.equal(settings.library.get("1", "Избранное").length, 0);
  room.act({
    action: "play",
    url: "https://example.org/a.wav?signature=secret",
    channel,
  });
  room.act({ action: "file", path: "private.wav", channel });
  assert.doesNotMatch(JSON.stringify(settings.data), /secret|private/);
  assert.throws(() => room.personal("1", "save", "bad"));
});
test("music history, totals, top and replay use scoped event ids", (t) => {
  const { settings, store } = fixture(t);
  const h = settings.plays;
  h.add({ title: "Song" }, 2000, "https://example.org/song.wav");
  h.add({ title: "Song" }, 3000, "https://example.org/song.wav");
  h.add({ title: "Local" }, 1500);
  const d = h.summary();
  assert.equal(d.total, 6500);
  assert.equal(d.best[0].count, 2);
  assert.equal(h.source(d.best[0].event), "https://example.org/song.wav");
  assert.throws(() =>
    store.settings(1, "bot", "other").plays.source(d.best[0].event),
  );
  assert.throws(() =>
    h.source(d.recent.find((r) => r.title === "Local")!.event),
  );
});
test("music rules, majority, deduplication and recovery on temporary disconnect", (t) => {
  const { play, room, voice, retries } = fixture(t);
  assert.throws(() =>
    allowedMusic({ ...defaultMusic, text: ["2"] }, channel, "3"),
  );
  assert.throws(() => checkMusicRules({ ...defaultMusic, idle: 0 }));
  room.act({
    action: "rules",
    rules: { ...defaultMusic, limit: 2, votes: true },
  });
  play("one");
  play("two");
  assert.throws(() => play("three"));
  voice.emit("disconnected", {}, { reason: 0, closeCode: 1006 });
  assert.equal(retries(), 1);
  for (let i = 0; i < 2; i++)
    assert.match(room.vote("1", ["1", "2", "3"]), /1\/2/);
  room.vote("2", ["1", "2", "3"]);
  assert.equal(room.status().current, "two.wav");
});
test("music prefetch consumes once and cancels discarded requests", async () => {
  let loads = 0,
    aborted = false;
  const b = new AudioBuffer(async (t, s) => {
    loads++;
    s.addEventListener("abort", () => (aborted = true));
    return Buffer.from(t.title);
  });
  const track = { title: "test", url: "test" };
  b.prepare(track);
  b.prepare(track);
  assert.equal(
    (await b.take(track, new AbortController().signal)).toString(),
    "test",
  );
  assert.equal(loads, 1);
  b.prepare(track);
  b.prepare();
  assert.ok(aborted);
});
test("normalized FFmpeg output is stereo PCM and respects a one-second limit", async () => {
  const p = decode(chime(), 0, true, 1),
    closed = once(p, "close");
  let bytes = 0;
  for await (const b of p.stdout) bytes += b.length;
  assert.equal((await closed)[0], 0);
  assert.equal(bytes, 192000);
});
test("Discord panel edits one message and denies other voice channels", async (t) => {
  const { guild, room, play } = fixture(t);
  play("song");
  const client = new EventEmitter(),
    ui = new MusicUI(client as unknown as Client, () => room, assert.fail);
  t.after(() => ui.close());
  let sends = 0,
    edits = 0,
    reply = "";
  const message = {
    id: "panel",
    channelId: "chat",
    url: "test-panel",
    edit: async () => edits++,
  };
  const e = {
    guild,
    guildId: "g",
    commandName: "music",
    channelId: "chat",
    channel: {
      send: async () => {
        sends++;
        return message;
      },
    },
    member: {
      displayName: "User",
      voice: { channelId: channel },
      roles: { cache: new Map() },
      permissions: { has: () => false },
    },
    user: { id: "1" },
    options: { getSubcommand: () => "panel", getString: () => null },
    deferReply: async () => {},
    inCachedGuild: () => true,
    isChatInputCommand: () => true,
    isButton: () => false,
    reply: async (body: { content: string }) => (reply = body.content),
  };
  const handle = client.listeners(Events.InteractionCreate)[0];
  await handle(e);
  await handle({
    ...e,
    options: { ...e.options, getSubcommand: () => "library" },
    isStringSelectMenu: () => false,
  });
  assert.match(reply, /Музыкальная библиотека/);
  await handle({
    ...e,
    id: "123",
    isChatInputCommand: () => false,
    isButton: () => true,
    isStringSelectMenu: () => false,
    customId: "dbmusic:library:save",
    update: async () => {},
  });
  assert.ok(room.lists("1").personal.includes("Очередь 123"));
  assert.deepEqual(room.lists("2").personal, []);
  const button = {
    ...e,
    message,
    isChatInputCommand: () => false,
    isButton: () => true,
    customId: "dbmusic:up",
    deferUpdate: async () => {},
  };
  await handle(button);
  assert.equal(sends, 1);
  assert.equal(edits, 1);
  assert.equal(room.status().volume, 70);
  await handle(e);
  assert.equal(sends, 2);
  assert.match(reply, /test-panel/);
  e.member.voice.channelId = "elsewhere";
  await handle(button);
  assert.equal(room.status().volume, 70);
  assert.match(reply, /Войдите/);
});
