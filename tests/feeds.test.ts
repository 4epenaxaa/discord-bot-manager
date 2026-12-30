import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { albums } from "../desktop/telegram";
import { WebFeeds, parseYoutube, sourceName } from "../desktop/webFeeds";
import { Feeds, feedDraft } from "../desktop/feeds";
import { Publications } from "../desktop/publications";
import { defaultTemplate } from "../shared/feeds";
const channel = "UC" + "a".repeat(22);
const feed = (id: string) =>
  "<feed><yt:channelId>" +
  channel.slice(2) +
  "</yt:channelId><entry><yt:videoId>" +
  id +
  "</yt:videoId><title>Test &amp; title</title><published>2026-01-01T10:00:00Z</published></entry></feed>";
const k = [1, "bot", "g"] as const;
const vault = async (op: "seal" | "open", v: string) =>
  op === "seal"
    ? Buffer.from(v).toString("base64")
    : Buffer.from(v, "base64").toString();
const draft = feedDraft({
  provider: "youtube",
  channel: "c",
  source: channel,
  media: true,
  template: defaultTemplate,
  layout: { embed: true },
});
function open(path: string, web: WebFeeds) {
  const db = new DatabaseSync(path);
  db.exec(
    "PRAGMA foreign_keys=ON;CREATE TABLE IF NOT EXISTS projects(id INTEGER PRIMARY KEY);INSERT OR IGNORE INTO projects VALUES(1)",
  );
  const q = new Publications(db);
  const repo = new Feeds(db, q, web);
  return { db, q, repo };
}
test("YouTube принимает реальные варианты ID, исключает чужой канал и DTD", () => {
  const items = parseYoutube(feed("a1234567890"), channel);
  assert.equal(items[0].title, "Test & title");
  assert.match(items[0].images[0], /ytimg/);
  assert.throws(() => parseYoutube(feed("a1234567890"), "UC" + "b".repeat(22)));
  assert.throws(() =>
    parseYoutube("<!DOCTYPE x>" + feed("a1234567890"), channel),
  );
  assert.throws(() =>
    sourceName("youtube", "https://example.org/channel/" + channel),
  );
});
test("Twitch различает выключенный канал и эфир, обновляет миниатюру, кэширует авторизацию", async () => {
  let auth = 0,
    live = false;
  const web = new WebFeeds(async (url, init) => {
    if (String(url).includes("oauth2")) {
      auth++;
      assert.ok(!String(url).includes("secret"));
      return Response.json({ access_token: "test", expires_in: 3600 });
    }
    assert.equal(
      (init!.headers as Record<string, string>).Authorization,
      "Bearer test",
    );
    return Response.json({
      data: String(url).includes("users")
        ? [{ id: "1" }]
        : live
          ? [
              {
                id: "2",
                title: "Live",
                thumbnail_url: "https://example.org/{width}x{height}",
              },
            ]
          : [],
    });
  });
  const access = { clientId: "test", token: "secret" };
  assert.deepEqual(await web.read("twitch", "demo", access), []);
  live = true;
  const item = (await web.read("twitch", "demo", access))[0];
  assert.equal(item.id, "2");
  assert.match(item.images[0], /1280x720/);
  assert.equal(auth, 1);
});
test("ВК отправляет токен в теле, выбирает крупное фото, исключает ошибки из публикаций", async () => {
  const web = new WebFeeds(async (url, init) => {
    assert.ok(!String(url).includes("private"));
    assert.match(String(init?.body), /access_token=private/);
    return Response.json({
      response: {
        items: [
          {
            id: 22,
            owner_id: -55,
            text: "text",
            date: 100,
            attachments: [
              {
                photo: {
                  sizes: [
                    { width: 3, url: "https://example.org/big" },
                    { width: 1, url: "https://example.org/small" },
                  ],
                },
              },
            ],
          },
        ],
      },
    });
  });
  const item = (
    await web.read("vk", "https://vk.com/news", { token: "private" })
  )[0];
  assert.equal(item.url, "https://vk.com/wall-55_22");
  assert.match(item.images[0], /big/);
  await assert.rejects(
    new WebFeeds(async () => Response.json({ error: {} })).read("vk", "news", {
      token: "private",
    }),
    /отклонил/,
  );
});
test("Telegram собирает альбом по порядку, не берёт защищённые публикации", () => {
  const result = albums("news", "News", [
    { id: 3, groupedId: 5, photo: true, date: 1 },
    { id: 2, groupedId: 5, message: "Фото", photo: true, date: 1 },
    { id: 1, date: 1, noforwards: true },
  ]);
  assert.equal(result.length, 1);
  assert.deepEqual(result[0].photos, [2, 3]);
  assert.equal(result[0].url, "https://t.me/news/2");
});
test("После перезапуска, паузы и удаления сообщения лента не публикует его повторно", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "dbm-feed-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "test.db");
  let video = "a1234567890";
  const web = new WebFeeds(async () => new Response(feed(video)));
  const a = open(file, web);
  await a.repo.subscribe(k, draft, vault);
  const id = a.repo.list(k).feeds[0].id;
  assert.equal(a.q.list(...k).length, 0);
  video = "b1234567890";
  a.repo.change(k, id, "pause");
  await a.repo.poll(k, id, vault);
  assert.equal(a.q.list(...k).length, 0);
  a.repo.change(k, id, "resume");
  await Promise.all([a.repo.poll(k, id, vault), a.repo.poll(k, id, vault)]);
  assert.equal(a.q.list(...k).length, 1);
  a.q.change(...k, a.q.list(...k)[0].id, "remove");
  a.db.close();
  const b = open(file, web);
  await b.repo.poll(k, id, vault);
  assert.equal(b.q.list(...k).length, 0);
  await assert.rejects(b.repo.poll([1, "bot", "g2"], id, vault));
  b.db.close();
});
test("Отключённые ленты сохранены, скрыты и не мешают YouTube", async () => {
  let fail = false;
  const { repo, q, db } = open(
    ":memory:",
    new WebFeeds(async (url) => {
      if (String(url).includes("vk.com")) {
        if (fail) throw Error("secret");
        return Response.json({ response: { items: [] } });
      }
      return new Response(feed(fail ? "b1234567890" : "a1234567890"));
    }),
  );
  await repo.save(k, "vk", { token: "secret" }, vault);
  for (const provider of ["vk", "twitch"] as const) {
    const config = { ...draft, provider, source: "news" };
    assert.throws(() => feedDraft(config));
    db.prepare("INSERT INTO feeds VALUES(?,?,?,?,?,0,'',0,0)").run(
      ...k,
      provider,
      JSON.stringify(config),
    );
    const job = q.add(
      ...k,
      {
        channel: "c",
        content: provider,
        period: "once",
        due: Date.now(),
        zone: "UTC",
        layout: draft.layout,
      },
      0,
    );
    db.prepare("INSERT INTO feed_seen VALUES(?,?,?,?,?,?)").run(
      ...k,
      provider,
      "old",
      job,
    );
  }
  await repo.subscribe(k, draft, vault);
  fail = true;
  db.exec("UPDATE feeds SET checked=0");
  await repo.tick(1, "bot", vault, () => true);
  assert.equal(q.list(...k).length, 1);
  const result = repo.list(k);
  assert.deepEqual(
    result.feeds.map((f) => f.provider),
    ["youtube"],
  );
  assert.equal(
    db.prepare("SELECT count(*) n FROM feeds WHERE checked=0").get()?.n,
    2,
  );
  const messages: string[] = [];
  await q.tick(
    1,
    "bot",
    () => async (text) => {
      messages.push(text);
    },
    () => {},
  );
  assert.equal(messages.length, 1);
  assert.match(messages[0], /b1234567890/);
  assert.equal(result.accounts.vk, false);
  assert.equal(result.twitch, undefined);
  assert.doesNotMatch(JSON.stringify(result), /secret/);
  db.close();
});

