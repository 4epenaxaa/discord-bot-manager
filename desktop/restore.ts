import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  groups,
  selection,
  type Summary,
  type Options,
} from "../shared/backup";
import {
  tables,
  section,
  checkDb,
  type Archive,
  type Row,
} from "./backupFormat";
import { pick } from "./backupData";
export function apply(
  db: DatabaseSync,
  a: Archive,
  o: Options,
  commit = false,
  secrets = new Map<string, string>(),
) {
  const chosen = selection(o.groups).filter((g) => a.groups.includes(g));
  if (
    !chosen.length ||
    !["new", "merge", "replace"].includes(o.mode) ||
    !["keep", "take", "skip"].includes(o.conflict)
  )
    throw Error("Проверьте режим и выбранные разделы.");
  const projects = a.rows.projects.filter(
    (p) => !o.project || o.project === p.id,
  );
  if (!projects.length && (o.project || !a.all))
    throw Error("Нет выбранного профиля.");
  const s: Summary = {
    version: a.version,
    at: a.at,
    groups: a.groups,
    projects: a.rows.projects.map((p) => ({
      id: Number(p.id),
      name: String(p.name),
    })),
    counts: {},
    tokens: !!a.tokens,
    add: 0,
    replace: 0,
    skip: 0,
    remove: 0,
    ticket: "",
  };
  const replace = o.mode === "replace",
    take = replace || o.conflict === "take",
    full = replace && a.all && !o.project && chosen.length === groups.length;
  const local = db.prepare("SELECT * FROM bots").all();
  // Trust only endpoints already checked on this machine for the same bot.
  const trusted = full
    ? db
        .prepare(
          "SELECT bots.id AS bot, vps.data FROM vps JOIN bots ON bots.project=vps.project",
        )
        .all()
    : [];
  const ids = new Map<Row["id"], number>(),
    guilds = new Set(),
    users = new Set();
  const other = groups.filter((g) => !chosen.includes(g));
  const jobs = new Set();
  const jobIds = new Map<Row["id"], string>(),
    feedIds = new Map<Row["id"], string>();
  // Global identifiers must not join copied jobs or media to the original profile.
  function fresh(map: typeof jobIds, id: Row["id"]) {
    if (!map.has(id)) map.set(id, randomUUID());
    return map.get(id)!;
  }
  db.exec("BEGIN IMMEDIATE");
  try {
    if (full) {
      for (const t of Object.keys(tables))
        if (!["preferences", "projects"].includes(t))
          s.remove += Number(
            db.prepare("SELECT COUNT(*) AS n FROM " + t).get()?.n,
          );
      db.exec("UPDATE preferences SET selected=NULL; DELETE FROM bots");
      s.remove += Number(db.prepare("DELETE FROM projects").run().changes);
      db.exec("DELETE FROM post_media;DELETE FROM twitch_settings");
    }
    for (const p of projects) {
      const bot = a.rows.bots.find((b) => b.project === p.id);
      let name = String(p.name);
      if (o.mode === "new") {
        const base = (o.name.trim() || name).slice(0, 36);
        name = base;
        let n = 1;
        while (db.prepare("SELECT id FROM projects WHERE name=?").get(name))
          name = base + " " + ++n;
      }
      const match =
        o.mode !== "new" &&
        bot &&
        db.prepare("SELECT project FROM bots WHERE id=?").get(bot.id);
      let id = Number(
        match
          ? match.project
          : db.prepare("SELECT id FROM projects WHERE name=?").get(name)?.id,
      );
      if (!id) {
        id = Number(
          db.prepare("INSERT INTO projects(name) VALUES(?)").run(name)
            .lastInsertRowid,
        );
        s.add++;
      } else if (
        bot &&
        db
          .prepare("SELECT id FROM bots WHERE project=? AND id<>?")
          .get(id, bot.id)
      )
        throw Error("Имя занято другим ботом. Выберите новый профиль.");
      if ([...ids.values()].includes(id)) throw Error("Конфликт профилей.");
      ids.set(p.id, id);
      if (replace && !full) {
        for (const [t, g] of Object.entries(tables)) {
          if (
            [
              "projects",
              "bots",
              "vps",
              "preferences",
              "post_media",
              "twitch_settings",
            ].includes(t)
          )
            continue;
          if (t === "modules" || t === "studio" || t === "mod_state") {
            for (const r of db
              .prepare("SELECT rowid AS rid,* FROM " + t + " WHERE project=?")
              .all(id) as Row[]) {
              if (t === "modules") {
                const rest = pick(r.data, other);
                if (Object.keys(rest).length) {
                  db.prepare("UPDATE modules SET data=? WHERE rowid=?").run(
                    JSON.stringify(rest),
                    r.rid,
                  );
                  continue;
                }
              } else if (!chosen.includes(section(t, r))) continue;
              db.prepare("DELETE FROM " + t + " WHERE rowid=?").run(r.rid);
              s.remove++;
            }
          } else if (chosen.includes(g))
            s.remove += Number(
              db.prepare("DELETE FROM " + t + " WHERE project=?").run(id)
                .changes,
            );
        }
      }
    }
    for (const t of Object.keys(tables)) {
      if (t === "vps") {
        // Partial restores keep local connections. Full restores remap by bot ID.
        for (const row of trusted)
          db.prepare(
            "INSERT INTO vps(project,data) SELECT project,? FROM bots WHERE id=?",
          ).run(row.data, row.bot);
        continue;
      }
      if (t === "projects") continue;
      const columns = db.prepare("PRAGMA table_info(" + t + ")").all();
      const keys =
        t === "journal"
          ? ["project", "bot", "guild", "event"]
          : columns.filter((c) => c.pk).map((c) => String(c.name));
      const names = columns
        .map((c) => String(c.name))
        .filter((k) => t !== "journal" || k !== "seq");
      const where = keys.map((k) => k + "=?").join(" AND ");
      const find = db.prepare("SELECT * FROM " + t + " WHERE " + where);
      const insert = db.prepare(
        "INSERT INTO " +
          t +
          "(" +
          names.join(",") +
          ") VALUES(" +
          names.map(() => "?").join(",") +
          ")",
      );
      const update = db.prepare(
        "UPDATE " +
          t +
          " SET " +
          names.map((k) => k + "=?").join(",") +
          " WHERE " +
          where,
      );
      for (const src of a.rows[t]) {
        const r = { ...src };
        if (o.mode === "new") {
          if (t === "cases_log" || t === "music_plays") r.event = randomUUID();
          if (t === "publications") r.id = fresh(jobIds, r.id);
          if (t === "post_media" || (t === "feed_seen" && r.job))
            r.job = fresh(jobIds, r.job);
          if (t === "feeds") r.id = fresh(feedIds, r.id);
          if (t === "feed_seen") r.feed = fresh(feedIds, r.feed);
        }
        if (t === "preferences" || t === "twitch_settings") {
          if (o.project || !a.all || o.mode === "new") continue;
          if (t === "preferences") r.selected = ids.get(r.selected) ?? null;
        } else if (t === "post_media") {
          if (!jobs.has(r.job)) continue;
        } else {
          const id = ids.get(r.project);
          if (!id) continue;
          r.project = id;
        }
        if (t !== "modules" && t !== "bots" && !chosen.includes(section(t, r)))
          continue;
        if (r.guild) guilds.add(r.guild);
        if (t === "scores" || t === "activity_people")
          users.add(r.user ?? r.id);
        s.counts[t] = (s.counts[t] || 0) + 1;
        if (t === "people" && r.kind === "lease")
          s.counts.leases = (s.counts.leases || 0) + 1;
        if (t === "bots") {
          if (
            db
              .prepare("SELECT id FROM bots WHERE id=? AND project<>?")
              .get(r.id, r.project)
          ) {
            s.skip++;
            continue;
          }
          r.secret =
            secrets.get(String(r.id)) ??
            String(local.find((b) => b.id === r.id)?.secret ?? "");
        }
        if (names.some((k) => !Object.hasOwn(r, k)))
          throw Error("Неполная запись " + t);
        const args = keys.map((k) => r[k]),
          old = find.get(...args);
        if (old && old.project !== r.project) {
          s.skip++;
          continue;
        }
        if (t === "modules") {
          if (old && o.mode === "merge" && o.conflict === "skip") {
            s.skip++;
            continue;
          }
          const incoming = pick(r.data, chosen);
          if (!Object.keys(incoming).length) continue;
          const previous = old ? JSON.parse(String(old.data)) : {};
          r.data = JSON.stringify(
            take ? { ...previous, ...incoming } : { ...incoming, ...previous },
          );
        } else if (old && !take) {
          s.skip++;
          continue;
        }
        if (t === "publications") jobs.add(r.id);

        const values = names.map((k) => r[k]);
        if (old) {
          update.run(...values, ...args);
          s.replace++;
        } else {
          insert.run(...values);
          s.add++;
        }
      }
    }
    db.exec(
      "UPDATE preferences SET selected=(SELECT MIN(id) FROM projects) WHERE selected IS NULL",
    );
    checkDb(db);
    s.counts.guilds = guilds.size;
    s.counts.users = users.size;
    db.exec(commit ? "COMMIT" : "ROLLBACK");
    return s;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
