import { inform, confirmAction } from "./ask";
import { Detail } from "./next/Detail";

import { SectionPanel } from "./SectionPanel";
import {
  SkipBack,
  SkipForward,
  Pause,
  Play,
  Shuffle,
  Repeat,
  Repeat1,
  Search,
  Volume2,
} from "lucide-react";
import { tabs as moduleTabs, useModuleTab } from "./navigation";
import { ModuleTabs } from "./ModuleTabs";

import { Playing, Queue, Matches, Options, Listening } from "./Player";
import React, { useState } from "react";
import { controls, type MusicAction, type MusicStatus } from "../shared/music";
import type { Choice } from "../shared/modules";
export function MusicPanel({
  status: s,
  text = [],
  channels,
  roles,
  busy,
  run,
}: {
  status: MusicStatus;
  text?: Choice[];
  channels: Choice[];
  roles: Choice[];
  busy: boolean;
  run: (a: MusicAction) => Promise<void>;
}) {
  const [queue, setQueue] = useState(false);
  const [tab, go] = useModuleTab("music", queue ? "Очередь" : undefined);
  const [listPage, showList] = useState("");
  React.useEffect(() => {
    setQueue(false);
    showList("");
  }, [tab]);
  const currentList = s.lists.includes(listPage) ? listPage : "";
  const [selected, select] = useState(""),
    [url, setUrl] = useState(""),
    [error, fail] = useState(""),
    [name, setName] = useState(""),
    [playlist, link] = useState(""),
    [position, seek] = useState("");
  const [volume, previewVolume] = useState<number>();
  const transport = {
    previous: SkipBack,
    skip: SkipForward,
    pause: Pause,
    resume: Play,
    loop: Repeat1,
    shuffle: Shuffle,
    repeat: Repeat,
  };
  const channel =
    s.channel ||
    (channels.some((c) => c.id === selected)
      ? selected
      : s.restorable && channels.some((c) => c.id === s.savedChannel)
        ? s.savedChannel!
        : "");
  async function send(a: MusicAction) {
    fail("");
    try {
      await run(a);
      if (a.action === "play") setUrl("");
      if (a.action === "save" || a.action === "import") setName("");
      if (a.action === "import") link("");
    } catch (e) {
      if (/UDP|голосов.*канал|соединение/i.test(String(e)))
        void inform("voiceFailed");
      fail(e instanceof Error ? e.message : "Не удалось выполнить команду");
    }
  }

  const volumeControl = (
    <label className={s.current ? "volumeSlider" : "volumeSlider idleVolume"}>
      <Volume2 size={20} />
      <input
        aria-label="Громкость"
        type="range"
        min={0}
        max={100}
        value={volume ?? s.volume}
        onChange={(e) => previewVolume(Number(e.target.value))}
        onPointerCancel={() => previewVolume(undefined)}
        onBlur={() => previewVolume(undefined)}
        onPointerUp={(e) => {
          previewVolume(undefined);
          void send({
            action: "volume",
            value: Number(e.currentTarget.value),
          });
        }}
        onKeyUp={() => {
          if (volume !== undefined) {
            void send({ action: "volume", value: volume });
            previewVolume(undefined);
          }
        }}
      />
      {volume ?? s.volume}%
    </label>
  );
  return (
    <section className="mod publications sources music modulePage chapter">
      <ModuleTabs
        labels={moduleTabs.music}
        active={tab}
        onSelect={(i) => {
          setQueue(false);
          go(i);
        }}
      />
      <div className="chapterBody">
        {tab !== 0 && <h2 className="chapterTitle">{moduleTabs.music[tab]}</h2>}
        <fieldset disabled={busy}>
          <div className="channelStrip">
            <Detail caption="Голосовой канал">
              <summary>
                {channels.find((c) => c.id === channel)?.name ||
                  "Голосовой канал"}
              </summary>
              <p>Выберите, где будет играть музыка.</p>
              <label>
                <span className="voiceCaption">
                  <Volume2 size={18} aria-hidden="true" />
                  Голосовой канал
                </span>
                <select
                  disabled={!!s.channel}
                  value={channel}
                  onChange={(e) => select(e.target.value)}
                >
                  <option value="">Выберите канал</option>
                  {channels.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
            </Detail>
          </div>
          <div hidden={tab !== 0 || !queue}>
            <button
              data-return
              className="back24"
              onClick={() => setQueue(false)}
            >
              ← Плеер
            </button>
            <h3>Очередь · {s.entries?.length ?? s.queue.length}</h3>
            <Queue s={s} send={send} />
          </div>
          <div hidden={tab !== 0 || queue} className="playBody">
            <div className="taskColumns">
              <SectionPanel title="Быстрые переходы" icon={Search}>
                <div className="songSearch">
                  <Search size={19} />
                  <input
                    aria-label="Найти трек или вставить ссылку на YouTube"
                    value={url}
                    placeholder="Найти трек или вставить ссылку на YouTube"
                    onChange={(e) => setUrl(e.target.value)}
                  />
                  <button
                    className="primary"
                    disabled={!channel || !url.trim()}
                    onClick={() =>
                      send({ action: "play", url: url.trim(), channel })
                    }
                  >
                    Добавить
                  </button>
                </div>
                <Detail className="trackOptions">
                  <summary>Добавить музыку</summary>
                  <label>
                    Введите название или вставьте ссылку на YouTube.
                    <input
                      value={url}
                      placeholder="Поиск на YouTube"
                      onChange={(e) => setUrl(e.target.value)}
                    />
                  </label>
                  <Matches s={s} channel={channel} send={send} />
                  <div className="providers morePlayback">
                    <button
                      disabled={!url.trim()}
                      onClick={() =>
                        send({ action: "search", query: url.trim() })
                      }
                    >
                      Найти
                    </button>
                    <button
                      disabled={!url.trim() || !channel}
                      onClick={() =>
                        send({
                          action: "play",
                          next: true,
                          url: url.trim(),
                          channel,
                        })
                      }
                    >
                      Следующим
                    </button>
                    <Detail>
                      <summary>Локальный файл</summary>
                      <p>Выберите аудиофайл на этом компьютере.</p>
                      <button
                        disabled={!channel}
                        onClick={() => send({ action: "file", channel })}
                      >
                        Выбрать файл
                      </button>
                    </Detail>
                    <button
                      disabled={!channel || !!s.current}
                      onClick={async () => {
                        if (await confirmAction("sound"))
                          void send({ action: "test", channel });
                      }}
                    >
                      Проверить звук
                    </button>
                  </div>
                </Detail>
                <Matches s={s} channel={channel} send={send} />
                {s.current && (
                  <>
                    <button
                      type="button"
                      className="settingRow drill"
                      data-inspect="Очередь"
                      onClick={() => setQueue(true)}
                    >
                      Очередь<span>{s.entries?.length ?? s.queue.length}</span>
                    </button>
                    <Detail className="preciseSeek">
                      <summary>Точная перемотка</summary>
                      <div className="providers">
                        {(["loop", "shuffle", "repeat"] as const).map(
                          (action) => (
                            <button
                              key={action}
                              aria-pressed={
                                action === "shuffle" ? undefined : s[action]
                              }
                              onClick={() => send({ action })}
                            >
                              {React.createElement(transport[action], {
                                size: 16,
                              })}
                              {controls[action]}
                            </button>
                          ),
                        )}
                      </div>

                      <label>
                        Позиция в секундах
                        <input
                          type="number"
                          min="0"
                          max="3599"
                          value={position}
                          onChange={(e) => seek(e.target.value)}
                        />
                      </label>
                      <button
                        disabled={!position}
                        onClick={() =>
                          send({ action: "seek", value: Number(position) })
                        }
                      >
                        Перемотать
                      </button>
                    </Detail>
                  </>
                )}
                {!!s.restorable && !channel && (
                  <p>Выберите голосовой канал для восстановления очереди.</p>
                )}
                {!!s.restorable && (
                  <button
                    disabled={!channel}
                    onClick={async () => {
                      if (await confirmAction("resume"))
                        await send({ action: "restore", channel });
                    }}
                  >
                    Восстановить очередь · {s.restorable}
                  </button>
                )}
              </SectionPanel>
              <SectionPanel title="Сейчас играет" icon={Volume2}>
                {!s.current && (
                  <button
                    type="button"
                    onClick={() => inform(s.channel ? "noQueue" : "voiceIdle")}
                  >
                    {s.channel ? "Очередь пуста" : "Бот не подключён"} · Как
                    запустить музыку?
                  </button>
                )}
                {s.current && (
                  <>
                    <div className="playerRow">
                      {s.loading && (
                        <button onClick={() => inform("buffering")}>
                          Загрузка трека…
                        </button>
                      )}
                      <Playing key={s.current} s={s} send={send} />
                      <div className="playControls24">
                        <div className="providers transport">
                          {(
                            [
                              "shuffle",
                              "previous",
                              s.paused ? "resume" : "pause",
                              "skip",
                              "loop",
                              "repeat",
                            ] as const
                          ).map((action) => (
                            <button
                              key={action}
                              aria-pressed={
                                action === "loop" || action === "repeat"
                                  ? s[action]
                                  : undefined
                              }
                              aria-label={controls[action]}
                              title={controls[action]}
                              data-command={action}
                              onClick={() => send({ action })}
                            >
                              {React.createElement(transport[action], {
                                size: 20,
                              })}
                            </button>
                          ))}
                        </div>
                        {volumeControl}
                      </div>
                    </div>
                  </>
                )}
                {s.channel && (
                  <button
                    className="stopVoice"
                    onClick={async () => {
                      if (await confirmAction("stop"))
                        await send({ action: "stop" });
                    }}
                  >
                    Остановить и выйти
                  </button>
                )}
                {!s.current && volumeControl}
              </SectionPanel>
            </div>
          </div>
          <div hidden={tab !== 3}>
            <Detail>
              <summary>Роль DJ</summary>
              <label>
                Роль DJ · Кто управляет через /music
                <select
                  value={s.dj}
                  onChange={(e) => send({ action: "dj", role: e.target.value })}
                >
                  <option value="">Все в голосовом канале</option>
                  {roles.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </label>
            </Detail>
          </div>
          <div hidden={tab !== 1}>
            {!currentList ? (
              <>
                <Detail>
                  <summary>Сохранить плейлист</summary>
                  <label>
                    Плейлисты · постоянные ссылки и треки
                    <input
                      placeholder="Название плейлиста"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                    />
                  </label>
                  <button
                    data-save=""
                    disabled={!s.current || !name.trim()}
                    onClick={() => send({ action: "save", name, channel })}
                  >
                    Сохранить текущий трек и очередь
                  </button>
                </Detail>
                <Detail>
                  <summary>Импорт с YouTube</summary>
                  <label>
                    Название плейлиста
                    <input
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                    />
                  </label>
                  <label>
                    Ссылка на плейлист YouTube · первые 50 позиций
                    <input
                      value={playlist}
                      placeholder="https://www.youtube.com/playlist?list=…"
                      onChange={(e) => link(e.target.value)}
                    />
                  </label>
                  <button
                    disabled={!name.trim() || !playlist.trim()}
                    onClick={() =>
                      send({ action: "import", name, url: playlist })
                    }
                  >
                    Импортировать в общие плейлисты
                  </button>
                </Detail>
                {s.lists.map((list) => (
                  <button
                    type="button"
                    className="open24"
                    key={list}
                    data-inspect={list}
                    onClick={() => showList(list)}
                  >
                    {list}
                  </button>
                ))}
              </>
            ) : (
              <>
                <button
                  data-return
                  className="back24"
                  onClick={() => showList("")}
                >
                  ← Плейлисты
                </button>
                <h2>{currentList}</h2>

                <div className="providers">
                  <button
                    disabled={!channel}
                    onClick={() =>
                      send({ action: "playlist", name: currentList, channel })
                    }
                  >
                    Добавить · {currentList}
                  </button>
                  <button
                    onClick={async () =>
                      (await confirmAction("playlist", currentList)) &&
                      send({ action: "remove", name: currentList, channel })
                    }
                  >
                    Удалить
                  </button>
                </div>
              </>
            )}
          </div>
          <div hidden={tab !== 2}>
            <Listening s={s} send={send} channel={channel} />
          </div>
          <div hidden={tab !== 3}>
            {s.interfaces && (
              <Detail className="network20">
                <summary>Сеть и DNS</summary>{" "}
                {s.interfaces && (
                  <div>
                    <label>
                      <input
                        type="checkbox"
                        checked={!!s.doh}
                        onChange={(e) =>
                          void send({
                            action: "doh",
                            enabled: e.target.checked,
                          })
                        }
                      />{" "}
                      DNS через HTTPS для YouTube
                    </label>
                    <small>
                      Домены YouTube и ваш IP увидит Cloudflare, при сбое —
                      Google. Действует со следующей загрузки.
                    </small>
                  </div>
                )}
                <Detail>
                  <summary>Сетевой адаптер</summary>
                  {s.interfaces &&
                    (["route", "youtubeRoute"] as const).map((action) => {
                      const voice = action === "route",
                        value = s[action] || "",
                        names = s.interfaces || [];
                      const label = voice
                        ? "Сеть для голоса"
                        : "Сеть для YouTube";
                      return (
                        <div key={action}>
                          <label>
                            {label}
                            <select
                              aria-label={label}
                              value={value}
                              disabled={voice && !!s.channel}
                              onChange={(e) =>
                                void send({ action, name: e.target.value })
                              }
                            >
                              <option value="">Автоматически (Windows)</option>
                              {value && !names.includes(value) && (
                                <option disabled value={value}>
                                  {value} · недоступен
                                </option>
                              )}
                              {names.map((n) => (
                                <option key={n} value={n}>
                                  {n}
                                </option>
                              ))}
                            </select>
                          </label>
                          <small>
                            {voice
                              ? "Только голосовой UDP. Для смены остановите воспроизведение и выйдите из канала."
                              : "Для следующей загрузки YouTube. Выбор Ethernet может направить трафик вне VPN. Отключённый адаптер нужно сменить вручную."}
                          </small>
                        </div>
                      );
                    })}
                </Detail>
              </Detail>
            )}
            <Options s={s} send={send} voice={channels} text={text} />
          </div>
        </fieldset>
        {(error || s.note) && (
          <p role="alert">
            {error || s.note}
            {!error && s.note.startsWith("Сигнал отправлен") && (
              <button onClick={() => inform("testDone")}>
                Проверка завершена
              </button>
            )}
          </p>
        )}
      </div>
    </section>
  );
}
