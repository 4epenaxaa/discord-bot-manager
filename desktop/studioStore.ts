import type { DatabaseSync } from "node:sqlite";
import {
  checkShape,
  type Entry,
  type Kind,
  type Letter,
} from "../shared/studio";
export function migrateStudio(db: DatabaseSync) {
  db.exec(
    `CREATE TABLE IF NOT EXISTS studio(project INTEGER REFERENCES projects(id) ON DELETE CASCADE,bot TEXT,guild TEXT,kind TEXT,id TEXT,name TEXT,folder TEXT,favorite INTEGER,channel TEXT,updated INTEGER,data TEXT,PRIMARY KEY(project,bot,guild,kind,id));
CREATE TRIGGER IF NOT EXISTS studio_cleanup_0 AFTER DELETE ON publications  BEGIN DELETE FROM studio WHERE project=OLD.project AND bot=OLD.bot AND guild=OLD.guild AND kind='scheduled' AND id=json_extract(OLD.appearance,'$.studioId'); END;
CREATE TRIGGER IF NOT EXISTS studio_cleanup_1 AFTER UPDATE OF state ON publications WHEN NEW.state='sent' BEGIN DELETE FROM studio WHERE project=OLD.project AND bot=OLD.bot AND guild=OLD.guild AND kind='scheduled' AND id=json_extract(OLD.appearance,'$.studioId'); END;`,
  );
}
export function studio(db: DatabaseSync, key: (string | number)[]) {
  const scope = " WHERE project=? AND bot=? AND guild=?",
    one = scope + " AND kind=? AND id=?";
  function list() {
    return db
      .prepare(
        "SELECT kind,id,name,folder,favorite,channel,updated FROM studio" +
          scope +
          " AND kind!='scheduled' ORDER BY favorite DESC,updated DESC",
      )
      .all(...key)
      .map((r) => ({ ...r, favorite: !!r.favorite })) as Entry[];
  }
  function get(kind: Kind, id: string) {
    const row = db
      .prepare("SELECT channel,data,name,folder FROM studio" + one)
      .get(...key, kind, id);
    if (!row) return;
    return {
      channel: String(row.channel),
      name: String(row.name),
      folder: String(row.folder),
      doc: checkShape(JSON.parse(String(row.data))),
    };
  }
  function put(
    kind: Kind,
    id: string,
    doc: Letter,
    name = "",
    channel = "",
    folder = "",
  ) {
    checkShape(doc);
    db.prepare(
      "INSERT INTO studio VALUES(?,?,?,?,?,?,?,0,?,?,?) ON CONFLICT(project,bot,guild,kind,id) DO UPDATE SET data=excluded.data,channel=excluded.channel,name=excluded.name,folder=excluded.folder,updated=excluded.updated",
    ).run(
      ...key,
      kind,
      id,
      name.slice(0, 100),
      folder.slice(0, 64),
      channel,
      Date.now(),
      JSON.stringify(doc),
    );
  }
  return {
    list,
    get,
    put,
    remove(kind: Kind, id: string) {
      db.prepare("DELETE FROM studio" + one).run(...key, kind, id);
    },
    favorite(kind: Kind, id: string) {
      db.prepare("UPDATE studio SET favorite=1-favorite" + one).run(
        ...key,
        kind,
        id,
      );
    },
  };
}
