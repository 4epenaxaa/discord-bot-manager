import { Twitch } from "./twitch";
import type { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import {
  activeProviders,
  providers,
  render,
  type Social,
  type Follow,
  type Provider,
  type Item,
  type FeedDraft,
  type Feed,
} from "../shared/feeds";
import { layout, type Layout } from "../shared/layout";
import { WebFeeds, FeedError, sourceName } from "./webFeeds";
import { Telegram } from "./telegram";
import type { Publications } from "./publications";
export type Vault = (op: "seal" | "open", value: string) => Promise<string>;
type Key = readonly [number, string, string];
type Row = {
  id: string;
  guild: string;
  config: string;
  checked: number;
  error: string;
  paused: number;
  watermark: number;
};
const scopeSql = "project=? AND bot=? AND guild=?";
export function feedDraft(d: FeedDraft): FeedDraft {
  if (
    !activeProviders.includes(d.provider) ||
    !d.channel ||
    !d.template.trim() ||
    d.template.length > 1500
  )
    throw new FeedError("Проверьте канал и шаблон сообщения.");
  return {
    provider: d.provider,
    source: sourceName(d.provider, d.source),
    channel: d.channel,
    media: !!d.media,
    template: d.template.trim(),
    layout: layout(d.layout),
  };
}
export function formatItem(d: FeedDraft, item: Item) {
  const raw = render(d.template, item) || item.url;
  const content =
    raw.length <= 1900 ? raw : raw.slice(0, 1750) + "…\n" + item.url;
  const style: Layout = {
    ...d.layout,
    feed:
      d.provider === "youtube" || d.provider === "telegram"
        ? d.provider
        : undefined,
    url: item.url,
  };
  if (d.media && !style.image) {
    style.image = item.images[0];
    style.more = item.images.slice(1, 10);
  }
  return { content, style: layout(style) };
}
export class Feeds {
  private serverAccess: Partial<Record<Provider, unknown>> = {};
  useServiceCredentials(input: string) {
    const config = JSON.parse(input);
    if (!config || typeof config !== "object" || Array.isArray(config))
      throw Error("Некорректный файл доступа к лентам.");
    this.serverAccess = config;
  }
  readonly twitch: Twitch;
  readonly telegram = new Telegram();
  private subscriptions = new Map<string, Partial<Record<Social, Follow[]>>>();
  clearSubscriptions(key: string) {
    this.subscriptions.delete(key);
  }
  async loadSubscriptions(k: Key, provider: Social, vault: Vault) {
    if (provider !== "vk" && provider !== "telegram")
      throw new FeedError("Неизвестный источник.");
    const key = this.key(k);
    const lists = this.subscriptions.get(key) ?? {};
    this.subscriptions.set(key, lists);
    const read = () =>
      this.db
        .prepare(
          "SELECT secret FROM feed_access WHERE project=? AND bot=? AND provider=?",
        )
        .get(k[0], k[1], provider)?.secret;
    const secret = read();
    if (!secret) throw new FeedError("Сначала подключите аккаунт.");
    const access = JSON.parse(await vault("open", String(secret)));
    const items =
      provider === "vk"
        ? await this.web.groups(access.token)
        : await this.telegram.subscriptions(access);
    if (secret !== read() || this.subscriptions.get(key) !== lists) return;
    lists[provider] = [
      ...new Map(items.map((item) => [item.login, item])).values(),
    ].sort((a, b) => a.name.localeCompare(b.name, "ru"));
  }
  private revisions = new Map<string, number>();
  invalidate(k: Key, p: Provider) {
    if (p === "vk" || p === "telegram") {
      const lists = this.subscriptions.get(this.key(k));
      if (lists) delete lists[p];
    }
    const key = this.key(k) + "/" + p;
    this.revisions.set(key, (this.revisions.get(key) ?? 0) + 1);
    this.web.clear();
  }
  private inFlight = new Set<string>();
  constructor(
    private db: DatabaseSync,
    private queue: Publications,
    private web = new WebFeeds(),
  ) {
    this.twitch = new Twitch(db);
    db.exec(`CREATE TABLE IF NOT EXISTS feeds(project INTEGER REFERENCES projects(id) ON DELETE CASCADE,bot TEXT,guild TEXT,id TEXT PRIMARY KEY,config TEXT,checked INTEGER,error TEXT,paused INTEGER,watermark INTEGER);
 CREATE TABLE IF NOT EXISTS feed_seen(project INTEGER REFERENCES projects(id) ON DELETE CASCADE,bot TEXT,guild TEXT,feed TEXT REFERENCES feeds(id) ON DELETE CASCADE,entry TEXT,job TEXT,PRIMARY KEY(feed,entry));
 CREATE TABLE IF NOT EXISTS feed_access(project INTEGER REFERENCES projects(id) ON DELETE CASCADE,bot TEXT,provider TEXT,secret TEXT,PRIMARY KEY(project,bot,provider));
 CREATE INDEX IF NOT EXISTS seen_jobs ON feed_seen(job) WHERE job IS NOT NULL;
 CREATE TEMP VIEW IF NOT EXISTS active_feeds AS SELECT rowid AS feed_order,* FROM feeds WHERE json_extract(config,'$.provider') IN (${activeProviders.map((p) => "'" + p + "'").join(",")});
 CREATE TEMP VIEW IF NOT EXISTS suspended_jobs AS SELECT s.job FROM feed_seen s JOIN feeds f ON f.id=s.feed LEFT JOIN active_feeds a ON a.id=f.id WHERE s.job IS NOT NULL AND a.id IS NULL;`);
  }
  key(k: Key) {
    return k[0] + "/" + k[1];
  }
  connected(k: Key, provider: Provider) {
    if (!activeProviders.includes(provider)) return false;
    return (
      provider === "youtube" ||
      !!this.serverAccess[provider] ||
      !!this.db
        .prepare(
          "SELECT 1 FROM feed_access WHERE project=? AND bot=? AND provider=?",
        )
        .get(k[0], k[1], provider)
    );
  }
  async save(k: Key, provider: Provider, data: unknown, vault: Vault) {
    if (provider === "twitch") this.twitch.cancel(this.key(k));
    const sealed = await vault("seal", JSON.stringify(data));
    this.db
      .prepare("INSERT OR REPLACE INTO feed_access VALUES(?,?,?,?)")
      .run(k[0], k[1], provider, sealed);
    this.invalidate(k, provider);
  }
  forget(k: Key, provider: Provider) {
    if (provider === "twitch") this.twitch.cancel(this.key(k));
    if (provider === "telegram") this.telegram.cancel(this.key(k));
    this.db
      .prepare(
        "DELETE FROM feed_access WHERE project=? AND bot=? AND provider=?",
      )
      .run(k[0], k[1], provider);
    this.invalidate(k, provider);
  }
  list(k: Key) {
    const accounts = Object.fromEntries(
      (Object.keys(providers) as Provider[]).map((p) => [
        p,
        this.connected(k, p),
      ]),
    ) as Record<Provider, boolean>;
    const feeds = this.db
      .prepare(
        "SELECT * FROM active_feeds WHERE " + scopeSql + " ORDER BY feed_order",
      )
      .all(...k)
      .map((row) => {
        const draft: FeedDraft = JSON.parse(String(row.config));
        return {
          ...draft,
          id: String(row.id),
          checked: Number(row.checked),
          error: String(row.error),
          paused: !!row.paused,
          connected: accounts[draft.provider],
        } satisfies Feed;
      });
    return {
      subscriptions: this.subscriptions.get(this.key(k)),
      twitch: activeProviders.includes("twitch")
        ? this.twitch.status(k)
        : undefined,
      feeds,
      accounts,
      waiting: this.telegram.waiting(this.key(k)),
    };
  }
  private async read(
    k: Key,
    d: FeedDraft,
    vault: Vault,
    want = (_id: string) => false,
    after = 0,
  ): Promise<Item[]> {
    if (!activeProviders.includes(d.provider))
      throw new FeedError("Источник временно отключён.");
    const row = this.db
      .prepare(
        "SELECT secret FROM feed_access WHERE project=? AND bot=? AND provider=?",
      )
      .get(k[0], k[1], d.provider);
    const access = row
      ? JSON.parse(await vault("open", String(row.secret)))
      : this.serverAccess[d.provider];
    if (d.provider === "telegram")
      return this.telegram.read(d.source, access, d.media, want, after);
    if (d.provider === "twitch" && access?.kind === "user")
      return this.web.read(
        "twitch",
        d.source,
        await this.twitch.account(k, vault),
      );
    return this.web.read(d.provider, d.source, access);
  }
  async sample(k: Key, d: FeedDraft, vault: Vault) {
    const items = await this.read(k, d, vault, () => true);
    const item = items.sort((a, b) => b.time - a.time)[0];
    if (item) return item;
    if (d.provider !== "twitch")
      throw new FeedError("Источник пока не содержит доступных публикаций.");
    return {
      id: "test",
      title: "Пример начала стрима",
      author: d.source,
      text: "Канал сейчас не в эфире",
      url: "https://www.twitch.tv/" + d.source,
      images: [],
      time: Date.now(),
    } as Item;
  }
  async subscribe(k: Key, d: FeedDraft, vault: Vault, id?: string) {
    if (d.provider === "youtube")
      d = { ...d, source: await this.web.resolveYoutube(d.source) };
    const before = id ? this.find(k, id) : undefined;
    const items = await this.read(k, d, vault);
    const config = JSON.stringify(d);
    const existing = this.list(k).feeds.find(
      (x) =>
        x.id !== id &&
        x.provider === d.provider &&
        x.source === d.source &&
        x.channel === d.channel,
    );
    if (existing) throw new FeedError("Этот источник уже подключён к каналу.");
    const old: FeedDraft | undefined = before && JSON.parse(before.config);
    if (old?.source === d.source && old.provider === d.provider) {
      this.db
        .prepare(
          "UPDATE feeds SET config=?,error='' WHERE " + scopeSql + " AND id=?",
        )
        .run(config, ...k, id!);
      return;
    }
    this.db.exec("BEGIN IMMEDIATE");
    try {
      if (id) this.change(k, id, "delete");
      const feed = randomUUID();
      const watermark = Math.max(0, ...items.map((x) => x.time));
      this.db
        .prepare("INSERT INTO feeds VALUES(?,?,?,?,?,?, '',0,?)")
        .run(...k, feed, config, Date.now(), watermark);
      for (const item of items)
        this.db
          .prepare("INSERT OR IGNORE INTO feed_seen VALUES(?,?,?,?,?,NULL)")
          .run(...k, feed, item.id);
      this.db.exec("COMMIT");
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }
  private find(k: Key, id: string) {
    const row = this.db
      .prepare("SELECT * FROM active_feeds WHERE " + scopeSql + " AND id=?")
      .get(...k, id);
    if (!row) throw new FeedError("Подписка не найдена.");
    return row as Row;
  }
  change(k: Key, id: string, action: "delete" | "pause" | "resume") {
    this.find(k, id);
    if (action === "delete")
      this.db.prepare("DELETE FROM feeds WHERE id=?").run(id);
    else
      this.db
        .prepare("UPDATE feeds SET paused=?,checked=0 WHERE id=?")
        .run(Number(action === "pause"), id);
  }
  async poll(k: Key, id: string, vault: Vault, active = () => true) {
    if (this.inFlight.has(id)) return;
    const initial = this.find(k, id);
    if (initial.paused) return;
    this.inFlight.add(id);
    try {
      const d: FeedDraft = JSON.parse(initial.config);
      const accessKey = this.key(k) + "/" + d.provider;
      const revision = this.revisions.get(accessKey);
      const known = this.db.prepare(
        "SELECT job FROM feed_seen WHERE feed=? AND entry=?",
      );
      const items = await this.read(
        k,
        d,
        vault,
        (entry) => !known.get(id, entry),
        initial.watermark,
      );
      if (!active() || this.revisions.get(accessKey) !== revision) return;
      const row = this.find(k, id);
      if (row.paused || row.config !== initial.config) return;
      this.db.exec("BEGIN IMMEDIATE");
      try {
        let high = row.watermark;
        for (const item of items.sort((a, b) => a.time - b.time)) {
          const seen = known.get(id, item.id);
          if (seen) {
            if (seen.job && d.provider === "telegram") {
              const { content } = formatItem(d, item);
              this.db
                .prepare(
                  "UPDATE publications SET content=? WHERE project=? AND bot=? AND guild=? AND id=? AND state='waiting' AND attempts=0",
                )
                .run(content, ...k, String(seen.job));
            }
            continue;
          }
          if (item.time && item.time < row.watermark) continue;
          const { style, content } = formatItem(d, item);
          const job = this.queue.add(
            ...k,
            {
              channel: d.channel,
              content,
              period: "once",
              due: Date.now(),
              zone: "UTC",
              layout: style,
              files: item.files,
            },
            0,
          );

          this.db
            .prepare("INSERT INTO feed_seen VALUES(?,?,?,?,?,?)")
            .run(...k, id, item.id, job);
          high = Math.max(high, item.time);
        }
        this.db
          .prepare("UPDATE feeds SET checked=?,watermark=?,error='' WHERE id=?")
          .run(Date.now(), high, id);
        this.db.exec("COMMIT");
      } catch (e) {
        this.db.exec("ROLLBACK");
        throw e;
      }
    } catch (e) {
      const reason =
        e instanceof FeedError
          ? e.message
          : "Не удалось получить ленту. Проверьте сеть и авторизацию.";
      if (active())
        this.db
          .prepare("UPDATE feeds SET checked=?,error=? WHERE id=? AND config=?")
          .run(Date.now(), reason, id, initial.config);
      throw new FeedError(reason);
    } finally {
      this.inFlight.delete(id);
    }
  }
  async tick(
    project: number,
    bot: string,
    vault: Vault,
    active: () => boolean,
  ) {
    if (activeProviders.includes("twitch"))
      this.twitch.maintain([project, bot], vault);
    const due = this.db
      .prepare(
        "SELECT guild,id FROM active_feeds WHERE project=? AND bot=? AND paused=0 AND checked<=? ORDER BY checked",
      )
      .all(project, bot, Date.now() - 120000);
    const worker = async () => {
      while (active()) {
        const row = due.shift();
        if (!row) return;
        try {
          await this.poll(
            [project, bot, String(row.guild)],
            String(row.id),
            vault,
            active,
          );
        } catch {
          /* Failure is shown next to this source. */
        }
      }
    };
    await Promise.all([worker(), worker(), worker()]);
  }
}
