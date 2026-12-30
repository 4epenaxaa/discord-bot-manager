export type Song = {
  title: string;
  id?: string;
  author?: string;
  duration?: number;
  by?: string;
  requester?: string;
};
export function clock(seconds = 0) {
  return (
    Math.floor(seconds / 60) +
    ":" +
    String(Math.floor(seconds % 60)).padStart(2, "0")
  );
}
export function cover(id?: string) {
  return id && /^[\w-]{11}$/.test(id)
    ? "https://i.ytimg.com/vi/" + id + "/mqdefault.jpg"
    : undefined;
}
export function queueTime(songs: Song[]) {
  const unknown = songs.filter((s) => !s.duration).length;
  return (
    clock(songs.reduce((n, s) => n + (s.duration || 0), 0)) +
    (unknown ? " + " + unknown + " без длительности" : "")
  );
}
export const controls = {
  previous: "Предыдущий",
  loop: "Повтор очереди",
  pause: "Пауза",
  resume: "Продолжить",
  skip: "Пропустить",
  shuffle: "Перемешать",
  repeat: "Повтор трека",
  stop: "Остановить и выйти",
  queue: "Очередь",
};
export type Play = {
  event: string;
  title: string;
  played: number;
  ms: number;
  count: number;
  replay: number;
};
export type MusicRules = {
  text: string[];
  voice: string[];
  idle: number;
  limit: number;
  minutes: number;
  votes: boolean;
  normalize: boolean;
};
export const defaultMusic: MusicRules = {
  text: [],
  voice: [],
  idle: 60,
  limit: 50,
  minutes: 60,
  votes: false,
  normalize: false,
};
export function checkMusicRules(r: MusicRules) {
  if (
    ![r.text, r.voice].every(
      (a) =>
        Array.isArray(a) &&
        a.length <= 500 &&
        a.every((id) => /^\d{1,20}$/.test(id)),
    ) ||
    ![r.normalize, r.votes].every((v) => typeof v === "boolean") ||
    ![
      [r.idle, 10, 3600],
      [r.limit, 1, 50],
      [r.minutes, 1, 60],
    ].every(([v, min, max]) => Number.isInteger(v) && v >= min && v <= max)
  )
    throw Error(
      "Проверьте каналы, лимит 1–50, длительность 1–60 минут и ожидание 10–3600 секунд.",
    );
}
export function allowedMusic(r: MusicRules, voice: string, text?: string) {
  if (r.voice.length && !r.voice.includes(voice))
    throw Error("Этот голосовой канал не разрешён для музыки.");
  if (text !== undefined && r.text.length && !r.text.includes(text))
    throw Error("Управляйте музыкой в разрешённом текстовом канале.");
}
export type MusicAction =
  | { action: "rules"; rules: MusicRules }
  | { action: "replay"; event: string; channel: string }
  | { action: "import"; name: string; url: string }
  | {
      action: "edit";
      op: "clear" | "move" | "delete";
      index?: number;
      to?: number;
      revision?: number;
    }
  | { action: "search"; query: string }
  | { action: "restore"; channel: string }
  | { action: "doh"; enabled: boolean }
  | { action: "route" | "youtubeRoute"; name: string }
  | { action: "test"; channel: string }
  | { action: keyof typeof controls }
  | { action: "volume" | "seek"; value: number }
  | { action: "play"; next?: boolean; url: string; channel: string }
  | { action: "file"; path?: string; channel: string }
  | { action: "dj"; role: string }
  | { action: "save" | "remove"; name: string; channel: string }
  | { action: "playlist"; personal?: boolean; name: string; channel: string };
export type MusicStatus = {
  results?: Song[];
  history?: { recent: Play[]; best: Play[]; total: number };
  rules?: MusicRules;
  song?: Song;
  entries?: Song[];
  loop?: boolean;
  restorable?: number;
  savedChannel?: string;
  revision?: number;
  route?: string;
  youtubeRoute?: string;
  doh?: boolean;
  interfaces?: string[];
  channel: string;
  current: string;
  queue: string[];
  volume: number;
  loading: boolean;
  paused: boolean;
  repeat: boolean;
  seconds: number;
  dj: string;
  lists: string[];
  note: string;
};
