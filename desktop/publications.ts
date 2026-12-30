import { checkFiles } from "./media";
import { layout, message, type Layout } from "../shared/layout";
import type { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import {
  periods,
  nextDue,
  type Draft,
  type Publication,
} from "../shared/publications";

export class Publications {
  constructor(private db: DatabaseSync) {
    db.exec(`CREATE TABLE IF NOT EXISTS publications(
 project INTEGER REFERENCES projects(id) ON DELETE CASCADE,bot TEXT,guild TEXT,id TEXT,channel TEXT,content TEXT,due INTEGER,period TEXT,zone TEXT,state TEXT,
 PRIMARY KEY(project,bot,guild,id));
 CREATE TABLE IF NOT EXISTS post_media(job TEXT PRIMARY KEY,photos TEXT NOT NULL);
 CREATE TRIGGER IF NOT EXISTS remove_media AFTER DELETE ON publications BEGIN DELETE FROM post_media WHERE job=OLD.id; END;
 CREATE INDEX IF NOT EXISTS scheduled ON publications(project,bot,state,due);`);
    const fields = db.prepare("PRAGMA table_info(publications)").all();
    for (const [name, decl] of Object.entries({
      appearance: "TEXT NOT NULL DEFAULT '{}'",
      attempts: "INTEGER NOT NULL DEFAULT 0",
      retryAt: "INTEGER NOT NULL DEFAULT 0",
      anchor: "INTEGER",
    })) {
      if (!fields.some((f) => f.name === name))
        db.exec("ALTER TABLE publications ADD COLUMN " + name + " " + decl);
    }
  }
  private attach(id: string, files: Uint8Array[]) {
    this.db
      .prepare("INSERT INTO post_media VALUES(?,?)")
      .run(
        id,
        JSON.stringify(files.map((x) => Buffer.from(x).toString("base64"))),
      );
  }
  private files(id: string): Buffer[] | undefined {
    const row = this.db
      .prepare("SELECT photos FROM post_media WHERE job=?")
      .get(id);
    return row
      ? JSON.parse(String(row.photos)).map((x: string) =>
          Buffer.from(x, "base64"),
        )
      : undefined;
  }
  // Standalone schedulers have no feed tables. A feed store installs this view on the same connection.
  private visibleJobs() {
    return this.db
      .prepare(
        "SELECT 1 FROM sqlite_temp_master WHERE type='view' AND name='suspended_jobs'",
      )
      .get()
      ? " AND id NOT IN (SELECT job FROM suspended_jobs)"
      : "";
  }
  list(project: number, bot: string, guild: string) {
    return this.db
      .prepare(
        "SELECT id,channel,content,due,period,zone,state,attempts,appearance FROM publications WHERE project=? AND bot=? AND guild=?" +
          this.visibleJobs() +
          " ORDER BY due",
      )
      .all(project, bot, guild)
      .map(({ appearance, ...row }) => ({
        ...row,
        layout: JSON.parse(String(appearance)),
      })) as Publication[];
  }
  add(project: number, bot: string, guild: string, d: Draft, now = Date.now()) {
    if (
      typeof d.content !== "string" ||
      !d.content.trim() ||
      d.content.length > 2000
    )
      throw Error("Введите от 1 до 2000 символов.");
    if (
      !Number.isSafeInteger(d.due) ||
      d.due <= now ||
      d.due > 8640000000000000 ||
      typeof d.period !== "string" ||
      !Object.hasOwn(periods, d.period)
    )
      throw Error("Выберите время в будущем и период повтора.");
    if (typeof d.zone !== "string" || !d.zone || d.zone.length > 100)
      throw Error("Проверьте часовой пояс.");
    new Intl.DateTimeFormat("ru", { timeZone: d.zone });
    message(d.content, d.layout);
    const id = randomUUID();
    if (d.files) checkFiles(d.files);
    this.db.exec("SAVEPOINT enqueue");
    try {
      this.db
        .prepare(
          "INSERT INTO publications(project,bot,guild,id,channel,content,due,period,zone,state,appearance,anchor) VALUES(?,?,?,?,?,?,?,?,?,'waiting',?,?)",
        )
        .run(
          project,
          bot,
          guild,
          id,
          d.channel,
          d.content.trim(),
          d.due,
          d.period,
          d.zone,
          JSON.stringify(layout(d.layout)),
          d.due,
        );
      if (d.files?.length) this.attach(id, d.files);
      this.db.exec("RELEASE enqueue");
      return id;
    } catch (e) {
      this.db.exec("ROLLBACK TO enqueue; RELEASE enqueue");
      throw e;
    }
  }
  change(
    project: number,
    bot: string,
    guild: string,
    id: string,
    action: "remove" | "retry",
  ) {
    const sql =
      action === "remove"
        ? "DELETE FROM publications WHERE state!='sending'"
        : action === "retry"
          ? "UPDATE publications SET state='waiting',attempts=0,retryAt=0 WHERE state IN ('review','blocked')"
          : null;
    if (
      !sql ||
      !this.db
        .prepare(sql + " AND project=? AND bot=? AND guild=? AND id=?")
        .run(project, bot, guild, id).changes
    )
      throw Error("Состояние задания изменилось. Обновите список.");
  }
  recover(project: number, bot: string) {
    this.db
      .prepare(
        "UPDATE publications SET state='review' WHERE project=? AND bot=? AND state='sending'",
      )
      .run(project, bot);
  }
  async tick(
    project: number,
    bot: string,
    resolve: (
      guild: string,
      channel: string,
    ) => (content: string, style: Layout, files?: Buffer[]) => Promise<unknown>,
    log: (text: string) => void,
    active = () => true,
    clock = Date.now,
  ) {
    const tasks = this.db
      .prepare(
        "SELECT guild,id,channel,content,due,period,zone,appearance,attempts,anchor FROM publications WHERE project=? AND bot=? AND state='waiting' AND due<=? AND retryAt<=?" +
          this.visibleJobs() +
          " ORDER BY due LIMIT 20",
      )
      .all(project, bot, clock(), clock()) as unknown as (Publication & {
      guild: string;
      appearance: string;
      attempts: number;
      anchor: number | null;
    })[];
    for (const task of tasks) {
      if (!active()) break;
      const args = [project, bot, task.guild, task.id] as const;
      // Reserve before sending. An interrupted request requires explicit review.
      if (
        !this.db
          .prepare(
            "UPDATE publications SET state='sending' WHERE project=? AND bot=? AND guild=? AND id=? AND state='waiting' AND due=?",
          )
          .run(...args, task.due).changes
      )
        continue;
      let state: Publication["state"] = "blocked",
        due = task.due;
      let attempts = 0,
        retryAt = 0;
      try {
        const send = resolve(task.guild, task.channel);
        state = "review";
        await send(
          task.content,
          JSON.parse(task.appearance),
          this.files(task.id),
        );
        if (task.period === "once")
          this.db.prepare("DELETE FROM post_media WHERE job=?").run(task.id);
        const next = nextDue(
          task.anchor ?? task.due,
          task.period,
          clock(),
          task.zone,
        );
        state = next === null ? "sent" : "waiting";
        due = next ?? task.due;
        log("Публикация отправлена · канал " + task.channel);
      } catch (error) {
        const status = (error as { status?: number })?.status;
        if (status === 429 || status === 403 || status === 404) {
          attempts = task.attempts + 1;
          state = attempts >= 4 ? "blocked" : "waiting";
          retryAt = clock() + 60000 * 2 ** (attempts - 1);
        }
        if (state === "waiting")
          log("Discord отклонил публикацию. Запланирован повтор.");
        else
          log(
            state === "blocked"
              ? "Публикация приостановлена. Проверьте канал и права бота."
              : "Проверьте доставку публикации в канале " + task.channel,
          );
      }
      this.db
        .prepare(
          "UPDATE publications SET state=?,due=?,attempts=?,retryAt=? WHERE project=? AND bot=? AND guild=? AND id=? AND state='sending'",
        )
        .run(state, due, attempts, retryAt, ...args);
    }
  }
}
