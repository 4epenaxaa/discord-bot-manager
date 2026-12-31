import { syncShortcuts } from "./shortcuts";
import { syncOptions } from "./syncOptions";
import { migrateLibrary, library, videoURL } from "./musicLibrary";
import { migratePlays, plays } from "./musicHistory";
import { catalog } from "./youtubeAudio";
import { AudioBuffer } from "./audioBuffer";
import { MusicUI } from "./musicUI";
import { interfaces, selectRoute } from "./voiceRoute";
import { orderedAdapter, monitorVoice } from "./voiceConnection";
import { SourceError } from "./sourceError";
import {
  VoiceConnectionDisconnectReason,
  AudioPlayerStatus,
  VoiceConnectionStatus,
  createAudioPlayer,
  createAudioResource,
  StreamType,
  joinVoiceChannel,
  entersState,
  type VoiceConnection,
} from "@discordjs/voice";
import {
  type ApplicationCommandManager,
  ChannelType,
  Events,
  PermissionFlagsBits as P,
  SlashCommandBuilder,
  type Guild,
  type Client,
} from "discord.js";
import type { DatabaseSync } from "node:sqlite";
import {
  defaultMusic,
  allowedMusic,
  checkMusicRules,
  type MusicRules,
  controls,
  type MusicAction,
  type MusicStatus,
} from "../shared/music";
import { track, loadAudio, decode, type Track } from "./audio";

