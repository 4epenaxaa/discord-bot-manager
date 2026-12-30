export const themes = [
  "dark",
  "light",
  "midnight",
  "system",
  "amoled",
] as const;
export type Theme = (typeof themes)[number];
export const accents = [
  "#5865f2",
  "#9785ff",
  "#49cdac",
  "#67afff",
  "#ff91bc",
  "#ffb76a",
] as const;
export type Project = {
  id: number;
  name: string;
  avatar: string | null;
  botId?: string | null;
  botName: string | null;
};
export type Snapshot = {
  projects: Project[];
  selected: number | null;
  theme: Theme;
  accent: string;
};
export type Action =
  | { type: "delete"; id: number }
  | { type: "read" }
  | { type: "create"; name: string }
  | { type: "select"; id: number }
  | { type: "appearance"; theme: Theme; accent: string };
export type Fleet = Record<number, "vps" | import("./bot").Status["phase"]>;
export type Execute = (action: Action) => Promise<Snapshot>;
