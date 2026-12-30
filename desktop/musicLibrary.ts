import type { DatabaseSync } from "node:sqlite";
import type { Song } from "../shared/music";
export function migrateLibrary(db: DatabaseSync) {
  db.exec(
    `CREATE TABLE IF NOT EXISTS music_lists(project INTEGER REFERENCES projects(id) ON DELETE CASCADE,bot TEXT,guild TEXT,owner TEXT,name TEXT,data TEXT,PRIMARY KEY(project,bot,guild,owner,name));`,
  );
}
export function library(db: DatabaseSync, key: readonly (string | number)[]) {
  const scope = " WHERE project=? AND bot=? AND guild=? AND owner=?";
  function names(owner: string) {
    return db
      .prepare("SELECT name FROM music_lists" + scope + " ORDER BY name")
      .all(...key, owner)
      .map((r) => String(r.name));
  }
  function get(owner: string, name: string): string[] {
    const x = db
      .prepare("SELECT data FROM music_lists" + scope + " AND name=?")
      .get(...key, owner, name);
    return x ? JSON.parse(String(x.data)) : [];
  }
  function save(owner: string, name: string, urls: string[], replace = false) {
    if (
      !owner ||
      !name.trim() ||
      name.length > 48 ||
      urls.length < 1 ||
      urls.length > 50
    )
      throw Error("Укажите название до 48 знаков и от 1 до 50 треков.");
    const lists = names(owner);
    if (lists.includes(name) ? !replace : lists.length >= 20)
      throw Error("Название занято или достигнут лимит в 20 плейлистов.");
    db.prepare("INSERT OR REPLACE INTO music_lists VALUES(?,?,?,?,?,?)").run(
      ...key,
      owner,
      name,
      JSON.stringify(urls),
    );
  }
  return {
    names,
    get,
    save,
    remove(owner: string, name: string) {
      if (
        !db
          .prepare("DELETE FROM music_lists" + scope + " AND name=?")
          .run(...key, owner, name).changes
      )
        throw Error("Плейлист не найден.");
    },
  };
}
export function videoURL(song: Song) {
  if (!song.id || !/^[-\w]{11}$/.test(song.id))
    throw Error("Не удалось определить видео.");
  return "https://www.youtube.com/watch?v=" + song.id;
}
