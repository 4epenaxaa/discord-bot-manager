import type { DatabaseSync } from "node:sqlite";

export function migrateVoiceTime(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS voice_time(
 project INTEGER REFERENCES projects(id) ON DELETE CASCADE,
 bot TEXT NOT NULL,guild TEXT NOT NULL,user TEXT NOT NULL,channel TEXT NOT NULL,
 day INTEGER NOT NULL,ms INTEGER NOT NULL,
 PRIMARY KEY(project,bot,guild,user,channel,day))`);
}

const dayMs = 86400000;
type Visit = { id: string; channel: string; from: number; to: number };
export function voiceTime(db: DatabaseSync, key: (string | number)[]) {
  return {
    add(visits: Visit[]) {
      if (!visits.length) return;
      const add = db.prepare(
        "INSERT INTO voice_time(project,bot,guild,user,channel,day,ms) VALUES(?,?,?,?,?,?,?) ON CONFLICT(project,bot,guild,user,channel,day) DO UPDATE SET ms=ms+excluded.ms",
      );
      db.exec("SAVEPOINT voice_batch");
      try {
        for (const { id, channel, from, to } of visits) {
          for (let start = from; start < to; ) {
            const day = Math.floor(start / dayMs);
            const end = Math.min(to, (day + 1) * dayMs);
            add.run(...key, id, channel, day, end - start);
            start = end;
          }
        }
        db.exec("RELEASE voice_batch");
      } catch (e) {
        db.exec("ROLLBACK TO voice_batch; RELEASE voice_batch");
        throw e;
      }
    },
    total(id: string) {
      return Number(
        db
          .prepare(
            "SELECT SUM(ms) AS ms FROM voice_time WHERE project=? AND bot=? AND guild=? AND user=?",
          )
          .get(...key, id)?.ms ?? 0,
      );
    },
    top() {
      return db
        .prepare(
          "SELECT user AS id,SUM(ms) AS total FROM voice_time WHERE project=? AND bot=? AND guild=? GROUP BY user ORDER BY total DESC,user LIMIT 10",
        )
        .all(...key)
        .map((row) => ({ id: String(row.id), ms: Number(row.total) }));
    },
  };
}

type Active = { channel: string; from: number };
// Discord sends mute and other updates even when a member stays in the same channel.
export class VoicePresence {
  private active = new Map<string, Active>();
  private last?: number;
  constructor(private save: (rows: Visit[]) => void) {}
  sample(present: Map<string, string>, now: number, flush = false) {
    // Skip unobserved gaps after sleep, stalls or a system clock change.
    if (
      this.last !== undefined &&
      (now < this.last || now - this.last > 60_000)
    )
      this.active.clear();
    this.last = now;
    const rows: Visit[] = [];
    for (const [id, { channel, from }] of this.active) {
      if (!flush && present.get(id) === channel && now - from < 30_000)
        continue;
      if (now > from) rows.push({ id, channel, from, to: now });
      this.active.delete(id);
    }
    for (const [id, channel] of present)
      if (!this.active.has(id)) this.active.set(id, { channel, from: now });
    if (rows.length) this.save(rows);
  }
  stop(now: number) {
    this.sample(new Map(), now);
  }
}
