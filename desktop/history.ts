import { usage, migrateUsage } from "./usage";
import { people, migratePeople } from "./peopleStore";
import { migrateStats, stats } from "./stats";
import { included } from "../shared/stats";
import { migrateStudio, studio } from "./studioStore";
import { migrateJournal, journal } from "./journal";
import { caseLabels } from "../shared/moderation";
const caseActions = Object.keys(caseLabels);
import { voiceTime, migrateVoiceTime } from "./voiceTime";
import { Publications } from "./publications";
import { initialRank } from "../shared/ranking";
import { scores, migrateScores } from "./scores";
import { emptyCommunity, defaults, type Modules } from "../shared/modules";
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { AuditEntry, Policy } from "../shared/bot";
export class History {
  private readonly readModules: ReturnType<DatabaseSync["prepare"]>;
  readonly publications: Publications;
  constructor(private db: DatabaseSync) {
    this.publications = new Publications(db);
    db.exec(
      "CREATE TABLE IF NOT EXISTS mod_state(project INTEGER REFERENCES projects(id) ON DELETE CASCADE,bot TEXT,guild TEXT,id TEXT,value TEXT,PRIMARY KEY(project,bot,guild,id))",
    );
    migratePeople(db);
    migrateUsage(db);
    migrateJournal(db);
    migrateStudio(db);
    migrateScores(db);
    migrateVoiceTime(db);
    migrateStats(db);
    db.exec(`CREATE TABLE IF NOT EXISTS rank_images(project INTEGER REFERENCES projects(id) ON DELETE CASCADE,bot TEXT,guild TEXT,data TEXT,PRIMARY KEY(project,bot,guild));CREATE TABLE IF NOT EXISTS return_members(project INTEGER REFERENCES projects(id) ON DELETE CASCADE,bot TEXT,guild TEXT,user TEXT,data TEXT,PRIMARY KEY(project,bot,guild,user));CREATE TABLE IF NOT EXISTS modules(project INTEGER REFERENCES projects(id) ON DELETE CASCADE,bot TEXT,guild TEXT,data TEXT NOT NULL,PRIMARY KEY(project,bot,guild));CREATE TABLE IF NOT EXISTS policies(
 project INTEGER REFERENCES projects(id) ON DELETE CASCADE,bot TEXT,guild TEXT,enabled INTEGER,auto INTEGER,days INTEGER,PRIMARY KEY(project,bot,guild));
CREATE TABLE IF NOT EXISTS cases_log(
 project INTEGER REFERENCES projects(id) ON DELETE CASCADE,bot TEXT,guild TEXT,event TEXT PRIMARY KEY,action TEXT,actor TEXT,target TEXT,reason TEXT,created INTEGER,expires INTEGER);
CREATE INDEX IF NOT EXISTS cases_by_member ON cases_log(project,bot,guild,target,created); CREATE INDEX IF NOT EXISTS by_guild ON cases_log(project,bot,guild,created);`);
    if (
      !db
        .prepare("PRAGMA table_info(policies)")
        .all()
        .some((column) => column.name === "audit")
    )
      db.exec(
        "ALTER TABLE policies ADD COLUMN audit INTEGER NOT NULL DEFAULT 0",
      );
    this.readModules = db.prepare(
      "SELECT data FROM modules WHERE project=? AND bot=? AND guild=?",
    );
  }
  scope(project: number, bot: string, guild: string) {
    const db = this.db;
    const key = [project, bot, guild];
    const readModules = this.readModules;
    function modules(): Modules {
      const row = readModules.get(...key);
      const stored = row ? JSON.parse(String(row.data)) : {};
      // Older profiles only have an additive step. Keep XP and other settings.
      const { step: _legacy, ...ranking } = stored.ranking ?? {};
      return {
        rules: defaults,
        community: emptyCommunity,
        ...stored,
        ranking: { ...initialRank, ...ranking },
      };
    }
    function policy(): Policy {
      const row = db
        .prepare(
          "SELECT enabled,auto,days,audit FROM policies WHERE project=? AND bot=? AND guild=?",
        )
        .get(...key);
      return {
        ...modules().moderation,
        enabled: !!row?.enabled,
        audit: !!row?.audit,
        auto: !!row?.auto,
        days: Number(row?.days ?? 90),
      };
    }
    function record(
      entry: AuditEntry,
      context: { channel?: string; roles?: string[]; parent?: string } = {},
    ) {
      const { event, action, actor, target, reason, created, expires } = entry;
      const inserted =
        db
          .prepare(
            "INSERT INTO cases_log VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(event) DO NOTHING",
          )
          .run(
            ...key,
            event,
            action,
            actor,
            target,
            reason,
            created,
            expires ?? null,
          ).changes === 1;
      if (
        inserted &&
        ["warn", "unwarn", "clearwarns", "raid", "filter"].includes(action)
      ) {
        const config = modules().journal;
        if (config?.enabled)
          journal(db, key).add(config, {
            ...context,
            category: "moderation",
            event: "case:" + event,
            created,
            actor,
            target,
            kind:
              caseLabels[action] ??
              (action === "raid" ? "Антирейд" : "Автомодерация"),
            detail: reason,
          });
      }
      if (
        inserted &&
        [
          "warn",
          "timeout",
          "kick",
          "ban",
          "auto",
          "filterWarn",
          "filterTimeout",
        ].includes(action)
      ) {
        const c = modules().stats;
        if (
          c &&
          included(c, target, context.channel, context.roles, context.parent)
        )
          stats(db, key).add(
            created,
            target,
            context.channel ?? "",
            { punishments: 1 },
            "case:" + event,
          );
      }
      return inserted;
    }
    function prune(days: number) {
      db.prepare(
        "DELETE FROM cases_log WHERE project=? AND bot=? AND guild=? AND expires IS NULL AND created<?",
      ).run(...key, Date.now() - days * 86400000);
    }
    function activeSince() {
      const p = policy();
      return Date.now() - (p.ttl || p.days) * 86400000;
    }
    function warningsFor(target: string) {
      return db
        .prepare(
          "SELECT * FROM cases_log WHERE project=? AND bot=? AND guild=? AND target=? AND action='warn' AND created>=? ORDER BY created DESC",
        )
        .all(...key, target, activeSince()) as AuditEntry[];
    }
    return {
      counts(target: string) {
        const row = db
          .prepare(
            "SELECT count(CASE WHEN action IN ('timeout','auto','textmute','voicemute') THEN 1 END) AS mutes,count(CASE WHEN action='ban' THEN 1 END) AS bans FROM cases_log WHERE project=? AND bot=? AND guild=? AND target=?",
          )
          .get(...key, target);
        return { mutes: Number(row?.mutes), bans: Number(row?.bans) };
      },
      warningsFor,
      warnings(target: string) {
        return Number(
          db
            .prepare(
              "SELECT count(*) AS n FROM cases_log WHERE project=? AND bot=? AND guild=? AND target=? AND action='warn' AND created>=?",
            )
            .get(...key, target, activeSince())?.n,
        );
      },
      revoke(target: string, event?: string) {
        return Number(
          db
            .prepare(
              "UPDATE cases_log SET action='revoked' WHERE project=? AND bot=? AND guild=? AND target=? AND action='warn' AND created>=? AND (? IS NULL OR event=?)",
            )
            .run(...key, target, activeSince(), event ?? null, event ?? null)
            .changes,
        );
      },
      cancelBans(target: string) {
        db.prepare(
          "UPDATE cases_log SET expires=NULL WHERE project=? AND bot=? AND guild=? AND target=? AND action IN ('pending','ban')",
        ).run(...key, target);
      },
      punishments(target: string) {
        return db
          .prepare(
            "SELECT event,action,created,reason FROM cases_log WHERE project=? AND bot=? AND guild=? AND target=? AND action IN (" +
              caseActions.map(() => "?").join(",") +
              ") ORDER BY created DESC,rowid DESC LIMIT 10",
          )
          .all(...key, target, ...caseActions) as Pick<
          AuditEntry,
          "event" | "action" | "created" | "reason"
        >[];
      },
      cases(target: string) {
        return db
          .prepare(
            "SELECT * FROM cases_log WHERE project=? AND bot=? AND guild=? AND target=? ORDER BY created DESC LIMIT 100",
          )
          .all(...key, target) as AuditEntry[];
      },
      state(id: string, value?: string | null) {
        if (value === null)
          db.prepare(
            "DELETE FROM mod_state WHERE project=? AND bot=? AND guild=? AND id=?",
          ).run(...key, id);
        else if (value !== undefined)
          db.prepare("INSERT OR REPLACE INTO mod_state VALUES(?,?,?,?,?)").run(
            ...key,
            id,
            value,
          );
        return db
          .prepare(
            "SELECT value FROM mod_state WHERE project=? AND bot=? AND guild=? AND id=?",
          )
          .get(...key, id)?.value as string | undefined;
      },
      get people() {
        return people(db, key);
      },
      get usage() {
        return usage(db, key);
      },
      get studio() {
        return studio(db, key);
      },
      get journal() {
        return journal(db, key);
      },
      get stats() {
        return stats(db, key);
      },
      get voiceTime() {
        return voiceTime(db, key);
      },
      get scores() {
        return scores(db, key);
      },
      hasPhoto() {
        return !!db
          .prepare(
            "SELECT 1 FROM rank_images WHERE project=? AND bot=? AND guild=?",
          )
          .get(...key);
      },
      photo(value?: string): string | undefined {
        if (value === undefined)
          return db
            .prepare(
              "SELECT data FROM rank_images WHERE project=? AND bot=? AND guild=?",
            )
            .get(...key)?.data as string | undefined;
        if (value)
          db.prepare("INSERT OR REPLACE INTO rank_images VALUES(?,?,?,?)").run(
            ...key,
            value,
          );
        else
          db.prepare(
            "DELETE FROM rank_images WHERE project=? AND bot=? AND guild=?",
          ).run(...key);
      },
      remember(user: string, roles: string[], nick: string | null) {
        db.prepare(
          "INSERT OR REPLACE INTO return_members VALUES(?,?,?,?,?)",
        ).run(...key, user, JSON.stringify({ roles, nick }));
      },
      previous(
        user: string,
      ): { roles: string[]; nick: string | null } | undefined {
        const row = db
          .prepare(
            "SELECT data FROM return_members WHERE project=? AND bot=? AND guild=? AND user=?",
          )
          .get(...key, user);
        return row ? JSON.parse(String(row.data)) : undefined;
      },
      forgetMember(user: string) {
        db.prepare(
          "DELETE FROM return_members WHERE project=? AND bot=? AND guild=? AND user=?",
        ).run(...key, user);
      },
      modules,
      saveModules(config: Modules, reason: string) {
        if (!config.community.restore && !config.community.restoreNick)
          db.prepare(
            "DELETE FROM return_members WHERE project=? AND bot=? AND guild=?",
          ).run(...key);
        db.prepare("INSERT OR REPLACE INTO modules VALUES(?,?,?,?)").run(
          ...key,
          JSON.stringify(config),
        );
        record({
          action: "settings",
          event: randomUUID(),
          actor: "Приложение",
          target: guild,
          reason,
          created: Date.now(),
        });
      },
      policy,
      record,
      configure(next: Policy) {
        if (
          ![7, 30, 90, 365].includes(next.days) ||
          typeof next.enabled !== "boolean" ||
          typeof next.auto !== "boolean"
        )
          throw Error("Проверьте параметры модерации");
        db.prepare(
          "INSERT OR REPLACE INTO policies(project,bot,guild,enabled,auto,days,audit) VALUES(?,?,?,?,?,?,?)",
        ).run(
          ...key,
          +next.enabled,
          +next.auto,
          next.days,
          Number(next.audit === true),
        );
        const { enabled, auto, days, audit, ...moderation } = next;
        db.prepare("INSERT OR REPLACE INTO modules VALUES(?,?,?,?)").run(
          ...key,
          JSON.stringify({ ...this.modules(), moderation }),
        );
        prune(next.days);
      },
      recent() {
        return db
          .prepare(
            "SELECT event,action,actor,target,reason,created,expires FROM cases_log WHERE project=? AND bot=? AND guild=? ORDER BY created DESC LIMIT 100",
          )
          .all(...key) as AuditEntry[];
      },
      due() {
        prune(policy().days);
        return db
          .prepare(
            "SELECT event,target FROM cases_log WHERE project=? AND bot=? AND guild=? AND expires<=?",
          )
          .all(...key, Date.now()) as { event: string; target: string }[];
      },
      confirmBan(event: string) {
        db.prepare(
          "UPDATE cases_log SET action='ban' WHERE project=? AND bot=? AND guild=? AND event=?",
        ).run(...key, event);
      },
      finish(event: string) {
        db.prepare(
          "UPDATE cases_log SET expires=NULL WHERE project=? AND bot=? AND guild=? AND event=?",
        ).run(...key, event);
      },
    };
  }
  nextEntry(project: number, bot: string) {
    return this.db
      .prepare(
        "SELECT seq,guild,event,created,category,kind,actor,target,channel,role,authorName,detail,prior AS before,current AS after,destination,delivery FROM journal WHERE project=? AND bot=? AND delivery>0 AND retry<=? ORDER BY (category='security') DESC,seq LIMIT 1",
      )
      .get(project, bot, Date.now());
  }
  configs(project: number, bot: string): Modules[] {
    return this.db
      .prepare("SELECT guild FROM modules WHERE project=? AND bot=?")
      .all(project, bot)
      .map((row) => this.scope(project, bot, String(row.guild)).modules());
  }
  pending(project: number) {
    return !!this.db
      .prepare(
        "SELECT 1 FROM cases_log WHERE project=? AND expires IS NOT NULL LIMIT 1",
      )
      .get(project);
  }
}
export type Scope = ReturnType<History["scope"]>;
