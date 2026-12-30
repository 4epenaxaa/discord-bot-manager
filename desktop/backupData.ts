import type { DatabaseSync } from "node:sqlite";
import { groups, version, selection, type Group } from "../shared/backup";
import {
  tables,
  section,
  moduleGroups,
  type Archive,
  type Row,
} from "./backupFormat";
export function pick(data: Row["data"], chosen: Group[]) {
  return Object.fromEntries(
    Object.entries(JSON.parse(String(data))).filter(([key]) =>
      chosen.includes(
        Object.hasOwn(moduleGroups, key) ? moduleGroups[key] : "profiles",
      ),
    ),
  );
}
export function capture(db: DatabaseSync, chosen = groups, project = 0) {
  const a: Archive = {
    format: 1,
    version,
    at: Date.now(),
    groups: selection(chosen),
    all: !project,
    rows: {},
  };
  db.exec("BEGIN");
  try {
    const jobs = new Set<Row["id"]>();
    for (const table of Object.keys(tables)) {
      const rows: Row[] = (a.rows[table] = []);
      if (
        table === "vps" ||
        !db
          .prepare(
            "SELECT name FROM sqlite_master WHERE type='table' AND name=?",
          )
          .get(table)
      )
        continue;
      if (project && ["preferences", "twitch_settings"].includes(table))
        continue;
      for (const row of db
        .prepare(
          table === "bots"
            ? "SELECT project,id,name,avatar FROM bots"
            : "SELECT * FROM " + table,
        )
        .iterate() as Iterable<Row>) {
        if (
          project &&
          (table === "projects"
            ? row.id !== project
            : table === "post_media"
              ? !jobs.has(row.job)
              : row.project !== project)
        )
          continue;
        if (table === "modules") {
          const data = pick(row.data, chosen);
          if (!Object.keys(data).length) continue;
          row.data = JSON.stringify(data);
        } else if (
          table !== "bots" &&
          table !== "projects" &&
          !chosen.includes(section(table, row))
        )
          continue;
        if (table === "publications") jobs.add(row.id);
        rows.push(row);
      }
    }
    if (project && !a.rows.projects.length) throw Error("Профиль не найден.");
    return a;
  } finally {
    db.exec("ROLLBACK");
  }
}
