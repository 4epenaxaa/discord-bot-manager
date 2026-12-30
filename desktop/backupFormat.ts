import type { Group } from "../shared/backup";
export const tables: Record<string, Group> = {
  projects: "profiles",
  bots: "profiles",
  preferences: "appearance",
  vps: "profiles",
  modules: "profiles",
  mod_state: "moderation",
  policies: "moderation",
  cases_log: "moderation",
  journal: "audit",
  scores: "levels",
  banners: "studio",
  rank_images: "studio",
  voice_time: "activity",
  activity: "activity",
  activity_people: "activity",
  activity_seen: "activity",
  music: "music",
  music_route: "music",
  music_lists: "lists",
  music_plays: "plays",
  studio: "studio",
  people: "members",
  return_members: "members",
  command_log: "commands",
  publications: "feeds",
  post_media: "feeds",
  feeds: "feeds",
  feed_seen: "feeds",
  twitch_settings: "feeds",
};
export const moduleGroups: Record<string, Group> = {
  moderation: "moderation",
  rules: "moderation",
  community: "members",
  peopleEnabled: "members",
  ranking: "levels",
  journal: "audit",
  stats: "activity",
};
export type Row = Record<string, string | number | null | Uint8Array>;
export type Archive = {
  format: 1;
  version: string;
  at: number;
  groups: Group[];
  all: boolean;
  rows: Record<string, Row[]>;
  tokens?: Record<string, string>;
};
export type Vault = (op: "open" | "seal", text: string) => Promise<string>;
export function section(table: string, row: Row): Group {
  if (table === "mod_state") {
    if (row.id === "commands16") return "commands";
    if (["people17", "joinNumber"].includes(String(row.id))) return "members";
    if (String(row.id).startsWith("stats")) return "activity";
  }
  if (table === "studio" && row.kind === "scheduled") return "feeds";
  return tables[table];
}
export const limit = 256 * 1024 * 1024;
export function checkDb(db: import("node:sqlite").DatabaseSync) {
  if (
    db.prepare("PRAGMA quick_check").get()?.quick_check !== "ok" ||
    db.prepare("PRAGMA foreign_key_check").get()
  )
    throw Error("База не прошла проверку целостности.");
}
