import type { DatabaseSync } from "node:sqlite";
import {
  groups,
  type Filter,
  type Page,
  type Row,
  type Category,
  destinations,
  type Entry,
  type JournalConfig,
} from "../shared/journal";

export function migrateJournal(db: DatabaseSync) {
  db.function("foldText", { deterministic: true }, (s) =>
    String(s).toLowerCase(),
  );
  db.exec(`CREATE TABLE IF NOT EXISTS journal(
 seq INTEGER PRIMARY KEY AUTOINCREMENT,project INTEGER REFERENCES projects(id) ON DELETE CASCADE,
 bot TEXT NOT NULL,guild TEXT NOT NULL,event TEXT NOT NULL,created INTEGER NOT NULL,
 category TEXT NOT NULL,kind TEXT NOT NULL,actor TEXT,target TEXT,channel TEXT,role TEXT,participant TEXT,
 detail TEXT,prior TEXT,current TEXT,bytes INTEGER NOT NULL,file TEXT,media BLOB,
 destination TEXT,delivery INTEGER NOT NULL DEFAULT 0,retry INTEGER DEFAULT 0,
 UNIQUE(project,bot,guild,event));
CREATE TABLE IF NOT EXISTS journal_budget(project INTEGER REFERENCES projects(id) ON DELETE CASCADE,bot TEXT,guild TEXT,total INTEGER NOT NULL,PRIMARY KEY(project,bot,guild));

 CREATE TRIGGER IF NOT EXISTS journal_insert AFTER INSERT ON journal BEGIN
 INSERT INTO journal_budget VALUES(new.project,new.bot,new.guild,new.bytes) ON CONFLICT(project,bot,guild) DO UPDATE SET total=total+new.bytes; END;
 CREATE TRIGGER IF NOT EXISTS journal_delete AFTER DELETE ON journal BEGIN
 UPDATE journal_budget SET total=total-old.bytes WHERE project=old.project AND bot=old.bot AND guild=old.guild; END;
 CREATE TRIGGER IF NOT EXISTS journal_edit AFTER UPDATE OF bytes ON journal BEGIN
 UPDATE journal_budget SET total=total+new.bytes-old.bytes WHERE project=new.project AND bot=new.bot AND guild=new.guild; END;
  CREATE INDEX IF NOT EXISTS journal_order ON journal(project,bot,guild,seq);
 CREATE INDEX IF NOT EXISTS journal_category ON journal(project,bot,guild,category,seq);
 CREATE INDEX IF NOT EXISTS journal_time ON journal(project,bot,guild,created);
 CREATE INDEX IF NOT EXISTS journal_queue ON journal(project,bot,delivery,retry,seq) WHERE delivery>0;`);
  if (
    !db
      .prepare("PRAGMA table_info(journal)")
      .all()
      .some((x) => x.name === "authorName")
  )
    db.exec("ALTER TABLE journal ADD COLUMN authorName TEXT");
}
export function excluded(c: JournalConfig, e: Entry) {
  const blocked = [...c.excludeChannels, ...destinations(c)];
  return (
    !c.enabled ||
    [e.channel, e.origin, e.parent].some((x) => x && blocked.includes(x)) ||
    [e.actor, e.target, e.participant].some(
      (x) => x && c.excludeUsers.includes(x),
    ) ||
    [e.role, ...(e.roles ?? [])].some((x) => x && c.excludeRoles.includes(x))
  );
}
export function journal(db: DatabaseSync, key: (number | string)[]) {
  const where = " WHERE project=? AND bot=? AND guild=?";
  function rows(f: Filter, limit: number) {
    let clause = where;
    const params = [...key];
    function match(sql: string, ...values: (string | number)[]) {
      clause += " AND " + sql;
      params.push(...values);
    }
    for (const k of ["category", "actor", "channel", "role"] as const)
      if (f[k]) match(k + "=?", f[k]!);
    if (f.user)
      match("(target=? OR participant=? OR actor=?)", f.user, f.user, f.user);
    if (f.kind) match("instr(foldText(kind),?)>0", f.kind.toLowerCase());
    if (f.from) match("created>=?", f.from);
    if (f.to) match("created<=?", f.to);
    if (f.before) match("seq<?", f.before);
    if (f.text)
      match(
        "instr(foldText(kind||' '||coalesce(authorName,'')||' '||detail||' '||coalesce(prior,'')||' '||coalesce(current,'')||' '||event||' '||coalesce(actor,'')||' '||coalesce(target,'')||' '||coalesce(participant,'')||' '||coalesce(channel,'')||' '||coalesce(role,'')||' '||seq),?)>0",
        f.text.toLowerCase(),
      );
    return db
      .prepare(
        "SELECT seq,event,created,category,kind,actor,target,channel,role,participant,authorName,detail,prior AS before,current AS after,file,coalesce(length(media),0) AS size,delivery FROM journal" +
          clause +
          " ORDER BY seq DESC LIMIT ?",
      )
      .all(...params, limit) as unknown as Row[];
  }
  function trim(c: JournalConfig) {
    const cap = c.maxMB * 1048576;
    const total = Number(
      db.prepare("SELECT total FROM journal_budget" + where).get(...key)
        ?.total ?? 0,
    );
    if (total <= cap) return;
    const excess = total - cap;
    const cutoff = db
      .prepare(
        "SELECT seq FROM (SELECT seq,SUM(bytes) OVER(ORDER BY seq) AS removed FROM journal" +
          where +
          ") WHERE removed>=? LIMIT 1",
      )
      .get(...key, excess);
    if (cutoff)
      db.prepare("DELETE FROM journal" + where + " AND seq<=?").run(
        ...key,
        cutoff.seq,
      );
  }
  return {
    recentEvents() {
      return db
        .prepare(
          "SELECT seq,category,kind,created,authorName FROM journal" +
            where +
            " ORDER BY seq DESC LIMIT 4",
        )
        .all(...key) as unknown as import("../shared/journal").RecentEvent[];
    },
    missing(seq: number) {
      return db
        .prepare(
          "SELECT event,target,channel FROM journal" +
            where +
            " AND seq=? AND category='messages' AND event LIKE 'msg:%' AND coalesce(current,'')=''",
        )
        .get(...key, seq) as
        | { event: string; target: string; channel: string }
        | undefined;
    },
    restore(
      c: JournalConfig,
      seq: number,
      event: string,
      name: string | undefined,
      content: string,
    ) {
      const text = content.slice(0, 4000);
      const updated = db
        .prepare(
          "UPDATE journal SET current=?,authorName=coalesce(authorName,?),bytes=bytes+?" +
            where +
            " AND seq=? AND event=? AND coalesce(current,'')=''",
        )
        .run(
          text,
          name ?? null,
          Buffer.byteLength(JSON.stringify([name, text])),
          ...key,
          seq,
          event,
        ).changes;
      if (updated) trim(c);
      return !!updated;
    },
    previous(id: string) {
      if (!/^\d{1,22}$/.test(id)) return;
      return db
        .prepare(
          "SELECT target,authorName,current AS text FROM journal" +
            where +
            " AND (event=? OR event GLOB ?) AND current IS NOT NULL ORDER BY seq DESC LIMIT 1",
        )
        .get(...key, "msg:" + id, "edit:" + id + ":*") as
        | { target: string; authorName?: string; text: string }
        | undefined;
    },
    cleanup(c: JournalConfig, now = Date.now()) {
      for (const category of groups) {
        const days = c.perGroup[category] ?? c.days;
        if (days)
          db.prepare(
            "DELETE FROM journal" + where + " AND category=? AND created<?",
          ).run(...key, category, now - days * 86400000);
      }
      trim(c);
    },
    clear(category?: Category) {
      if (category && !groups.includes(category))
        throw Error("Неизвестная категория");
      return db
        .prepare(
          "DELETE FROM journal" + where + " AND (? IS NULL OR category=?)",
        )
        .run(...key, category ?? null, category ?? null).changes;
    },
    file(seq: number) {
      return db
        .prepare("SELECT media FROM journal" + where + " AND seq=?")
        .get(...key, seq)?.media as Uint8Array | undefined;
    },
    saveFile(c: JournalConfig, event: string, name: string, data: Uint8Array) {
      if (
        !c.enabled ||
        !c.files ||
        data.length > Math.min(c.maxMB, 8) * 1048576
      )
        return;
      db.prepare(
        "UPDATE journal SET file=?,media=?,bytes=bytes+?" +
          where +
          " AND event=? AND media IS NULL",
      ).run(name, data, data.length, ...key, event);
      trim(c);
    },
    rows,
    page(f: Filter): Page {
      const list = rows(f, 26),
        counts: Page["counts"] = {};
      let bytes = 0,
        pending = 0,
        failed = 0;
      for (const row of db
        .prepare(
          "SELECT category,count(*) n,sum(bytes) b,sum(delivery>0) p,sum(delivery<0) f FROM journal" +
            where +
            " GROUP BY category",
        )
        .all(...key)) {
        counts[row.category as Category] = Number(row.n);
        bytes += Number(row.b);
        pending += Number(row.p);
        failed += Number(row.f);
      }
      const database = Number(
        db
          .prepare(
            "SELECT page_size*page_count AS bytes FROM pragma_page_size,pragma_page_count",
          )
          .get()?.bytes,
      );
      return {
        counts,
        bytes,
        database,
        pending,
        failed,
        more: list.length > 25,
        rows: list.slice(0, 25),
      };
    },
    setDelivery(seq: number, delivery: number, retry = 0) {
      db.prepare(
        "UPDATE journal SET delivery=?,retry=?" +
          where +
          " AND seq=? AND delivery>0",
      ).run(delivery, retry, ...key, seq);
    },
    cancelPending() {
      db.prepare(
        "UPDATE journal SET delivery=0" + where + " AND delivery>0",
      ).run(...key);
    },
    add(
      c: JournalConfig,
      e: Entry,
      route = e.event.startsWith("msg:") ? undefined : c.routes[e.category],
    ) {
      if (excluded(c, e)) return false;
      const days = c.perGroup[e.category] ?? c.days;
      if (days && e.created < Date.now() - days * 86400000) return false;
      const detail = e.detail?.slice(0, 6000) ?? "";
      const before = c.text ? e.before?.slice(0, 4000) : undefined;
      const after = c.text ? e.after?.slice(0, 4000) : undefined;
      const fields = [
        e.event,
        e.created,
        e.category,
        e.kind,
        e.actor ?? null,
        e.target ?? null,
        e.channel ?? null,
        e.role ?? null,
        e.participant ?? null,
        e.authorName ?? null,
        detail,
        before ?? null,
        after ?? null,
      ];
      const added =
        db
          .prepare(
            "INSERT INTO journal(project,bot,guild,event,created,category,kind,actor,target,channel,role,participant,authorName,detail,prior,current,bytes,destination,delivery) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING",
          )
          .run(
            ...key,
            ...fields,
            Buffer.byteLength(JSON.stringify(fields)) + 96,
            route || null,
            route ? 1 : 0,
          ).changes === 1;
      if (added) trim(c);
      return added;
    },
  };
}
