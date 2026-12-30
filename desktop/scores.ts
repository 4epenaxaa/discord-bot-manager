import type { DatabaseSync } from "node:sqlite";
import { maxXP, type Score } from "../shared/ranking";
export function migrateScores(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS scores(project INTEGER REFERENCES projects(id) ON DELETE CASCADE,bot TEXT,guild TEXT,id TEXT,name TEXT,xp INTEGER NOT NULL,lastText INTEGER DEFAULT 0,lastVoice INTEGER DEFAULT 0,PRIMARY KEY(project,bot,guild,id));
CREATE TABLE IF NOT EXISTS banners(project INTEGER REFERENCES projects(id) ON DELETE CASCADE,bot TEXT,guild TEXT,id TEXT,image TEXT NOT NULL,PRIMARY KEY(project,bot,guild,id));
CREATE INDEX IF NOT EXISTS leaderboard ON scores(project,bot,guild,xp DESC,id);`);
}
export function scores(db: DatabaseSync, key: (string | number)[]) {
  const where = " WHERE project=? AND bot=? AND guild=?";
  const read = db.prepare(
    "SELECT id,name,xp,lastText,lastVoice FROM scores" + where + " AND id=?",
  );
  function get(id: string) {
    return read.get(...key, id) as
      | (Score & { lastText: number; lastVoice: number })
      | undefined;
  }
  return {
    get,
    banner(id: string) {
      return db
        .prepare("SELECT image FROM banners" + where + " AND id=?")
        .get(...key, id)?.image as string | undefined;
    },
    setBanner(id: string, image?: string) {
      if (image)
        db.prepare("INSERT OR REPLACE INTO banners VALUES(?,?,?,?,?)").run(
          ...key,
          id,
          image,
        );
      else
        db.prepare("DELETE FROM banners" + where + " AND id=?").run(...key, id);
    },
    atLeast(xp: number) {
      return db
        .prepare(
          "SELECT id FROM scores" + where + " AND xp>=? ORDER BY xp DESC,id",
        )
        .all(...key, xp) as { id: string }[];
    },
    top() {
      return db
        .prepare(
          "SELECT id,name,xp FROM scores" +
            where +
            " AND xp>0 ORDER BY xp DESC,id LIMIT 10",
        )
        .all(...key) as Score[];
    },
    place(id: string, xp: number) {
      return xp
        ? Number(
            db
              .prepare(
                "SELECT COUNT(*) AS n FROM scores" +
                  where +
                  " AND (xp>? OR (xp=? AND id<?))",
              )
              .get(...key, xp, xp, id)?.n,
          ) + 1
        : 0;
    },
    change(
      id: string,
      name: string,
      value: number,
      source: "text" | "voice" | "set",
      now: number,
      interval: number,
    ) {
      const old = get(id);
      const before = old?.xp ?? 0;
      const previous = source === "text" ? old?.lastText : old?.lastVoice;
      if (
        source !== "set" &&
        (!value || (previous && now - previous < interval))
      )
        return;
      const xp = source === "set" ? value : Math.min(maxXP, before + value);
      if (!Number.isSafeInteger(xp) || xp < 0 || xp > maxXP)
        throw Error("Недопустимое количество XP.");
      db.prepare("INSERT OR REPLACE INTO scores VALUES(?,?,?,?,?,?,?,?)").run(
        ...key,
        id,
        name,
        xp,
        source === "text" ? now : (old?.lastText ?? 0),
        source === "voice" ? now : (old?.lastVoice ?? 0),
      );
      return { before, xp };
    },
  };
}
