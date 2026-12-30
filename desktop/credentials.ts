import { MusicStore } from "./music";
import { Feeds } from "./feeds";
import { History } from "./history";
import type { DatabaseSync } from "node:sqlite";
import type { Identity } from "../shared/bot";
export class Credentials {
  readonly music: MusicStore;
  readonly feeds: Feeds;
  readonly history: History;
  constructor(private db: DatabaseSync) {
    this.music = new MusicStore(db);
    this.history = new History(db);
    this.feeds = new Feeds(db, this.history.publications);
    db.exec(
      "CREATE TABLE IF NOT EXISTS bots(project INTEGER PRIMARY KEY REFERENCES projects(id),id TEXT NOT NULL UNIQUE,name TEXT NOT NULL,avatar TEXT,secret TEXT NOT NULL)",
    );
  }
  find(project: number) {
    return this.db
      .prepare("SELECT id,name,avatar FROM bots WHERE project=?")
      .get(project) as Identity | undefined;
  }
  secret(project: number) {
    return this.db
      .prepare("SELECT secret FROM bots WHERE project=?")
      .get(project)?.secret as string | undefined;
  }
  save(project: number, bot: Identity, secret: string) {
    if (this.find(project)?.id && this.find(project)?.id !== bot.id)
      throw Error("Сначала отвяжите прежнего бота.");
    try {
      this.db
        .prepare(
          "INSERT INTO bots VALUES(?,?,?,?,?) ON CONFLICT(project) DO UPDATE SET name=excluded.name,avatar=excluded.avatar,secret=excluded.secret",
        )
        .run(project, bot.id, bot.name, bot.avatar, secret);
    } catch {
      throw Error(
        "Не удалось сохранить бота. Проверьте, не подключён ли он к другому проекту.",
      );
    }
  }
  forget(project: number) {
    if (this.history.pending(project))
      throw Error(
        "Сначала дождитесь снятия временных банов при работающем боте.",
      );
    this.db.prepare("DELETE FROM music_route WHERE project=?").run(project);
    if (
      this.db
        .prepare(
          "SELECT 1 FROM sqlite_master WHERE type='table' AND name='music_access'",
        )
        .get()
    )
      this.db.prepare("DELETE FROM music_access WHERE project=?").run(project);
    this.db.prepare("DELETE FROM music WHERE project=?").run(project);
    this.db.prepare("DELETE FROM feed_access WHERE project=?").run(project);
    this.db.prepare("DELETE FROM bots WHERE project=?").run(project);
  }
}
