import type { DatabaseSync } from "node:sqlite";
import { hour } from "../shared/stats";
export function migrateStats(db: DatabaseSync) {
  if (
    !db
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='activity'",
      )
      .get()
  )
    db.exec(`SAVEPOINT stats_schema;
CREATE TABLE activity(project INTEGER REFERENCES projects(id) ON DELETE CASCADE,bot TEXT,guild TEXT,bucket INTEGER,user TEXT,channel TEXT,messages INTEGER DEFAULT 0,voice INTEGER DEFAULT 0,sessions INTEGER DEFAULT 0,xp INTEGER DEFAULT 0,joins INTEGER DEFAULT 0,leaves INTEGER DEFAULT 0,punishments INTEGER DEFAULT 0,peak INTEGER DEFAULT 0,last INTEGER DEFAULT 0,legacy INTEGER DEFAULT 0,PRIMARY KEY(project,bot,guild,bucket,user,channel,legacy));
CREATE TABLE activity_people(project INTEGER REFERENCES projects(id) ON DELETE CASCADE,bot TEXT,guild TEXT,user TEXT,name TEXT,joined INTEGER,PRIMARY KEY(project,bot,guild,user));
CREATE TABLE activity_seen(project INTEGER REFERENCES projects(id) ON DELETE CASCADE,bot TEXT,guild TEXT,event TEXT,created INTEGER,PRIMARY KEY(project,bot,guild,event));
CREATE INDEX seen_time ON activity_seen(project,bot,guild,created);
INSERT INTO activity(project,bot,guild,bucket,user,channel,voice,legacy) SELECT project,bot,guild,day*24,user,channel,ms,1 FROM voice_time;
RELEASE stats_schema;`);
  db.exec(`CREATE INDEX IF NOT EXISTS activity_user_time ON activity(project,bot,guild,user,bucket);
 CREATE INDEX IF NOT EXISTS activity_channel_time ON activity(project,bot,guild,channel,bucket);`);
}
export type Increment = Partial<
  Record<
    | "messages"
    | "voice"
    | "sessions"
    | "xp"
    | "joins"
    | "leaves"
    | "punishments"
    | "peak",
    number
  >