import type { Song } from "../shared/music";
export function publicTrack({
  title,
  id,
  duration,
  author,
  by,
  requester,
}: Track): Song {
  return { title, id, duration, author, by, requester };
}
function permanent(t: Track) {
  if (t.local || t.diagnostic) return false;
  if (t.source === "youtube") return true;
  const u = new URL(t.url);
  return !u.search && !u.hash;
}
type Settings = {
  rules?: MusicRules;
  saved?: Track[];
  savedChannel?: string;
  dj: string;
  volume: number;
  lists: Record<string, string[]>;
};
export class MusicStore {
  constructor(private db: DatabaseSync) {
    migrateLibrary(db);
    migratePlays(db);
    db.exec(
      "CREATE TABLE IF NOT EXISTS music_route(project INTEGER REFERENCES projects(id) ON DELETE CASCADE,bot TEXT,guild TEXT,name TEXT,PRIMARY KEY(project,bot,guild))",
    );
    if (
      !db
        .prepare("PRAGMA table_info(music_route)")
        .all()
        .some((c) => c.name === "youtube")
    )
      db.exec(
        "ALTER TABLE music_route ADD COLUMN youtube TEXT NOT NULL DEFAULT ''",
      );
    if (
      !db
        .prepare("PRAGMA table_info(music_route)")
        .all()
        .some((c) => c.name === "doh")
    )
      db.exec(
        "ALTER TABLE music_route ADD COLUMN doh INTEGER NOT NULL DEFAULT 0",
      );
    db.exec(
      "CREATE TABLE IF NOT EXISTS music(project INTEGER REFERENCES projects(id) ON DELETE CASCADE,bot TEXT,guild TEXT,data TEXT,PRIMARY KEY(project,bot,guild))",
    );
  }
  settings(project: number, bot: string, guild: string) {
    const key = [project, bot, guild] as const;
    const saved = this.db
      .prepare(
        "SELECT name,youtube,doh FROM music_route WHERE project=? AND bot=? AND guild=?",
      )
      .get(...key);
    let doh = !!saved?.doh;
    let route = String(saved?.name ?? ""),
      youtube = String(saved?.youtube ?? "");
    const row = this.db
      .prepare("SELECT data FROM music WHERE project=? AND bot=? AND guild=?")
      .get(...key);
    const data: Settings = row
      ? JSON.parse(String(row.data))
      : { dj: "", volume: 60, lists: {} };
    return {
      library: library(this.db, key),
      plays: plays(this.db, key),
      route: () => route,
      youtube: () => youtube,
      doh: () => doh,
      select: (
        name: string,
        source: "voice" | "youtube" = "voice",
        enabled = doh,
      ) => {
        const nextVoice = source === "voice" ? name : route;
        const nextYoutube = source === "youtube" ? name : youtube;
        this.db
          .prepare(
            "INSERT OR REPLACE INTO music_route(project,bot,guild,name,youtube,doh) VALUES(?,?,?,?,?,?)",
          )
          .run(...key, nextVoice, nextYoutube, Number(enabled));
        doh = enabled;
        route = nextVoice;
        youtube = nextYoutube;
      },
      data,
      save: () =>
        this.db
          .prepare("INSERT OR REPLACE INTO music VALUES(?,?,?,?)")
          .run(...key, JSON.stringify(data)),
    };
  }
}
export function shuffle(items: Track[]) {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
}
export class Room {
  private voice?: VoiceConnection;
  private player = createAudioPlayer();
  private current?: Track;
  private queue: Track[] = [];
  private results: Song[] = [];
  private catalogInfo = new Map<string, Song>();
  private searching = false;
  async browse(query: string, playlist = false, desktop = false) {
    if (this.searching) throw Error("Уже выполняется поиск. Подождите.");
    this.searching = true;
    try {
      const rows = await catalog(
        query,
        playlist,
        this.settings.youtube(),
        this.settings.doh(),
      );
      for (const r of rows) this.catalogInfo.set(videoURL(r), r);
      while (this.catalogInfo.size > 250)
        this.catalogInfo.delete(this.catalogInfo.keys().next().value!);
      if (desktop) this.results = rows;
      return rows;
    } finally {
      this.searching = false;
    }
  }
  private repeat = false;
  private loop = false;
  private back: Track[] = [];
  private revision = 0;
  private get rules() {
    return this.config.rules ?? defaultMusic;
  }
  private votes = new Set<string>();
  vote(user: string, listeners: string[]) {
    if (!this.current || !listeners.includes(user))
      throw Error("Нет активного трека или вы не в канале.");
    for (const id of this.votes)
      if (!listeners.includes(id)) this.votes.delete(id);
    this.votes.add(user);
    const target = Math.floor(listeners.length / 2) + 1;
    if (this.votes.size >= target) {
      this.act({ action: "skip" });
      return "Трек пропущен.";
    }
    return "Голоса за пропуск · " + this.votes.size + "/" + target;
  }
  private buffer = new AudioBuffer((t, signal) =>
    this.load(t, signal, this.settings.youtube(), this.settings.doh()),
  );
  private preload() {
    if (this.resource)
      this.buffer.prepare(this.repeat ? undefined : this.queue[0]);
  }
  private checkpoint() {
    this.preload();
    this.revision++;
    this.config.saved = (
      this.current ? [this.current, ...this.queue] : this.queue
    )
      .filter(permanent)
      .map((t) => ({ ...publicTrack(t), url: t.url, source: t.source }));
    this.config.savedChannel = this.config.saved.length
      ? (this.voice?.joinConfig.channelId ?? undefined)
      : undefined;
    this.settings.save();
  }
  private note = "";
  private offset = 0;
  private resource?: ReturnType<typeof createAudioResource>;
  private cancel?: AbortController;
  private voiceNote = "";
  private stopMonitor?: () => void;
  private empty?: NodeJS.Timeout;
  private listTracks() {
    const tracks = this.current ? [this.current, ...this.queue] : this.queue;
    if (!tracks.length || !tracks.every(permanent))
      throw Error(
        "Сохраните названия, ссылки YouTube или прямые ссылки без параметров. Файлы с ПК не сохраняются.",
      );
    return tracks.map((t) => t.url);
  }
  private saveList(name: string, urls: string[], owner?: string) {
    name = name.trim();
    if (owner) {
      this.settings.library.save(owner, name, urls);
      return;
    }
    if (
      !name ||
      name.length > 48 ||
      name in this.config.lists ||
      Object.keys(this.config.lists).length >= 20
    )
      throw Error("Нужно новое название до 48 знаков. Максимум 20 плейлистов.");
    this.config.lists[name] = urls;
    this.settings.save();
  }
  async importList(name: string, url: string, owner?: string) {
    const songs = await this.browse(url, true);
    this.saveList(name, songs.map(videoURL), owner);
    return songs.length;
  }
  lists(user: string) {
    return {
      personal: this.settings.library.names(user),
      shared: Object.keys(this.config.lists),
    };
  }
  personal(user: string, mode: string, name: string) {
    const db = this.settings.library;
    if (mode === "list")
      return (
        "Личные · " +
        (db.names(user).join(", ") || "нет") +
        "\nОбщие · " +
        (Object.keys(this.config.lists).join(", ") || "нет")
      );
    if (mode === "save") this.saveList(name, this.listTracks(), user);
    else if (mode === "remove") db.remove(user, name);
    else if (mode === "favorite") {
      const song = this.current;
      if (!song || !permanent(song)) throw Error("Этот трек нельзя сохранить.");
      const key = "Избранное",
        items = db.get(user, key),
        index = items.indexOf(song.url);
      if (index >= 0) {
        items.splice(index, 1);
        if (items.length) db.save(user, key, items, true);
        else db.remove(user, key);
        return "Удалено из избранного.";
      }
      db.save(user, key, [...items, song.url], true);
      return "Добавлено в «Избранное».";
    } else throw Error("Выберите действие.");
    return "Готово.";
  }
  private get config() {
    return this.settings.data;
  }
  constructor(
    private guild: Guild,
    private settings: ReturnType<MusicStore["settings"]>,
    private load = loadAudio,
    private join = joinVoiceChannel,
    private log: (message: string) => void = () => {},
  ) {
    this.player.on("error", (e) => {
      if (e.resource === this.resource) this.advance(true);
    });
    this.player.on(AudioPlayerStatus.Idle, (previous) => {
      if ("resource" in previous && previous.resource === this.resource)
        this.advance(!previous.resource.playbackDuration);
    });
  }
  status(): MusicStatus {
    return {
      history: (this.history ??= this.settings.plays.summary()),
      rules: this.rules,
      results: this.results,
      revision: this.revision,
      song: this.current ? publicTrack(this.current) : undefined,
      entries: this.queue.map(publicTrack),
      loop: this.loop,
      savedChannel: this.config.saved?.length
        ? this.config.savedChannel
        : undefined,
      restorable: this.current ? 0 : this.config.saved?.length,
      route: this.settings.route(),
      youtubeRoute: this.settings.youtube(),
      doh: this.settings.doh(),
      interfaces:
        process.platform === "win32" ? [...interfaces().keys()] : undefined,
      channel: this.voice?.joinConfig.channelId || "",
      current: this.current?.title || "",
      queue: this.queue.map((t) => t.title),
      loading:
        !!this.current &&
        (!this.resource ||
          this.player.state.status === AudioPlayerStatus.Buffering),
      paused: this.player.state.status === AudioPlayerStatus.Paused,
      volume: this.config.volume,
      seconds:
        this.offset + Math.floor((this.resource?.playbackDuration || 0) / 1000),
      repeat: this.repeat,
      dj: this.config.dj,
      lists: Object.keys(this.config.lists),
      note: this.voiceNote || this.note,
    };
  }
  watchStart() {
    const target = this.current;
    return async () => {
      for (let i = 0; i < 150; i++) {
        if (!target || target !== this.current)
          return this.note || "Воспроизведение остановлено или трек пропущен.";
        const status = this.status();
        if (!status.loading && (this.resource?.playbackDuration || 0) > 0) {
          const me = this.guild.members.me?.voice;
          if (me?.serverMute || me?.suppress)
            return "Discord отключил микрофон бота. Проверьте голосовые права.";
          return (
            "Воспроизведение · " + target.title + " · " + status.volume + "%"
          );
        }
        await new Promise<void>((resolve) => setTimeout(resolve, 1000));
      }
      return (
        this.note || "Запуск не подтверждён. Проверьте командой /music queue."
      );
    };
  }
  private heard = 0;
  private history?: ReturnType<ReturnType<typeof plays>["summary"]>;
  private reset(seeking = false) {
    this.heard += this.resource?.playbackDuration ?? 0;
    if (!seeking) {
      this.votes.clear();
      if (this.current && !this.current.diagnostic && this.heard > 0) {
        try {
          this.settings.plays.add(
            publicTrack(this.current),
            this.heard,
            permanent(this.current) ? this.current.url : undefined,
          );
          this.history = undefined;
        } catch {
          this.log("Не удалось записать историю прослушивания.");
        }
      }
      this.heard = 0;
    }
    this.resource = undefined;
    this.cancel?.abort();
    this.cancel = undefined;
    this.player.stop(true);
    this.offset = 0;
  }
  close(note = "") {
    this.buffer.prepare();
    this.reset();
    clearTimeout(this.empty);
    this.empty = undefined;
    this.stopMonitor?.();
    this.stopMonitor = undefined;
    this.voiceNote = "";
    if (note) this.log(note);
    const old = this.voice;
    this.voice = undefined;
    if (old && old.state.status !== VoiceConnectionStatus.Destroyed)
      old.destroy();
    this.current = undefined;
    this.queue = [];
    this.repeat = false;
    this.loop = false;
    this.back = [];
    this.revision++;
    this.note = note;
  }
  checkListeners() {
    const id = this.voice?.joinConfig.channelId;
    if (!id) return;
    const c = this.guild.channels.cache.get(id);
    if (!c?.isVoiceBased()) {
      this.close();
      return;
    }
    if (!this.current || !c.members.some((m) => !m.user.bot)) {
      this.empty ??= setTimeout(
        () => this.close(this.note || "Отключено из-за простоя."),
        this.rules.idle * 1000,
      ).unref();
    } else {
      clearTimeout(this.empty);
      this.empty = undefined;
    }
  }
  private connect(id: string) {
    allowedMusic(this.rules, id);
    if (this.voice) {
      if (this.voice.joinConfig.channelId !== id)
        throw Error("Сначала остановите музыку в другом канале.");
      return;
    }
    const c = this.guild.channels.cache.get(id);
    if (
      c?.type !== ChannelType.GuildVoice ||
      !this.guild.members.me ||
      !c
        .permissionsFor(this.guild.members.me)
        .has([P.ViewChannel, P.Connect, P.Speak])
    )
      throw Error(
        "Выберите голосовой канал и разрешите боту видеть канал, подключаться и говорить.",
      );
    const route = this.settings.route();
    if (route && !interfaces().has(route))
      throw Error(
        "Выбранный сетевой адаптер недоступен. Выберите другой в разделе «Музыка».",
      );
    const voice = this.join({
      channelId: id,
      guildId: this.guild.id,
      adapterCreator: orderedAdapter(this.guild.voiceAdapterCreator, id),
      group: this.guild.client.user.id,
      selfDeaf: true,
    });
    this.voice = voice;
    const lost = (reason: string) => {
      if (this.voice === voice) this.close(reason);
    };
    if (route)
      selectRoute(voice, route, (ok) => {
        if (this.voice !== voice) return;
        if (ok) this.log("Голосовой UDP привязан к адаптеру " + route);
        else
          queueMicrotask(() =>
            lost(
              "Не удалось использовать выбранный сетевой адаптер. Проверьте раздел «Музыка».",
            ),
          );
      });
    voice.on("error", (err) => {
      const code = (err as NodeJS.ErrnoException).code;
      const reason = /dave|encrypt/i.test(err.message)
        ? "Ошибка шифрования голоса Discord (DAVE)."
        : /udp|ip discovery/i.test(err.message)
          ? "Ошибка UDP при подключении к голосовому серверу Discord."
          : "Ошибка голосового соединения Discord.";
      lost(reason + (code && /^[A-Z_0-9]{2,30}$/.test(code) ? " " + code : ""));
    });
    let retryAt = 0;
    voice.on(VoiceConnectionStatus.Disconnected, (_, state) => {
      if (this.voice !== voice) return;
      if (
        state.reason !== VoiceConnectionDisconnectReason.Manual &&
        !("closeCode" in state && [4014, 4004].includes(state.closeCode)) &&
        Date.now() - retryAt > 60000
      ) {
        retryAt = Date.now();
        this.voiceNote = "Восстанавливаю голосовое соединение…";
        try {
          if (voice.rejoin()) return;
        } catch {}
      }
      const code = "closeCode" in state ? " Код " + state.closeCode + "." : "";
      lost("Голосовой канал Discord отключён." + code);
    });
    voice.on(VoiceConnectionStatus.Destroyed, () =>
      lost("Голосовое соединение закрыто."),
    );
    voice.on(VoiceConnectionStatus.Ready, () => {
      if (this.voice === voice) this.voiceNote = "";
    });
    voice.subscribe(this.player);
    this.stopMonitor = monitorVoice(voice, lost, (message) => {
      this.voiceNote = message;
      this.log(message);
    });
  }
  private advance(failed = false, skip = false) {
    const previous = this.current;
    if (previous?.diagnostic) {
      this.close(
        failed
          ? "Не удалось воспроизвести сигнал. Проверьте установку FFmpeg."
          : "Сигнал отправлен. Если его не слышно, проверьте громкость бота и настройки звука Discord.",
      );
      return;
    }
    this.reset();
    if (previous && !failed && (skip || !this.repeat)) {
      this.back.push(previous);
      if (this.back.length > 50) this.back.shift();
      if (this.loop && (!skip || this.queue.length)) this.queue.push(previous);
    }
    if (failed)
      this.note =
        "Не удалось воспроизвести " +
        previous?.title +
        ". Проверьте формат, размер и доступность файла.";
    this.current =
      !skip && !failed && this.repeat && previous
        ? previous
        : this.queue.shift();
    this.checkpoint();
    this.checkListeners();
    if (this.current) void this.play(this.current, 0);
  }
  private async play(t: Track, seconds: number) {
    const controller = new AbortController();
    this.cancel = controller;
    this.offset = seconds;
    const { signal } = controller;
    try {
      const [data] = await Promise.all([
        this.buffer.take(t, signal),
        entersState(this.voice!, VoiceConnectionStatus.Ready, signal),
      ]);
      if (signal.aborted) return;
      if (t.duration && t.duration > this.rules.minutes * 60)
        throw new SourceError(
          "Видео длиннее " +
            this.rules.minutes +
            " мин. Выберите более короткое.",
        );
      if (!t.diagnostic) this.checkpoint();
      const child = decode(
        data,
        seconds,
        !t.diagnostic && this.rules.normalize,
        t.diagnostic ? 3600 : this.rules.minutes * 60,
      );
      const stop = () => {
        if (!signal.aborted) this.advance(true);
      };
      child.once("error", stop);
      child.once("exit", (code) => {
        if (code !== 0) stop();
      });
      const timer = setTimeout(stop, 30000).unref();

      signal.addEventListener(
        "abort",
        () => {
          clearTimeout(timer);
          child.kill();
          child.stdout.destroy();
        },
        { once: true },
      );
      const resource = createAudioResource(child.stdout, {
        inputType: StreamType.Raw,
        inlineVolume: true,
      });
      this.resource = resource;
      resource.volume!.setVolume(
        t.diagnostic ? 0.45 : this.config.volume / 100,
      );
      resource.playStream.once("readable", () => clearTimeout(timer));
      this.player.play(resource);
      this.preload();
    } catch (e) {
      if (!signal.aborted) {
        this.advance(true);
        if (e instanceof SourceError) this.note = e.message;
        this.log(this.note);
      }
    }
  }
  act(a: MusicAction, owner?: { id: string; name: string }) {
    if (this.current?.diagnostic && a.action !== "stop" && a.action !== "queue")
      throw Error("Дождитесь окончания проверки звука.");
    switch (a.action) {
      case "rules":
        checkMusicRules(a.rules);
        this.config.rules = a.rules;
        this.settings.save();
        clearTimeout(this.empty);
        this.empty = undefined;
        this.checkListeners();
        return;
      case "doh":
        this.buffer.prepare();
        this.settings.select(
          this.settings.route(),
          "voice",
          a.enabled === true,
        );
        this.note = "";
        return;
      case "youtubeRoute":
        this.buffer.prepare();
      case "route":
        if (a.action === "route" && this.voice)
          throw Error("Сначала остановите музыку и выйдите из канала.");
        if (a.name && !interfaces().has(a.name))
          throw Error("Адаптер недоступен.");
        this.settings.select(
          a.name,
          a.action === "route" ? "voice" : "youtube",
        );
        this.note = "";
        return;
      case "test":
        if (this.current) throw Error("Сначала остановите воспроизведение.");
        this.connect(a.channel);
        this.note = "";
        this.current = { title: "Проверка звука", url: "", diagnostic: true };
        this.checkListeners();
        void this.play(this.current, 0);
        return;
      case "dj":
        if (
          a.role &&
          (!this.guild.roles.cache.has(a.role) || a.role === this.guild.id)
        )
          throw Error("Выберите роль сервера.");
        this.config.dj = a.role;
        this.settings.save();
        return;
      case "remove":
        delete this.config.lists[a.name];
        this.settings.save();
        return;
      case "save":
        this.saveList(a.name, this.listTracks());
        return;
      case "edit": {
        if (a.revision !== undefined && a.revision !== this.revision)
          throw Error("Очередь изменилась. Обновите список.");
        if (a.op === "clear") this.queue = [];
        else {
          const from = a.index ?? -1,
            to = a.to ?? -1;
          const valid = (n: number) =>
            Number.isInteger(n) && n >= 0 && n < this.queue.length;
          if (
            !valid(from) ||
            (a.op !== "delete" && (a.op !== "move" || !valid(to)))
          )
            throw Error("Проверьте номер трека в очереди.");
          const [item] = this.queue.splice(from, 1);
          if (a.op === "move") this.queue.splice(to, 0, item);
        }
        this.checkpoint();
        return;
      }
      case "replay":
        this.act(
          {
            action: "play",
            url: this.settings.plays.source(a.event),
            channel: a.channel,
          },
          owner,
        );
        return;
      case "restore": {
        if (this.current || !this.config.saved?.length)
          throw Error("Нет сохранённой очереди.");
        const items = this.config.saved.map((t) => ({
          ...track(t.url),
          ...publicTrack(t),
        }));
        this.connect(a.channel);
        this.queue = items;
        this.note = "";
        this.advance();
        return;
      }
      case "play":
      case "file":
      case "playlist": {
        const items =
          a.action === "playlist"
            ? a.personal && owner
              ? this.settings.library.get(owner.id, a.name)
              : this.config.lists[a.name]
            : undefined;
        const tracks =
          a.action === "playlist"
            ? Array.isArray(items)
              ? items
                  .filter((u) => !/^https:\/\/music\.yandex\./i.test(u))
                  .map((u) => track(u))
              : []
            : [a.action === "file" ? track(a.path || "", true) : track(a.url)];
        if (
          !tracks.length ||
          tracks.length + this.queue.length + Number(!!this.current) > 50
        )
          throw Error("Проверьте плейлист. Максимум 50 треков.");
        if (
          owner &&
          tracks.length +
            [this.current, ...this.queue].filter(
              (t) => t?.requester === owner.id,
            ).length >
            this.rules.limit
        )
          throw Error("Лимит треков от участника · " + this.rules.limit);
        this.connect(a.channel);
        this.note = "";
        const added = tracks.map((t) => ({
          ...t,
          ...this.catalogInfo.get(t.url),
          by: owner?.name ?? "Приложение",
          requester: owner?.id,
        }));
        if (a.action === "play" && a.next) this.queue.unshift(...added);
        else this.queue.push(...added);
        if (this.current) this.checkpoint();
        if (!this.current) this.advance();
        return;
      }
      case "stop":
        this.close();
        this.checkpoint();
        return;
      case "volume":
        if (!Number.isInteger(a.value) || a.value < 0 || a.value > 100)
          throw Error("Громкость от 0 до 100.");
        this.config.volume = a.value;
        this.resource?.volume?.setVolume(a.value / 100);
        this.settings.save();
        return;
      case "queue":
        return;
    }
    if (!this.current) throw Error("Очередь пуста.");
    switch (a.action) {
      case "previous": {
        const t = this.back.pop();
        if (!t) throw Error("Предыдущего трека нет.");
        const repeated = this.queue.indexOf(t);
        if (repeated >= 0) this.queue.splice(repeated, 1);
        if (this.queue.length >= 49) {
          this.back.push(t);
          throw Error("Освободите одно место в очереди.");
        }
        this.queue.unshift(this.current);
        this.reset();
        this.current = t;
        this.checkpoint();
        void this.play(t, 0);
        break;
      }
      case "loop":
        this.loop = !this.loop;
        this.repeat = false;
        this.preload();
        break;
      case "repeat":
        this.loop = false;
        this.repeat = !this.repeat;
        this.preload();
        break;
      case "shuffle":
        shuffle(this.queue);
        this.checkpoint();
        break;
      case "skip":
        this.advance(false, true);
        break;
      case "pause":
        if (!this.player.pause())
          throw Error("Трек ещё не запущен или уже на паузе.");
        break;
      case "resume":
        if (!this.player.unpause()) throw Error("Воспроизведение не на паузе.");
        break;
      case "seek":
        if (
          !Number.isInteger(a.value) ||
          a.value < 0 ||
          a.value >=
            Math.min(this.current.duration ?? 3600, this.rules.minutes * 60)
        )
          throw Error("Позиция должна быть в пределах трека и лимита времени.");
        this.reset(true);
        void this.play(this.current, a.value);
        break;
    }
  }
}

