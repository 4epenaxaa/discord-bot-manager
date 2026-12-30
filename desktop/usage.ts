import type { DatabaseSync } from "node:sqlite";
export function migrateUsage(db: DatabaseSync) {
  db.exec(
    `CREATE TABLE IF NOT EXISTS command_log(project INTEGER REFERENCES projects(id) ON DELETE CASCADE,bot TEXT,guild TEXT,event TEXT,cmd TEXT,user TEXT,channel TEXT,at INTEGER,result TEXT,reason TEXT,ms INTEGER,PRIMARY KEY(project,bot,guild,event));CREATE INDEX IF NOT EXISTS calls_time ON command_log(project,bot,guild,at);`,
  );
}
export function usage(db: DatabaseSync, k: (string | number)[]) {
  const where = " WHERE project=? AND bot=? AND guild=? ";
  return {
    start(id: string, cmd: string, user: string, ch: string, now: number) {
      return !!db
        .prepare(
          "INSERT OR IGNORE INTO command_log VALUES(?,?,?,?,?,?,?,?,'running','',0)",
        )
        .run(...k, id, cmd, user, ch, now).changes;
    },
    finish(id: string, result: string, reason: string, now: number) {
      db.prepare(
        "UPDATE command_log SET result=?,reason=?,ms=max(0,?-at)" +
          where +
          "AND event=?",
      ).run(result, reason, now, ...k, id);
    },
    lastMod(user: string, since: number) {
      return db
        .prepare(
          "SELECT max(at) at FROM command_log" +
            where +
            "AND user=? AND cmd LIKE 'mod %' AND at>? AND result IN ('running','ok','error')",
        )
        .get(...k, user, since)?.at as number | null;
    },
    recent(since: number, cmd: string) {
      return db
        .prepare(
          "SELECT at,user,channel FROM command_log" +
            where +
            "AND cmd=? AND at>=? AND result IN ('running','ok','error') ORDER BY at DESC",
        )
        .all(...k, cmd, since) as {
        at: number;
        user: string;
        channel: string;
      }[];
    },
    report(since: number) {
      const filter = where + "AND at>=?";
      return {
        rows: db
          .prepare(
            "SELECT cmd,user,channel,at,result,reason,ms FROM command_log" +
              filter +
              " ORDER BY at DESC LIMIT 200",
          )
          .all(...k, since),
        totals: db
          .prepare(
            "SELECT result,count(*) n FROM command_log" +
              filter +
              " GROUP BY result",
          )
          .all(...k, since),
        days: db
          .prepare(
            "SELECT date(at/1000,'unixepoch') day,count(*) n FROM command_log" +
              filter +
              " GROUP BY day ORDER BY day",
          )
          .all(...k, since),
        top: ["cmd", "user"].map((col) =>
          db
            .prepare(
              "SELECT " +
                col +
                " name,count(*) n FROM command_log" +
                filter +
                " GROUP BY " +
                col +
                " ORDER BY n DESC LIMIT 10",
            )
            .all(...k, since),
        ),
      };
    },
    prune(now: number) {
      db.prepare("DELETE FROM command_log" + where + "AND at<?").run(
        ...k,
        now - 30 * 86400000,
      );
    },
  };
}
