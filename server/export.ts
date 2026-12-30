import { DatabaseSync } from "node:sqlite";
import { closeSync, openSync, unlinkSync } from "node:fs";
import { Store } from "../desktop/store";

// Keep the exported schema independent of the desktop vault and preferences.
const columns = {
  people: "guild,kind,id,due,data",
  mod_state: "guild,id,value",
  command_log: "guild,event,cmd,user,channel,at,result,reason,ms",
  studio: "guild,kind,id,name,folder,favorite,channel,updated,data",
  music: "guild,data",
  music_lists: "guild,owner,name,data",
  music_plays: "guild,event,track,title,url,played,ms",
  feeds: "guild,id,config,checked,error,paused,watermark",
  feed_seen: "guild,feed,entry,job",
  publications:
    "guild,id,channel,content,due,period,zone,state,appearance,attempts,retryAt,anchor",
  modules: "guild,data",
  policies: "guild,enabled,auto,days,audit",
  cases_log: "guild,event,action,actor,target,reason,created,expires",
  journal:
    "guild,event,created,category,kind,actor,target,channel,role,participant,detail,prior,current,bytes,file,media,destination,delivery,retry,authorName",
  rank_images: "guild,data",
  return_members: "guild,user,data",
  activity:
    "guild,bucket,user,channel,messages,voice,sessions,xp,joins,leaves,punishments,peak,last,legacy",
  activity_people: "guild,user,name,joined",
  activity_seen: "guild,event,created",
  voice_time: "guild,user,channel,day,ms",
  scores: "guild,id,name,xp,lastText,lastVoice",
  banners: "guild,id,image",
};

export function exportProject(source: string, project: number, target: string) {
  if (!Number.isSafeInteger(project) || project < 1)
    throw Error("Некорректный номер проекта");
  const input = new DatabaseSync(source, { readOnly: true });
  try {
    input.exec("BEGIN");
    const info = input
      .prepare(
        "SELECT p.name AS projectName,b.id,b.name,b.avatar FROM projects p JOIN bots b ON b.project=p.id WHERE p.id=?",
      )
      .get(project);
    if (!info) throw Error("Бот не найден");
    closeSync(openSync(target, "wx", 0o600));
    try {
      new Store(target).close();
      const output = new DatabaseSync(target);
      try {
        output.exec("BEGIN");
        output
          .prepare("INSERT INTO projects VALUES(1,?)")
          .run(info.projectName);
        output
          .prepare("INSERT INTO bots VALUES(1,?,?,?,'systemd:discord-token')")
          .run(info.id, info.name, info.avatar);
        for (const [table, definition] of Object.entries(columns)) {
          if (
            [
              "people",
              "mod_state",
              "command_log",
              "voice_time",
              "activity",
              "activity_people",
              "activity_seen",
              "studio",
              "music",
              "music_lists",
              "music_plays",
              "publications",
              "feeds",
              "feed_seen",
            ].includes(table) &&
            !input
              .prepare(
                "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?",
              )
              .get(table)
          )
            continue;
          const fields =
            table === "publications"
              ? definition
                  .split(",")
                  .filter((f) =>
                    input
                      .prepare("PRAGMA table_info(publications)")
                      .all()
                      .some((c) => c.name === f),
                  )
                  .join(",")
              : definition;
          const insert = output.prepare(
            "INSERT INTO " +
              table +
              "(project,bot," +
              fields +
              ") VALUES(1,?" +
              ",?".repeat(fields.split(",").length) +
              ")",
          );
          const rows = input.prepare(
            "SELECT " +
              fields +
              " FROM " +
              table +
              " WHERE project=? AND bot=?",
          );
          for (const row of rows.iterate(project, info.id))
            insert.run(info.id, ...fields.split(",").map((key) => row[key]));
        }
        if (
          input
            .prepare(
              "SELECT 1 FROM sqlite_master WHERE type='table' AND name='post_media'",
            )
            .get()
        ) {
          const insert = output.prepare(
            "INSERT INTO post_media(job,photos) VALUES(?,?)",
          );
          for (const media of input
            .prepare(
              "SELECT m.job,m.photos FROM post_media m JOIN publications p ON p.id=m.job WHERE p.project=? AND p.bot=?",
            )
            .iterate(project, info.id))
            insert.run(media.job, media.photos);
        }
        output.exec("COMMIT");
      } finally {
        output.close();
      }
    } catch (error) {
      unlinkSync(target);
      throw error;
    }
  } finally {
    input.close();
  }
}
