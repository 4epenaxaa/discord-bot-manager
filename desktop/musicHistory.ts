import { createHash, randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { Song, Play } from "../shared/music";
export function migratePlays(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS music_plays(project INTEGER REFERENCES projects(id) ON DELETE CASCADE,bot TEXT,guild TEXT,event TEXT PRIMARY KEY,track TEXT,title TEXT,url TEXT,played INTEGER,ms INTEGER);
 CREATE INDEX IF NOT EXISTS music_recent ON music_plays(project,bot,guild,played DESC);
 CREATE INDEX IF NOT EXISTS music_track ON music_plays(project,bot,guild,track);`);
}
export function plays(db: DatabaseSync, key: readonly (string | number)[]) {
  const scope = " WHERE project=? AND bot=? AND guild=?";
  function add(song: Song, ms: number, url?: string) {
    if (ms <= 0) return;
    const hash = createHash("sha256")
      .update(url || song.title)
      .digest("hex");
    db.prepare("INSERT INTO music_plays VALUES(?,?,?,?,?,?,?,?,?)").run(
      ...key,
      randomUUID(),
      hash,
      song.title,
      url ?? null,
      Date.now(),
      ms,
    );
  }
  function summary() {
    const select =
      "SELECT event,title,played,ms,url IS NOT NULL AS replay,count(*) OVER(PARTITION BY track) AS count FROM music_plays";
    const recent = db
      .prepare(select + scope + " ORDER BY played DESC,rowid DESC LIMIT 20")
      .all(...key) as Play[];
    const best = db
      .prepare(
        "SELECT event,title,max(played) AS played,sum(ms) AS ms,url IS NOT NULL AS replay,count(*) AS count FROM music_plays" +
          scope +
          " GROUP BY track ORDER BY count DESC,ms DESC LIMIT 10",
      )
      .all(...key) as Play[];
    const total = Number(
      db.prepare("SELECT SUM(ms) AS ms FROM music_plays" + scope).get(...key)
        ?.ms ?? 0,
    );
    return { recent, best, total };
  }
  function source(event: string) {
    const url = db
      .prepare("SELECT url FROM music_plays" + scope + " AND event=?")
      .get(...key, event)?.url;
    if (typeof url !== "string")
      throw Error("Для этого трека нет постоянной ссылки.");
    return url;
  }
  return { add, summary, source };
}