test("Telegram сохраняет фото, правку до отправки и не дублирует запись после отправки", async () => {
  const { repo, q, db } = open(":memory:", new WebFeeds());
  const d = feedDraft({
    ...draft,
    provider: "telegram",
    source: "news_channel",
  });
  let text = "";
  const photo = Buffer.from("ffd8ff", "hex");
  repo.telegram.read = async () =>
    text
      ? [
          {
            id: "1",
            title: "post",
            author: "news",
            text,
            time: 1,
            url: "https://t.me/news_channel/1",
            images: [],
            files: [photo],
          },
        ]
      : [];
  await repo.subscribe(k, d, vault);
  const id = repo.list(k).feeds[0].id;
  for (const v of ["old", "new"]) {
    text = v;
    await repo.poll(k, id, vault);
  }
  let delivered = "";
  await q.tick(
    1,
    "bot",
    () => async (s, _, files) => {
      if (files?.[0].equals(photo)) delivered = s;
    },
    () => {},
  );
  assert.match(delivered, /new/);
  text = "edit";
  await repo.poll(k, id, vault);
  assert.equal(q.list(...k).length, 1);
  assert.equal(q.list(...k)[0].state, "sent");
  db.close();
});

test("После удаления доступа результат уже начатой проверки не попадает в очередь", async () => {
  const { repo, q, db } = open(":memory:", new WebFeeds());
  const d = feedDraft({
    ...draft,
    provider: "telegram",
    source: "news_channel",
  });
  repo.telegram.read = async () => [];
  await repo.subscribe(k, d, vault);
  const id = repo.list(k).feeds[0].id;
  let finish!: () => void;
  const wait = new Promise<void>((ok) => (finish = ok));
  repo.telegram.read = async () => {
    await wait;
    return [
      {
        id: "1",
        title: "post",
        author: "a",
        text: "test",
        time: 5,
        url: "https://t.me/news_channel/1",
        images: [],
      },
    ];
  };
  const work = repo.poll(k, id, vault);
  repo.forget(k, "telegram");
  finish();
  await work;
  assert.equal(q.list(...k).length, 0);
  db.close();
});