>;
export type Activity = Required<Increment> & {
  user: string;
  channel: string;
  bucket: number;
  last: number;
  legacy: number;
};
// Statements live only as long as their connection. Bind the scope on each call.
function prepareWrites(db: DatabaseSync) {
  return {
    seen: db.prepare("INSERT OR IGNORE INTO activity_seen VALUES(?,?,?,?,?)"),
    write: db.prepare(
      `INSERT INTO activity VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0) ON CONFLICT(project,bot,guild,bucket,user,channel,legacy) DO UPDATE SET messages=messages+excluded.messages,voice=voice+excluded.voice,sessions=sessions+excluded.sessions,xp=xp+excluded.xp,joins=joins+excluded.joins,leaves=leaves+excluded.leaves,punishments=punishments+excluded.punishments,peak=max(peak,excluded.peak),last=max(last,excluded.last)`,
    ),
    profile: db.prepare(
      "INSERT INTO activity_people VALUES(?,?,?,?,?,?) ON CONFLICT(project,bot,guild,user) DO UPDATE SET name=excluded.name,joined=coalesce(excluded.joined,joined) WHERE name IS NOT excluded.name OR (excluded.joined IS NOT NULL AND joined IS NOT excluded.joined)",
    ),
  };
}
const writes = new WeakMap<DatabaseSync, ReturnType<typeof prepareWrites>>();
export function stats(db: DatabaseSync, key: (string | number)[]) {
  const where = " WHERE project=? AND bot=? AND guild=?";
  function writeRow(
    time: number,
    user: string,
    channel: string,
    n: Increment,
    event?: string,
    name?: string,
    joined?: number | null,
  ) {
    let statements = writes.get(db);
    if (!statements) {
      statements = prepareWrites(db);
      writes.set(db, statements);
    }
    if (event && !statements.seen.run(...key, event, time).changes) return;
    statements.write.run(
      ...key,
      Math.floor(time / hour),
      user,
      channel,
      n.messages ?? 0,
      n.voice ?? 0,
      n.sessions ?? 0,
      n.xp ?? 0,
      n.joins ?? 0,
      n.leaves ?? 0,
      n.punishments ?? 0,
      n.peak ?? 0,
      n.messages || n.voice || n.xp || n.sessions ? time : 0,
    );
    if (name) statements.profile.run(...key, user, name, joined ?? null);
  }
  function add(...args: Parameters<typeof writeRow>) {
    if (!args[4] && !args[5]) return writeRow(...args);
    // The event receipt, counters and display name must commit together.
    db.exec("SAVEPOINT stats_event");
    try {
      writeRow(...args);
      db.exec("RELEASE stats_event");
    } catch (e) {
      db.exec("ROLLBACK TO stats_event; RELEASE stats_event");
      throw e;
    }
  }
  return {
    add,
    visit(user: string, channel: string, from: number, to: number) {
      for (let t = from; t < to; ) {
        const end = Math.min(to, (Math.floor(t / hour) + 1) * hour);
        add(end - 1, user, channel, { voice: end - t });
        t = end;
      }
    },
    *rows(from: number, to: number, user?: string, channel?: string) {
      const query = db.prepare(
        "SELECT bucket,user,channel,messages,voice,sessions,xp,joins,leaves,punishments,peak,last,legacy FROM activity" +
          where +
          " AND bucket>=? AND bucket<?" +
          (user ? " AND user=?" : "") +
          (channel ? " AND channel=?" : "") +
          " ORDER BY bucket,user,channel,legacy",
      );
      // Earlier supported Node versions expose only object rows.
      query.setReturnArrays?.(true);
      const rows = query.iterate(
        ...key,
        from,
        to,
        ...(user ? [user] : []),
        ...(channel ? [channel] : []),
      );
      for (const row of rows) {
        if (!Array.isArray(row)) {
          yield row as Activity;
          continue;
        }
        const [
          bucket,
          user,
          channel,
          messages,
          voice,
          sessions,
          xp,
          joins,
          leaves,
          punishments,
          peak,
          last,
          legacy,
        ] = row;
        yield {
          bucket,
          user,
          channel,
          messages,
          voice,
          sessions,
          xp,
          joins,
          leaves,
          punishments,
          peak,
          last,
          legacy,
        } as Activity;
      }
    },
    profiles(ids: Iterable<string>) {
      const lookup = db.prepare(
        "SELECT name,joined FROM activity_people" + where + " AND user=?",
      );
      const profiles = new Map<
        string,
        { name: string; joined: number | null }
      >();
      for (const id of ids) {
        const row = lookup.get(...key, id);
        if (row)
          profiles.set(id, row as { name: string; joined: number | null });
      }
      return profiles;
    },
    people(user?: string) {
      return db
        .prepare(
          "SELECT user,name,joined FROM activity_people" +
            where +
            (user ? " AND user=?" : ""),
        )
        .all(...key, ...(user ? [user] : [])) as {
        user: string;
        name: string;
        joined: number | null;
      }[];
    },
    prune(now: number) {
      db.prepare("DELETE FROM activity_seen" + where + " AND created<?").run(
        ...key,
        now - 48 * hour,
      );
    },
    reset() {
      db.exec("SAVEPOINT clear_stats");
      try {
        for (const t of ["activity", "activity_people", "activity_seen"])
          db.prepare("DELETE FROM " + t + where).run(...key);
        db.exec("RELEASE clear_stats");
      } catch (e) {
        db.exec("ROLLBACK TO clear_stats; RELEASE clear_stats");
        throw e;
      }
    },
  };
}