export const musicCommand = new SlashCommandBuilder()
  .setName("music")
  .setDescription("Музыка в голосовом канале")
  .setContexts(0)
  .addSubcommand((s) =>
    s
      .setName("file")
      .setDescription("Воспроизвести прикреплённое аудио")
      .addAttachmentOption((o) =>
        o
          .setName("audio")
          .setDescription("MP3, WAV, FLAC, OGG или Opus до 32 МБ")
          .setRequired(true),
      ),
  )
  .addSubcommand((s) =>
    s
      .setName("play")
      .setDescription("Добавить трек по названию или ссылке")
      .addStringOption((o) =>
        o
          .setName("query")
          .setDescription("Название видео или ссылка на YouTube")
          .setRequired(true),
      )
      .addBooleanOption((o) =>
        o.setName("next").setDescription("Вставить сразу после текущего трека"),
      ),
  )
  .addSubcommand((s) =>
    s
      .setName("playlist")
      .setDescription("Добавить плейлист")
      .addStringOption((o) =>
        o.setName("name").setDescription("Название").setRequired(true),
      ),
  );
for (const [id, label] of [
  ["panel", "Обновить панель проигрывателя"],
  ["restore", "Восстановить очередь"],
])
  musicCommand.addSubcommand((s) => s.setName(id).setDescription(label));
