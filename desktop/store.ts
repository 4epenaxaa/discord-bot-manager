import { VpsProfiles } from "./vps";
import { Credentials } from "./credentials";
import { DatabaseSync } from "node:sqlite";
import { themes, Action, Project, Snapshot } from "../shared/api";
export class Store {
  get database() {
    return this.db;
  }
  private db: DatabaseSync;
  readonly vps: VpsProfiles;
  readonly credentials: Credentials;
  constructor(path: string) {
    this.db = new DatabaseSync(path);

    try {
      this.db.exec(`PRAGMA foreign_keys=ON; PRAGMA secure_delete=ON;
CREATE TABLE IF NOT EXISTS projects(id INTEGER PRIMARY KEY,name TEXT NOT NULL UNIQUE);
CREATE TABLE IF NOT EXISTS preferences(singleton INTEGER PRIMARY KEY CHECK(singleton=1),selected INTEGER REFERENCES projects(id),theme TEXT NOT NULL,accent TEXT NOT NULL);
INSERT OR IGNORE INTO preferences VALUES(1,NULL,'dark','#5865f2');`);
      this.credentials = new Credentials(this.db);
      this.vps = new VpsProfiles(this.db);
    } catch (error) {
      this.db.close();
      throw error;
    }
  }
  close() {
    this.db.close();
  }
  execute(action: Action): Snapshot {
    switch (action.type) {
      case "read":
        break;
      case "create": {
        const name = action.name.trim();
        if (!name || name.length > 40 || /[\x00-\x1f]/.test(name))
          throw Error("Введите название от 1 до 40 символов");
        this.db.exec("BEGIN");
        try {
          const result = this.db
            .prepare("INSERT OR IGNORE INTO projects(name) VALUES(?)")
            .run(name);
          if (!result.changes) throw Error("Это название уже занято");
          this.db
            .prepare("UPDATE preferences SET selected=?")
            .run(result.lastInsertRowid);
          this.db.exec("COMMIT");
        } catch (err) {
          this.db.exec("ROLLBACK");
          throw err;
        }
        break;
      }
      case "delete": {
        this.vps.assertIdle(action.id);
        if (!Number.isSafeInteger(action.id))
          throw Error("Некорректный проект");
        this.db.exec("BEGIN");
        try {
          this.db
            .prepare(
              "UPDATE preferences SET selected=(SELECT MIN(id) FROM projects WHERE id<>?) WHERE selected=?",
            )
            .run(action.id, action.id);
          this.credentials.forget(action.id);
          if (
            !this.db.prepare("DELETE FROM projects WHERE id=?").run(action.id)
              .changes
          )
            throw Error("Проект не найден");
          this.db.exec("COMMIT");
        } catch (e) {
          this.db.exec("ROLLBACK");
          throw e;
        }
        break;
      }
      case "select":
        if (
          !Number.isSafeInteger(action.id) ||
          !this.db.prepare("SELECT id FROM projects WHERE id=?").get(action.id)
        )
          throw Error("Проект не найден");
        this.db.prepare("UPDATE preferences SET selected=?").run(action.id);
        break;
      case "appearance":
        if (
          !themes.includes(action.theme) ||
          typeof action.accent !== "string" ||
          !/^#[a-f0-9]{6}$/i.test(action.accent)
        )
          throw Error("Неизвестная палитра");
        this.db
          .prepare("UPDATE preferences SET theme=?,accent=?")
          .run(action.theme, action.accent);
        break;
      default:
        throw Error("Недоступная операция");
    }
    const prefs = this.db
      .prepare("SELECT selected,theme,accent FROM preferences")
      .get() as Omit<Snapshot, "projects">;
    return {
      ...prefs,
      projects: this.db
        .prepare(
          "SELECT p.id,p.name,b.id AS botId,b.avatar,b.name AS botName FROM projects p LEFT JOIN bots b ON b.project=p.id ORDER BY p.id",
        )
        .all() as Project[],
    };
  }
}
