import type { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { groups, version } from "../shared/backup";
import { tables, checkDb, type Archive, type Row } from "./backupFormat";
import { encode, decode } from "./backupCodec";

const local = new Set([
  "projects",
  "bots",
  "preferences",
  "vps",
  "music_route",
  "twitch_settings",
]);
const names = Object.keys(tables).filter((t) => !local.has(t));
export type Transfer = {
  bot: string;
  direction: "pull" | "push";
  data?: string;
  source?: string;
  base?: string;
  accept?: string;
};
export type Receipt = { hash: string; data?: string; conflict?: boolean };

function columns(db: DatabaseSync, t: string) {
  return db
    .prepare("PRAGMA table_info(" + t + ")")
    .all()
    .map((r) => String(r.name))
    .filter((k) => t !== "journal" || k !== "seq");
}
export function snapshot(db: DatabaseSync, id: number, bot: string) {
  const profile = db
    .prepare("SELECT id,name,avatar,project FROM bots WHERE project=? AND id=?")
    .get(id, bot);
  if (!profile) throw Error("Профиль бота изменился.");
  const a: Archive = {
    format: 1,
    version,
    at: Date.now(),
    groups,
    all: false,
    rows: Object.fromEntries(Object.keys(tables).map((t) => [t, []])),
  };
  a.rows.projects = db
    .prepare("SELECT id,name FROM projects WHERE id=?")
    .all(id) as Row[];
  a.rows.bots = [profile as Row];
  for (const t of names) {
    a.rows[t] = (
      t === "post_media"
        ? db.prepare(
            "SELECT m.* FROM post_media m WHERE m.job IN (SELECT id FROM publications WHERE project=? AND bot=?) ORDER BY job",
          )
        : db.prepare(
            "SELECT * FROM " + t + " WHERE project=? AND bot=? ORDER BY rowid",
          )
    ).all(id, bot) as Row[];
  }
  return a;
}
export function signature(a: Archive) {
  const h = createHash("sha256");
  for (const t of names) {
    h.update(t + "\n");
    for (const row of a.rows[t]) {
      for (const k of Object.keys(row).sort()) {
        if (k === "project" || (t === "journal" && k === "seq")) continue;
        const v = row[k];
        h.update(k + "=");
        if (v instanceof Uint8Array)
          h.update("blob" + v.byteLength + ":").update(v);
        else h.update(JSON.stringify(v));
        h.update("\n");
      }
      h.update("\n");
    }
  }
  return h.digest("hex");
}
export function unpack(data: string, bot: string) {
  const a = decode(Buffer.from(data, "base64"));
  if (
    a.tokens ||
    a.all ||
    a.rows.bots.length !== 1 ||
    a.rows.projects.length !== 1 ||
    a.rows.bots[0].id !== bot ||
    groups.some((g) => !a.groups.includes(g))
  )
    throw Error("Снимок не соответствует выбранному боту.");
  return a;
}
// All writes stay in one transaction. Host credentials and network routes never move.
export function replaceData(
  db: DatabaseSync,
  id: number,
  bot: string,
  a: Archive,
  expected: string,
  backup: (data: Buffer) => void,
) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const before = snapshot(db, id, bot);
    if (
      signature(before) !== expected ||
      a.rows.bots.length !== 1 ||
      a.rows.bots[0].id !== bot
    )
      throw Error(
        "Данные изменились во время переключения. Повторите проверку.",
      );
    backup(encode(before));
    for (const t of [...names].reverse()) {
      if (t !== "post_media")
        db.prepare("DELETE FROM " + t + " WHERE project=? AND bot=?").run(
          id,
          bot,
        );
    }
    const jobs = new Set(a.rows.publications.map((r) => r.id));
    for (const t of names) {
      const fields = columns(db, t);
      const put = db.prepare(
        "INSERT INTO " +
          t +
          "(" +
          fields.join(",") +
          ") VALUES(" +
          fields.map(() => "?").join(",") +
          ")",
      );
      for (const row of a.rows[t]) {
        if (
          (t === "post_media" ? !jobs.has(row.job) : row.bot !== bot) ||
          fields.some((k) => !Object.hasOwn(row, k))
        )
          throw Error("Несовместимые данные " + t);
        put.run(...fields.map((k) => (k === "project" ? id : row[k])));
      }
    }
    checkDb(db);
    const hash = signature(snapshot(db, id, bot));
    if (hash !== signature(a)) throw Error("Проверка переноса не пройдена.");
    db.exec("COMMIT");
    return hash;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
export function serveTransfer(
  db: DatabaseSync,
  t: Transfer,
  backup: (data: Buffer) => void,
): Receipt {
  const a = snapshot(db, 1, t.bot),
    hash = signature(a);
  if (t.direction === "pull")
    return { hash, data: encode(a).toString("base64") };
  if (t.direction !== "push" || !t.data) throw Error("Нет снимка.");
  const next = unpack(t.data, t.bot);
  if (signature(next) !== t.source) throw Error("Снимок повреждён.");
  if (t.source === hash) return { hash };
  if (hash !== t.base && hash !== t.accept) return { hash, conflict: true };
  return { hash: replaceData(db, 1, t.bot, next, hash, backup) };
}
export function baseline(
  db: DatabaseSync,
  project: number,
  bot: string,
  hash?: string,
) {
  db.exec(
    "CREATE TABLE IF NOT EXISTS sync_base(project INTEGER REFERENCES projects(id) ON DELETE CASCADE,bot TEXT,hash TEXT,PRIMARY KEY(project,bot))",
  );
  if (hash)
    db.prepare("INSERT OR REPLACE INTO sync_base VALUES(?,?,?)").run(
      project,
      bot,
      hash,
    );
  return db
    .prepare("SELECT hash FROM sync_base WHERE project=? AND bot=?")
    .get(project, bot)?.hash as string | undefined;
}