test("YouTube разрешает @имя один раз и сохраняет канонический ID подписки", async () => {
  let pages = 0;
  const web = new WebFeeds(async (url) => {
    if (String(url).includes("/@")) {
      pages++;
      assert.equal(String(url), "https://www.youtube.com/@kuplinovplay");
      return new Response(
        '<head></head><body><link href="https://www.youtube.com/channel/' +
          channel +
          '" rel="canonical"></body>',
      );
    }
    assert.ok(String(url).endsWith(channel));
    return new Response(feed("a1234567890"));
  });
  const { repo, db } = open(":memory:", web);
  try {
    const d = feedDraft({
      ...draft,
      source: "https://www.youtube.com/@kuplinovplay\u00a0",
    });
    await repo.subscribe(k, d, vault);
    const saved = repo.list(k).feeds[0];
    assert.equal(saved.source, channel);
    await repo.poll(k, saved.id, vault);
    assert.equal(pages, 1);
    await assert.rejects(repo.subscribe(k, draft, vault), /уже/);
    assert.equal(
      sourceName("youtube", "m.youtube.com/@kuplinovplay/videos?si=1"),
      "@kuplinovplay",
    );
    assert.equal(sourceName("youtube", "@Канал"), "@Канал");
    assert.throws(() =>
      sourceName("youtube", "https://youtube.com.example.org/@x"),
    );
    assert.throws(() => sourceName("youtube", "https://youtube.com/watch?v=1"));
    await assert.rejects(
      new WebFeeds(async () => new Response("<head></head>")).resolveYoutube(
        "@test",
      ),
      /ID/,
    );
  } finally {
    db.close();
  }
});
import { Twitch } from "../desktop/twitch";
import { get } from "node:http";
import { createHash } from "node:crypto";