for (const [action, label] of Object.entries(controls))
  musicCommand.addSubcommand((s) => s.setName(action).setDescription(label));
for (const action of ["volume", "seek"])
  musicCommand.addSubcommand((s) =>
    s
      .setName(action)
      .setDescription(action === "volume" ? "Громкость" : "Перемотка")
      .addIntegerOption((o) =>
        o
          .setName("value")
          .setDescription(
            action === "volume" ? "Проценты" : "Позиция в секундах",
          )
          .setRequired(true)
          .setMinValue(0)
          .setMaxValue(action === "volume" ? 100 : 3599),
      ),
  );
musicCommand.addSubcommand((s) =>
  s
    .setName("search")
    .setDescription("Выбрать видео из результатов YouTube")
    .addStringOption((o) =>
      o.setName("query").setDescription("Название").setRequired(true),
    ),
);
musicCommand.addSubcommand((s) =>
  s
    .setName("edit")
    .setDescription("Изменить очередь")
    .addStringOption((o) =>
      o
        .setName("mode")
        .setDescription("Действие")
        .setRequired(true)
        .addChoices(
          { name: "Очистить", value: "clear" },
          { name: "Удалить", value: "delete" },
          { name: "Переместить", value: "move" },
        ),
    )
    .addIntegerOption((o) =>
      o
        .setName("number")
        .setDescription("Номер трека в очереди")
        .setMinValue(1),
    )
    .addIntegerOption((o) =>
      o.setName("to").setDescription("Новый номер трека").setMinValue(1),
    ),
);
musicCommand.addSubcommand((s) =>
  s
    .setName("library")
    .setDescription("Личные и общие плейлисты")
    .addStringOption((o) =>
      o
        .setName("mode")
        .setDescription("Действие или оставьте пустым для панели")
        .addChoices(
          ...[
            "Список",
            "Сохранить очередь",
            "Включить личный",
            "Удалить",
            "Импортировать с YouTube",
            "Добавить в избранное или убрать",
          ].map((name, i) => ({
            name,
            value: ["list", "save", "play", "remove", "import", "favorite"][i],
          })),
        ),
    )
    .addStringOption((o) =>
      o.setName("name").setDescription("Название плейлиста"),
    )
    .addStringOption((o) =>
      o.setName("url").setDescription("Ссылка на плейлист YouTube"),
    )
    .addBooleanOption((o) =>
      o.setName("shared").setDescription("Общий плейлист сервера"),
    ),
);
musicCommand.addSubcommand((s) =>
  s
    .setName("history")
    .setDescription("История прослушивания")
    .addBooleanOption((o) =>
      o.setName("top").setDescription("Самые популярные"),
    ),
);
export async function syncMusic(commands: ApplicationCommandManager) {
  const list = await commands.fetch();
  const cmd = list.find((c) => c.type === 1 && c.name === musicCommand.name);
  if (!cmd) await commands.create(musicCommand);
  else if (cmd.description !== musicCommand.description)
    throw Error("Команда /music уже занята.");
  else await syncOptions(cmd, musicCommand.toJSON().options);
  await syncShortcuts(commands, list.values(), musicCommand, true);
}

export class Music {
  private ui: MusicUI;
  private rooms = new Map<string, Room>();
  constructor(
    client: Client,
    private store: MusicStore,
    private project: number,
    private log: (s: string) => void,
  ) {
    client.once(Events.ClientReady, async (ready) => {
      try {
        await syncMusic(ready.application.commands);
        log("Команда /music готова");
      } catch {
        log("Не удалось зарегистрировать /music");
      }
    });
    client.on(Events.GuildDelete, (g) => {
      this.rooms.get(g.id)?.close();
      this.rooms.delete(g.id);
    });
    client.on(Events.VoiceStateUpdate, (_, v) =>
      this.rooms.get(v.guild.id)?.checkListeners(),
    );
    this.ui = new MusicUI(client, (g) => this.room(g), log);
  }
  room(g: Guild) {
    let r = this.rooms.get(g.id);
    if (!r) {
      r = new Room(
        g,
        this.store.settings(this.project, g.client.user.id, g.id),
        undefined,
        undefined,
        this.log,
      );
      this.rooms.set(g.id, r);
    }
    return r;
  }
  close() {
    this.ui.close();
    for (const r of this.rooms.values()) r.close();
    this.rooms.clear();
  }
}
