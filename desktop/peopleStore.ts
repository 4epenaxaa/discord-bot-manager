import type { DatabaseSync } from "node:sqlite";
import type { Scope } from "./history";
import { initial, type Settings } from "../shared/people";
import { randomUUID } from "node:crypto";
export function migratePeople(db: DatabaseSync) {
  db.exec(
    `CREATE TABLE IF NOT EXISTS people(project INTEGER REFERENCES projects(id) ON DELETE CASCADE,bot TEXT,guild TEXT,kind TEXT,id TEXT,due INTEGER,data TEXT,PRIMARY KEY(project,bot,guild,kind,id));CREATE INDEX IF NOT EXISTS people_due ON people(project,bot,guild,kind,due)`,
  );
}
export function people(db: DatabaseSync, key: (number | string)[]) {
  const where = " WHERE project=? AND bot=? AND guild=? AND kind=?",
    one = where + " AND id=?";
  return {
    transaction(fn: () => void) {
      db.exec("SAVEPOINT people_settings");
      try {
        fn();
        db.exec("RELEASE people_settings");
      } catch (error) {
        db.exec("ROLLBACK TO people_settings; RELEASE people_settings");
        throw error;
      }
    },
    clear(kind: string) {
      db.prepare("DELETE FROM people" + where).run(...key, kind);
    },
    get<T>(kind: string, id: string) {
      const row = db
        .prepare("SELECT data,due FROM people" + one)
        .get(...key, kind, id);
      return row
        ? { value: JSON.parse(String(row.data)) as T, due: Number(row.due) }
        : undefined;
    },
    put(kind: string, id: string, value: unknown, due = 0) {
      db.prepare("INSERT OR REPLACE INTO people VALUES(?,?,?,?,?,?,?)").run(
        ...key,
        kind,
        id,
        due,
        JSON.stringify(value),
      );
    },
    remove(kind: string, id: string) {
      return !!db.prepare("DELETE FROM people" + one).run(...key, kind, id)
        .changes;
    },
    list<T>(kind: string, until = Number.MAX_SAFE_INTEGER, limit = -1) {
      return db
        .prepare(
          "SELECT id,data,due FROM people" +
            where +
            " AND due<=? ORDER BY due,id LIMIT ?",
        )
        .all(...key, kind, until, limit)
        .map((r) => ({
          id: String(r.id),
          value: JSON.parse(String(r.data)) as T,
          due: Number(r.due),
        }));
    },
    messages(user: string) {
      return Number(
        db
          .prepare(
            "SELECT SUM(messages) n FROM activity WHERE project=? AND bot=? AND guild=? AND user=?",
          )
          .get(...key, user)?.n ?? 0,
      );
    },
    trim() {
      db.prepare(
        "DELETE FROM people" +
          where +
          " AND id IN (SELECT id FROM people" +
          where +
          " ORDER BY due DESC LIMIT -1 OFFSET 500)",
      ).run(...key, "history", ...key, "history");
    },
  };
}
export function settings(s: Scope): Settings {
  const raw = s.state("people17");
  return raw ? JSON.parse(raw) : initial();
}
export function note(s: Scope, user: string, detail: string) {
  const at = Date.now(),
    id = randomUUID();
  s.people.put("history", id, { at, user, detail }, at);
  s.people.trim();
  const j = s.modules().journal;
  if (j?.enabled)
    s.journal.add(j, {
      category: "members",
      event: "people:" + id,
      kind: "Участники и роли",
      target: user,
      created: at,
      detail,
    });
}