test("Twitch PKCE, проверка state, подписки без фильтра эфира и обновление сессии", async () => {
  const { db, repo } = open(":memory:", new WebFeeds());
  let challenge = "",
    expired = false,
    refreshes = 0;
  const mock: typeof fetch = async (url, init) => {
    const path = new URL(String(url));
    if (path.pathname === "/oauth2/token") {
      const form = init!.body as URLSearchParams;
      assert.equal(form.has("client_secret"), false);
      if (expired) {
        refreshes++;
        assert.equal(form.get("refresh_token"), "rotate");
      } else {
        assert.equal(form.get("code"), "ok");
        assert.equal(
          createHash("sha256")
            .update(form.get("code_verifier")!)
            .digest("base64url"),
          challenge,
        );
      }
      return Response.json({
        access_token: expired ? "new-token" : "first-token",
        refresh_token: expired ? "next" : "rotate",
      });
    }
    if (path.pathname === "/oauth2/validate") {
      if (
        expired &&
        new Headers(init?.headers).get("authorization") === "OAuth first-token"
      )
        return new Response(null, { status: 401 });
      return Response.json({
        client_id: "client123",
        login: "viewer",
        user_id: "42",
        scopes: ["user:read:follows"],
        expires_in: 3600,
      });
    }
    assert.equal(path.pathname, "/helix/channels/followed");
    assert.equal(path.searchParams.get("user_id"), "42");
    const second = path.searchParams.get("after") === "two";
    const name = second ? "alice" : "bob";
    return Response.json({
      data: [{ broadcaster_login: name, broadcaster_name: name }],
      pagination: second ? {} : { cursor: "two" },
    });
  };
  const service = new Twitch(db, mock);
  const callback = (state: string) =>
    new Promise<number | undefined>((resolve, reject) => {
      get(
        {
          hostname: "127.0.0.1",
          port: 3000,
          path: "/?code=ok&state=" + state,
          headers: { Host: "localhost:3000" },
        },
        (r) => {
          r.resume();
          resolve(r.statusCode);
        },
      ).on("error", reject);
    });
  let wrong: number | undefined;
  service.openBrowser = async (url) => {
    const params = new URL(url).searchParams;
    challenge = params.get("code_challenge")!;
    wrong = await callback("bad");
    await callback(params.get("state")!);
  };
  await service.start(k, vault, () => {}, "client123");
  assert.equal(wrong, 400);
  const status = service.status(k);
  assert.equal(status.error, "");
  assert.equal(status.login, "viewer");
  assert.deepEqual(
    status.channels?.map((c) => c.login),
    ["alice", "bob"],
  );
  assert.doesNotMatch(JSON.stringify(status), /rotate|first-token/);
  expired = true;
  const restart = new Twitch(db, mock);
  assert.equal(restart.status(k).clientId, "client123");
  await Promise.all([restart.account(k, vault), restart.account(k, vault)]);
  assert.equal(refreshes, 1);
  assert.equal((await restart.account(k, vault))?.refresh, "next");
  repo.forget(k, "twitch");
  assert.equal(await restart.account(k, vault), undefined);
  db.close();
});
import { Api } from "teleproto";
import { publicChannel } from "../desktop/telegram";
test("Telegram исключает чаты, защищённые и приватные каналы", () => {
  const channel = Object.assign(Object.create(Api.Channel.prototype), {
    title: "Лента",
    username: "PublicNews",
    broadcast: true,
  });
  assert.deepEqual(publicChannel(channel), {
    login: "publicnews",
    name: "Лента",
  });
  for (const change of [
    { left: true },
    { broadcast: false },
    { noforwards: true },
    { username: undefined },
  ]) {
    assert.equal(
      publicChannel(Object.assign(Object.create(channel), change)),
      undefined,
    );
  }
  assert.equal(publicChannel({ username: "private" }), undefined);
});
test("ВК загружает страницы открытых сообществ, удаляет повторы и очищает список", async () => {
  const web = new WebFeeds(async (url, init) => {
    assert.equal(String(url), "https://api.vk.com/method/groups.get");
    const body = init?.body as URLSearchParams;
    assert.equal(body.get("access_token"), "dummy");
    const a = { name: "Я", screen_name: "Ya", is_closed: 0 };
    return Response.json({
      response: {
        count: 4,
        items:
          body.get("offset") === "0"
            ? [a, { ...a, is_closed: 1, screen_name: "closed" }]
            : [a, { ...a, name: "А", screen_name: "first" }],
      },
    });
  });
  const { db, repo } = open(":memory:", web);
  await repo.save(k, "vk", { token: "dummy" }, vault);
  await repo.loadSubscriptions(k, "vk", vault);
  assert.deepEqual(
    repo.list(k).subscriptions?.vk?.map((x) => x.login),
    ["first", "ya"],
  );
  repo.forget(k, "vk");
  assert.equal(repo.list(k).subscriptions?.vk, undefined);
  await assert.rejects(repo.loadSubscriptions(k, "vk", vault));
  db.close();
});
test("ВК объясняет отсутствие доступа к списку", async () => {
  const web = new WebFeeds(async () =>
    Response.json({ error: { error_code: 7 } }),
  );
  await assert.rejects(web.groups("dummy"), /groups.get/);
});
