import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { MusicStore, Room, musicCommand, shuffle } from "../desktop/music";
import { decode, track, publicIP } from "../desktop/audio";
import { createAudioResource, StreamType } from "@discordjs/voice";
import type { Guild } from "discord.js";
import { once } from "node:events";

test("Музыка принимает прямые HTTPS-ссылки и блокирует локальные сети", () => {
  for (const bad of [
    "file:///tmp/song.mp3",
    "http://example.org/a.wav",
    "https://user:pass@example.org/a.mp3",
    "https://example.org:8080/a.mp3",
    "https://youtube.com/watch?v=abc",
    "https://example.com/a.m3u8",
  ])
    assert.throws(() => track(bad));
  for (const addr of [
    "127.0.0.1",
    "0.0.0.0",
    "10.0.0.1",
    "192.168.1.1",
    "172.16.0.1",
    "169.254.169.254",
    "100.64.1.1",
    "168.63.129.16",
    "::1",
  ])
    assert.equal(publicIP(addr), false);
  assert.equal(publicIP("1.1.1.1"), true);
  assert.equal(
    track("https://example.com/test.mp3?private=1").title,
    "test.mp3",
  );
  const items = ["one", "two", "three"].map((x) =>
    track("https://example.com/" + x + ".ogg"),
  );
  shuffle(items);
  assert.deepEqual(items.map((i) => i.title).sort(), [
    "one.ogg",
    "three.ogg",
    "two.ogg",
  ]);
});
test("Громкость, DJ, очередь и плейлисты изолированы по серверам", () => {
  const db = new DatabaseSync(":memory:");
  db.exec(
    "CREATE TABLE projects(id INTEGER PRIMARY KEY);INSERT INTO projects VALUES(1)",
  );
  const store = new MusicStore(db);
  const get = () => store.settings(1, "bot", "g");
  const room = new Room(
    { roles: { cache: new Map([["dj", true]]) } } as unknown as Guild,
    get(),
  );
  room.act({ action: "volume", value: 35 });
  room.act({ action: "dj", role: "dj" });
  assert.equal(get().data.volume, 35);
  assert.equal(get().data.dj, "dj");
  assert.equal(store.settings(1, "bot", "other").data.volume, 60);
  assert.throws(() => room.act({ action: "volume", value: 101 }));
  assert.throws(() => room.act({ action: "save", name: "list", channel: "c" }));
  assert.throws(() => room.act({ action: "skip" }));
  assert.equal(musicCommand.toJSON().options?.length, 20);
  room.close();
  db.close();
});
test(
  "После перемотки двухсекундного WAV остаётся секунда Opus",
  { timeout: 10000 },
  async () => {
    const child = decode(chime(), 1);
    const done = once(child, "close");
    const resource = createAudioResource(child.stdout, {
      inputType: StreamType.Raw,
      inlineVolume: true,
    });
    resource.volume!.setVolume(0.5);
    let frames = 0;
    for await (const packet of resource.playStream) {
      assert.ok(packet.length > 0);
      frames++;
    }
    assert.equal((await done)[0], 0);
    assert.equal(frames, 50);
  },
);
test("Ошибка пропускает трек, пропуск отменяет повтор, выход освобождает подключение", async () => {
  const db = new DatabaseSync(":memory:");
  db.exec(
    "CREATE TABLE projects(id INTEGER PRIMARY KEY);INSERT INTO projects VALUES(1)",
  );
  const store = new MusicStore(db);
  let destroyed = false;
  const guild = {
    id: "guild",
    client: { user: { id: "bot" } },
    members: { me: {} },
    voiceAdapterCreator: () => ({
      sendPayload: () => true,
      destroy: () => {
        destroyed = true;
      },
    }),
    channels: {
      cache: new Map([
        [
          "voice",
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
  const settings = store.settings(1, "bot", "guild");
  const room = new Room(guild, settings, async (t) => {
    if (t.title === "bad.mp3") throw Error();
    return Buffer.alloc(0);
  });
  const add = (name: string) =>
    room.act({
      action: "play",
      url: "https://example.org/" + name + ".mp3",
      channel: "voice",
    });
  try {
    add("bad");
    const start = room.watchStart();
    add("one");
    add("two");
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(room.status().current, "one.mp3");
    assert.match(await start(), /bad.mp3/);
    assert.match(room.status().note, /bad.mp3/);
    room.act({ action: "save", channel: "voice", name: "list" });
    assert.equal(store.settings(1, "bot", "guild").data.lists.list.length, 2);
    room.act({ action: "repeat" });
    room.act({ action: "skip" });
    assert.equal(room.status().current, "two.mp3");
    settings.data.lists.list.splice(1, 0, "https://music.yandex.ru/track/1");
    room.act({ action: "playlist", name: "list", channel: "voice" });
    assert.deepEqual(room.status().queue, ["one.mp3", "two.mp3"]);
    room.close();
    const rebooted = new Room(
      guild,
      store.settings(1, "bot", "guild"),
      async () => Buffer.alloc(0),
    );
    try {
      assert.equal(rebooted.status().restorable, 3);
      assert.equal(rebooted.status().savedChannel, "voice");
      assert.equal(rebooted.status().channel, "");
      rebooted.act({ action: "restore", channel: "voice" });
      assert.equal(rebooted.status().current, "two.mp3");
      assert.deepEqual(rebooted.status().queue, ["one.mp3", "two.mp3"]);
      rebooted.act({ action: "stop" });
      assert.equal(store.settings(1, "bot", "guild").data.saved?.length, 0);
    } finally {
      rebooted.close();
    }
    room.act({ action: "stop" });
    assert.ok(destroyed);
    assert.equal(room.status().current, "");
  } finally {
    room.close();
    db.close();
  }
});

import { EventEmitter } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import type { VoiceConnection } from "@discordjs/voice";
import { chime } from "../desktop/audio";

test(
  "Голосовой тракт от WAV до отправки пакетов, пауза, перемотка и повторное подключение",
  { timeout: 16000 },
  async () => {
    const db = new DatabaseSync(":memory:");
    db.exec(
      "CREATE TABLE projects(id INTEGER PRIMARY KEY);INSERT INTO projects VALUES(1)",
    );
    const settings = new MusicStore(db).settings(1, "bot", "g");
    const guild = {
      id: "g",
      client: { user: { id: "bot" } },
      members: { me: {} },
      channels: {
        cache: new Map([
          [
            "voice",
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
    let packets = 0,
      connections = 0,
      closed = 0;
    function connect() {
      connections++;
      const voice = Object.assign(new EventEmitter(), {
        state: { status: "ready" },
        joinConfig: { channelId: "voice" },
        subscribe(player: { subscribe: (v: unknown) => unknown }) {
          return player.subscribe(voice);
        },
        setSpeaking() {},
        prepareAudioPacket(p: Buffer) {
          if (p.length > 3) packets++;
        },
        dispatchAudio() {},
        destroy() {
          closed++;
          voice.emit("destroyed");
        },
      });
      return voice as unknown as VoiceConnection;
    }
    async function wait(condition: () => boolean) {
      for (let i = 0; i < 200; i++) {
        if (condition()) return;
        await delay(25);
      }
      assert.fail("Голосовой плеер не сменил состояние вовремя");
    }
    const room = new Room(guild, settings, undefined, connect);
    try {
      room.act({ action: "test", channel: "voice" });
      await wait(() => closed === 1);
      assert.match(room.status().note, /Сигнал отправлен/);
      assert.ok(packets >= 95);
      room.close();
      const playback = new Room(guild, settings, async () => chime(), connect);
      try {
        packets = 0;
        playback.act({
          action: "play",
          url: "https://example.org/song.wav",
          channel: "voice",
        });
        await wait(() => packets >= 4);
        playback.act({ action: "pause" });
        assert.ok(playback.status().paused);
        await delay(150);
        const count = packets;
        await delay(100);
        assert.equal(packets, count);
        playback.act({ action: "resume" });
        await wait(() => packets > count);
        playback.act({ action: "seek", value: 1 });
        await wait(() => !playback.status().loading);
        assert.ok(playback.status().seconds >= 1);
        playback.act({ action: "stop" });
        assert.equal(playback.status().history?.recent.length, 1);
        assert.ok(playback.status().history!.total > 0);
        assert.equal(connections, 2);
        assert.equal(closed, 2);
      } finally {
        playback.close();
      }
    } finally {
      room.close();
      db.close();
    }
  },
);

test("Ссылки на сервисы нормализуются без параметров отслеживания и плейлистов", () => {
  const id = "YE7VzlLtp-4";
  for (const link of [
    "youtu.be/" + id + "?t=25",
    "music.youtube.com/watch?v=" + id + "&list=abc",
    "www.youtube.com/shorts/" + id,
    "m.youtube.com/watch?v=" + id,
  ]) {
    const t = track("https://" + link);
    assert.equal(t.source, "youtube");
    assert.equal(t.url, "https://www.youtube.com/watch?v=" + id);
  }
  for (const link of [
    "https://youtube.com.evil.test/watch?v=" + id,
    "https://youtu.be/--exec",
    "https://www.youtube.com/playlist?list=a",
    "https://music.yandex.ru/album/5",
    "https://music.yandex.ru/track/abcd",
  ])
    assert.throws(() => track(link));
});

import { createSocket } from "node:dgram";
import {
  VoiceUDPSocket,
  NetworkingStatusCode,
  VoiceConnectionStatus,
  type DiscordGatewayAdapterLibraryMethods,
} from "@discordjs/voice";
import {
  monitorVoice,
  orderedAdapter,
  voiceStage,
} from "../desktop/voiceConnection";

test("Оба порядка голосовых событий запускают подключение с правильной сессией", () => {
  for (const first of [true, false]) {
    const calls: string[] = [];
    let gateway!: DiscordGatewayAdapterLibraryMethods;
    orderedAdapter((methods) => {
      gateway = methods;
      return { destroy() {}, sendPayload: () => true };
    }, "room")({
      onVoiceStateUpdate: () => calls.push("state"),
      onVoiceServerUpdate: () => calls.push("server"),
      destroy() {},
    });
    const server = () =>
      gateway.onVoiceServerUpdate({
        token: "test",
        guild_id: "g",
        endpoint: "local",
      });
    if (first) server();
    gateway.onVoiceStateUpdate({ channel_id: "room" } as Parameters<
      typeof gateway.onVoiceStateUpdate
    >[0]);
    if (!first) server();
    assert.deepEqual(calls, ["state", "server"]);
  }
});

test(
  "Локальный UDP пропускает первый запрос, библиотека получает ответ на повторный",
  { timeout: 3500 },
  async () => {
    const server = createSocket("udp4");
    server.bind(0, "127.0.0.1");
    await once(server, "listening");
    const udp = new VoiceUDPSocket({
      ip: "127.0.0.1",
      port: server.address().port,
    });
    let requests = 0;
    server.on("message", (p, r) => {
      if (p.length !== 74 || ++requests === 1) return;
      assert.equal(p.readUInt32BE(4), 123);
      const answer = Buffer.alloc(74);
      answer.writeUInt16BE(2, 0);
      answer.writeUInt16BE(70, 2);
      answer.writeUInt32BE(123, 4);
      answer.write("127.0.0.1", 8);
      answer.writeUInt16BE(r.port, 72);
      server.send(answer, r.port, r.address);
    });
    const voice = Object.assign(new EventEmitter(), {
      state: {
        status: VoiceConnectionStatus.Connecting,
        networking: {
          state: {
            code: NetworkingStatusCode.UdpHandshaking,
            udp,
            connectionData: { ssrc: 123 },
          },
        },
      },
    }) as unknown as VoiceConnection;
    assert.match(voiceStage(voice), /UDP/);
    const stop = monitorVoice(voice, assert.fail, () => {}, 80);
    try {
      const result = await udp.performIPDiscovery(123);
      voice.emit(VoiceConnectionStatus.Ready);
      assert.equal(result.ip, "127.0.0.1");
      await delay(120);
      assert.equal(requests, 2);
    } finally {
      stop();
      udp.destroy();
      server.close();
    }
  },
);
test("При таймауте соединение пересоздаётся один раз, ошибка указывает этап", async () => {
  let retries = 0,
    reason = "";
  const voice = Object.assign(new EventEmitter(), {
    state: {
      status: VoiceConnectionStatus.Connecting,
      networking: { state: { code: NetworkingStatusCode.OpeningWs } },
    },
    configureNetworking: () => retries++,
  }) as unknown as VoiceConnection;
  const stop = monitorVoice(
    voice,
    (s) => (reason = s),
    () => {},
    5,
  );
  try {
    for (let i = 0; i < 80 && !reason; i++) await delay(10);
    assert.equal(retries, 1);
    assert.match(reason, /WebSocket/);
  } finally {
    stop();
  }
});

import { bindVoiceSocket } from "../desktop/voiceRoute";

test(
  "Выбор сети привязывает только UDP-сокет текущего голосового подключения",
  { timeout: 3000 },
  async () => {
    const ws = new EventEmitter();
    const server = createSocket("udp4");
    server.bind(0, "127.0.0.1");
    await once(server, "listening");
    let udp: VoiceUDPSocket | undefined;
    const bindings: boolean[] = [];
    ws.on("packet", ({ op }) => {
      if (op === 2) {
        udp = new VoiceUDPSocket({
          ip: "127.0.0.1",
          port: server.address().port,
        });
        udp.send(Buffer.alloc(74));
      }
    });
    const detach = bindVoiceSocket(ws, "127.0.0.1", (ok) => bindings.push(ok));
    const other = createSocket("udp4");
    try {
      ws.emit("packet", { op: 8 });
      const packet = once(server, "message");
      ws.emit("packet", { op: 2 });
      other.bind(0, "127.0.0.1");
      const [, from] = await packet;
      assert.equal(from.address, "127.0.0.1");
      await new Promise((resolve) => setImmediate(resolve));
      assert.deepEqual(bindings, [true]);
    } finally {
      detach();
      udp?.destroy();
      server.close();
      other.close();
    }
  },
);
test("Выбор сети хранится отдельно от экспортируемых настроек музыки", () => {
  const db = new DatabaseSync(":memory:");
  db.exec(
    "CREATE TABLE projects(id INTEGER PRIMARY KEY);INSERT INTO projects VALUES(1)",
  );
  const store = new MusicStore(db);
  const get = () => store.settings(1, "a", "guild");
  get().select("example");
  assert.equal(get().route(), "example");
  assert.equal(store.settings(1, "a", "other").route(), "");
  assert.doesNotMatch(JSON.stringify(get().data), /example/);
  get().select("");
  assert.equal(get().doh(), false);
  assert.equal(get().route(), "");
  db.close();
});

import { youtubeError } from "../desktop/youtubeAudio";
test("YouTube различает сетевые сбои, ограничения и размер, не раскрывая URL", () => {
  for (const [reason, expected] of [
    ["getaddrinfo failed", "DNS"],
    ["[download] Destination: - Connection reset", "аудиосервером"],
    ["HTTP Error 403", "403"],
    ["HTTP Error 429", "частоту"],
    ["Sign in to confirm", "входа"],
    ["File is larger than max-filesize", "32 МБ"],
  ]) {
    const result = youtubeError(reason + " https://example.com/?secret=hidden");
    assert.ok(result.includes(expected));
    assert.doesNotMatch(result, /hidden|secret|example/);
  }
});
test("Обновление 0.10.3 сохраняет голосовой адаптер и отдельно запоминает сеть YouTube", () => {
  const db = new DatabaseSync(":memory:");
  db.exec(
    "CREATE TABLE projects(id INTEGER PRIMARY KEY);INSERT INTO projects VALUES(1);CREATE TABLE music_route(project INTEGER,bot TEXT,guild TEXT,name TEXT,PRIMARY KEY(project,bot,guild));INSERT INTO music_route VALUES(1,'b','g','Ethernet')",
  );
  const store = new MusicStore(db);
  const get = () => store.settings(1, "b", "g");
  assert.equal(get().route(), "Ethernet");
  assert.equal(get().youtube(), "");
  assert.equal(get().doh(), false);
  get().select("tun0", "youtube", true);
  assert.equal(get().route(), "Ethernet");
  assert.equal(get().youtube(), "tun0");
  get().select("");
  assert.equal(get().doh(), true);
  assert.equal(get().youtube(), "tun0");
  db.close();
});

import { addresses, youtubeHost } from "../desktop/youtubeDns";
test("YouTube DNS restricts hosts, ports and IPs", () => {
  assert.equal(youtubeHost("rr.googlevideo.com:443"), "rr.googlevideo.com");
  for (const h of [
    "notyoutube.com:443",
    "youtube.com:80",
    "youtube.com.evil:443",
    "localhost:443",
  ])
    assert.equal(youtubeHost(h), "");
  assert.deepEqual(
    addresses(
      JSON.stringify({
        Status: 0,
        Answer: ["127.0.0.1", "10.0.0.1", "169.254.169.254", "8.8.8.8"].map(
          (data) => ({ type: 1, data }),
        ),
      }),
    ),
    ["8.8.8.8"],
  );
});

test("Поиск по названию и отказ от неподдерживаемых ссылок", () => {
  const t = track("  Кино — Группа крови  ");
  assert.ok("query" in t);
  assert.equal(t.query, "Кино — Группа крови");
  for (const name of [
    "AC/DC - Thunderstruck",
    "Artist: Title",
    "will.i.am - Scream & Shout",
  ])
    assert.ok("query" in track(name));
  for (const bad of [
    "",
    "   ",
    "a".repeat(201),
    "https://music.yandex.ru/track/123",
    "ytsearch5:abc",
    "https://bad link",
  ])
    assert.throws(() => track(bad));
});
