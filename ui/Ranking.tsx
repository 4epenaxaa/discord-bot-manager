import { Detail, ValueRow } from "./next/Detail";
import {
  Clock,
  SlidersHorizontal,
  Mic,
  ChartNoAxesColumn,
  TrendingUp,
} from "lucide-react";
import { JumpList, Back } from "./next/Section";
import { jump, ratingTabs } from "./navigation";
import { tabs as moduleTabs, useModuleTab } from "./navigation";
import { Single, useName } from "./Picker";
import { ModuleTabs } from "./ModuleTabs";
import { ask } from "./ask";
import { useState } from "react";
import type { ModuleStatus } from "../shared/modules";
import {
  formatVoiceTime,
  maxXP,
  cost,
  progress,
  validate,
  type Ranking,
} from "../shared/ranking";

async function crop(file: File) {
  if (
    !["image/png", "image/jpeg", "image/webp"].includes(file.type) ||
    file.size > 8388608
  )
    throw Error("Выберите PNG, JPEG или WebP до 8 МБ.");
  const image = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 900;
    canvas.height = 300;
    const width = Math.min(image.width, image.height * 3),
      height = width / 3;
    canvas
      .getContext("2d")!
      .drawImage(
        image,
        (image.width - width) / 2,
        (image.height - height) / 2,
        width,
        height,
        0,
        0,
        900,
        300,
      );
    return canvas.toDataURL("image/jpeg", 0.88).split(",")[1];
  } finally {
    image.close();
  }
}
type Props = {
  data: ModuleStatus;
  busy: boolean;
  save: (r: Ranking, photo?: string) => Promise<void>;
  setXP: (id: string, n: number) => Promise<void>;
};
const fields = [
  ["text", "За сообщение", 0, 1000],
  ["cooldown", "Как часто начислять опыт", 5, 3600],
  ["voice", "За минуту в голосовом канале", 0, 1000],
  ["base", "Первый уровень", 1, 100000],
  ["ratio", "Коэффициент роста", 1.01, 3],
] as const;
export function RankingPanel({ data, busy, save, setXP }: Props) {
  const [selectedTab, go] = useModuleTab("ranking");
  const tab = selectedTab;
  const [draft, set] = useState<Ranking>();
  const [photo, image] = useState<string>();
  const [reading, read] = useState(false);
  const [message, notify] = useState("");
  const [user, select] = useState("");
  const [amount, number] = useState(0);
  const [result, report] = useState("");
  const userName = useName(user);
  const r = draft ?? data.ranking;
  const dirty = !!draft || photo !== undefined;
  function change(patch: Partial<Ranking>) {
    set({ ...r, ...patch });
    notify("");
  }
  function reset() {
    set(undefined);
    image(undefined);
    notify("");
  }
  const example = data.leaders[0] ?? { name: "Mira", xp: 370 };
  const preview = progress(example.xp, {
    ...r,
    base: Math.max(1, r.base),
    ratio: Math.max(1.01, r.ratio),
  });
  const levels = Array.from({ length: 5 }, (_, i) =>
    cost(i, {
      ...r,
      base: Math.max(1, r.base),
      ratio: Math.max(1.01, r.ratio),
    }),
  );
  function field(index: number, unit: string) {
    const [key, label, min, max] = fields[index];
    const Symbol = [
      SlidersHorizontal,
      Clock,
      Mic,
      ChartNoAxesColumn,
      TrendingUp,
    ][index];
    const control = (
      <label className="settingRow rateField">
        <Symbol size={17} />
        {label}
        <span>
          <input
            type="number"
            min={min}
            max={max}
            step={key === "ratio" ? 0.01 : 1}
            value={r[key]}
            onChange={(e) => change({ [key]: Number(e.target.value) })}
          />
          <b>{unit}</b>
        </span>
      </label>
    );
    return index < 4 ? (
      <ValueRow
        title={label}
        value={r[key].toLocaleString("ru") + " " + unit}
        icon={Symbol}
      >
        {control}
      </ValueRow>
    ) : (
      control
    );
  }
  const channels = [...data.channels, ...data.voiceChannels];

  return (
    <section className="mod ranking modulePage chapter">
      <ModuleTabs labels={ratingTabs} active={tab} onSelect={go} />
      <JumpList
        links={[
          ["Множители опыта", () => go(1)],
          ["Роли за уровни", () => go(2)],
          ["Карточка /rank", () => go(3)],
          ["Лидеры по опыту", () => go(4)],
        ]}
        title="Опыт и награды"
        tip="При изменении скорости роста уровни пересчитаются. Участники сохранят накопленный опыт."
      />
      <div className="chapterBody">
        {tab !== 0 && (
          <h2 className="chapterTitle">
            {tab >= 4 ? ratingTabs[tab] : moduleTabs.ranking[tab]}
          </h2>
        )}
        <div hidden={tab !== 0}>
          <h2>Начисление опыта</h2>
          <p>Опыт за сообщения и разговоры на сервере</p>
          <label className="settingRow check ratingSwitch24">
            <SlidersHorizontal size={17} />
            Рейтинг и команды
            <input
              type="checkbox"
              aria-label="Включить рейтинг"
              checked={r.enabled}
              onChange={(e) => change({ enabled: e.target.checked })}
            />
          </label>
          {field(0, "XP")}
          {field(1, "сек")}
          {field(2, "XP")}
          {field(3, "XP")}
          <Detail caption="Рост уровней" className="rowDetails">
            <summary>
              <TrendingUp size={17} />
              Скорость роста уровней
              <span className="rowValue24">
                ×{r.ratio.toLocaleString("ru")}
              </span>
            </summary>

            {field(4, "×")}
            <div className="levelBars">
              {levels.map((n, i) => (
                <div key={i}>
                  <span>
                    {i} → {i + 1}
                  </span>
                  <i>
                    <b style={{ width: (100 * n) / levels[4] + "%" }} />
                  </i>
                  <strong>{n.toLocaleString("ru")} XP</strong>
                </div>
              ))}
            </div>
            <small>
              После сохранения уровни пересчитаются. Накопленный опыт останется.
            </small>
          </Detail>
          <button className="settingRow drill" onClick={() => go(2)}>
            Роли за уровни
            <span>
              {r.rewards.length
                ? "Назначено · " + r.rewards.length
                : "Настроить"}
            </span>
          </button>
        </div>
        <div hidden={tab !== 1}>
          <h3>Множители</h3>
          <p>
            Если совпало несколько правил, применяется наибольший множитель.
            Пустая дата отключает ограничение по времени.
          </p>
          {r.multipliers.map((m, i) => {
            const update = (patch: Partial<typeof m>) =>
              change({
                multipliers: r.multipliers.map((x, j) =>
                  i === j ? { ...x, ...patch } : x,
                ),
              });
            return (
              <Detail key={i} caption="Множитель опыта">
                <summary>
                  <span>
                    {
                      {
                        all: "Все участники",
                        role: "Роль",
                        channel: "Канал",
                        user: "Участник",
                      }[m.kind]
                    }
                  </span>
                  <span className="rowValue24">×{m.factor}</span>
                </summary>
                <div className="xpLine">
                  <select
                    value={m.kind}
                    aria-label="Цель"
                    onChange={(e) =>
                      update({ kind: e.target.value as typeof m.kind, id: "" })
                    }
                  >
                    <option value="all">Все</option>
                    <option value="role">Роль</option>
                    <option value="channel">Канал</option>
                    <option value="user">Участник</option>
                  </select>
                  {m.kind === "user" ? (
                    <Single
                      kind="Участники"
                      label="Участник"
                      value={m.id}
                      change={(id) => update({ id })}
                    />
                  ) : (
                    m.kind !== "all" && (
                      <select
                        value={m.id}
                        aria-label="Канал или роль"
                        onChange={(e) => update({ id: e.target.value })}
                      >
                        <option value="">Выбрать</option>
                        {(m.kind === "role" ? data.roles : channels).map(
                          (x) => (
                            <option key={x.id} value={x.id}>
                              {x.name}
                            </option>
                          ),
                        )}
                      </select>
                    )
                  )}
                  <label>
                    ×{" "}
                    <input
                      type="number"
                      min={0}
                      step={0.1}
                      max={10}
                      value={m.factor}
                      onChange={(e) =>
                        update({ factor: Number(e.target.value) })
                      }
                    />
                  </label>
                  <label>
                    До{" "}
                    <input
                      type="datetime-local"
                      value={
                        m.until
                          ? new Date(
                              m.until -
                                new Date(m.until).getTimezoneOffset() * 60000,
                            )
                              .toISOString()
                              .slice(0, 16)
                          : ""
                      }
                      onChange={(e) =>
                        update({ until: Date.parse(e.target.value) || 0 })
                      }
                    />
                  </label>
                  <button
                    onClick={(e) => {
                      e.currentTarget.closest("dialog")?.close();
                      change({
                        multipliers: r.multipliers.filter((_, j) => i !== j),
                      });
                    }}
                  >
                    Убрать
                  </button>
                </div>
              </Detail>
            );
          })}
          <button
            disabled={r.multipliers.length >= 20}
            onClick={() =>
              change({
                multipliers: [
                  ...r.multipliers,
                  { kind: "all", factor: 2, id: "", until: 0 },
                ],
              })
            }
          >
            + Множитель
          </button>
        </div>
        <div hidden={tab !== 2}>
          <h3>Роли за уровни</h3>
          <p>
            После сохранения новую награду получат все участники, которые уже
            достигли нужного уровня или превысили его. При снижении уровня
            остаются у участника.
          </p>
          {!data.assignable.length && <p role="status">{data.roleHint}</p>}
          {r.rewards.map((item, i) => {
            const update = (patch: Partial<typeof item>) =>
              change({
                rewards: r.rewards.map((x, j) =>
                  i === j ? { ...x, ...patch } : x,
                ),
              });
            return (
              <Detail key={i} caption="Награда за уровень">
                <summary>
                  <span>Уровень {item.level}</span>
                  <span className="rowValue24">
                    {data.assignable.find((x) => x.id === item.role)?.name ??
                      "Выбрать роль"}
                  </span>
                </summary>
                <div className="xpLine">
                  <label>
                    Уровень{" "}
                    <input
                      type="number"
                      min={1}
                      value={item.level}
                      onChange={(e) =>
                        update({ level: Number(e.target.value) })
                      }
                    />
                  </label>
                  <select
                    value={item.role}
                    aria-label="Награда"
                    onChange={(e) => update({ role: e.target.value })}
                  >
                    <option value="">Выбрать роль</option>
                    {data.assignable.map((x) => (
                      <option value={x.id} key={x.id}>
                        {x.name}
                      </option>
                    ))}
                  </select>
                  <button
                    onClick={(e) => {
                      e.currentTarget.closest("dialog")?.close();
                      change({ rewards: r.rewards.filter((_, j) => i !== j) });
                    }}
                  >
                    Убрать
                  </button>
                </div>
              </Detail>
            );
          })}
          <button
            disabled={r.rewards.length >= 20 || !data.assignable.length}
            onClick={() =>
              change({ rewards: [...r.rewards, { role: "", level: 5 }] })
            }
          >
            + Награда
          </button>
        </div>
        <div hidden={tab !== 3}>
          <h3>Карточка /rank</h3>
          <Detail>
            <summary>Личный баннер</summary>
            <p>
              Свой фон участник задаёт через /banner set. Команда /banner reset
              возвращает общий фон.
            </p>
          </Detail>
          <div
            className="xpCard"
            style={{
              backgroundColor: r.background,
              backgroundImage: photo
                ? "linear-gradient(#08091699,#08091699),url(data:image/jpeg;base64," +
                  photo +
                  ")"
                : "linear-gradient(120deg,#080916aa," + r.accent + "44)",
            }}
          >
            <h2>
              <span style={{ backgroundColor: r.accent }}>
                {data.leaderAvatar ? (
                  <img src={data.leaderAvatar} alt="" />
                ) : (
                  Array.from(example.name)[0]
                )}
              </span>
              {example.name}
            </h2>
            <p>
              Уровень {preview.level} · {example.xp} XP
            </p>
            <div>
              <div
                style={{
                  background: r.accent,
                  width: (100 * preview.current) / preview.needed + "%",
                }}
              />
            </div>
            {preview.current} / {preview.needed} XP
          </div>
          <Detail caption="Цвет карточки">
            <summary>
              Цвет карточки<span className="rowValue24">{r.accent}</span>
            </summary>
            <label>
              Акцент
              <input
                type="color"
                value={r.accent}
                onChange={(e) => change({ accent: e.target.value })}
              />
            </label>
            <label>
              Фон
              <input
                type="color"
                value={r.background}
                onChange={(e) => change({ background: e.target.value })}
              />
            </label>
          </Detail>
          <div className="xpLine">
            <label>
              Свой фон
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                disabled={reading || busy}
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (!file) return;
                  read(true);
                  try {
                    image(await crop(file));
                    notify("");
                  } catch {
                    notify(
                      "Не удалось загрузить изображение. Выберите PNG, JPEG или WebP до 8 МБ.",
                    );
                  } finally {
                    read(false);
                  }
                }}
              />
            </label>
            {(photo ?? data.hasPhoto) && (
              <button onClick={() => image("")}>Убрать фото</button>
            )}
          </div>
          {data.hasPhoto && photo === undefined && (
            <p>
              В Discord используется сохранённый фон. Здесь показана палитра.
            </p>
          )}
        </div>
        <div className="actions saveDock" hidden={!dirty && tab >= 4}>
          <Back onClick={() => (tab ? go(0) : jump(""))} />
          <button
            data-save=""
            className="primary"
            disabled={!dirty || busy || reading}
            onClick={async () => {
              try {
                validate(r);
                await save(r, photo);
                reset();
                notify("Настройки сохранены");
              } catch (e) {
                notify(e instanceof Error ? e.message : "Ошибка сохранения");
              }
            }}
          >
            Сохранить
          </button>
          <button
            hidden={!dirty}
            disabled={busy || reading || !dirty}
            onClick={reset}
          >
            Отмена
          </button>
        </div>
        <output>{message}</output>
        <div hidden={tab < 4}>
          <div hidden={tab !== 5}>
            {data.ranking.enabled && (
              <>
                <h3>Время в голосовых каналах · топ-10</h3>
                <small>
                  С версии 0.20.2 время идёт только для участников с включённым
                  микрофоном и звуком, если таких в канале минимум двое. Боты и
                  AFK-канал исключены. Прошлые итоги сохранены. Обновление
                  примерно каждые 30 секунд.
                </small>
                {!data.voiceLeaders?.length && (
                  <p>Пока нет сохранённого времени.</p>
                )}
                {data.voiceLeaders?.map((row, i) => (
                  <div key={row.id}>
                    #{i + 1} {row.name} · {formatVoiceTime(row.ms)}
                  </div>
                ))}
              </>
            )}
          </div>
          <div hidden={tab !== 4}>
            <h3>Лидеры по опыту</h3>
            <small>
              /top показывает лидеров. Для команд /level и /xp give нужно право
              «Управлять сервером».
            </small>
            {!data.leaders.length && (
              <p>Здесь появятся первые участники с опытом.</p>
            )}
            {data.leaders.map((x, i) => (
              <button
                className="project"
                key={x.id}
                onClick={() => {
                  select(x.id);
                  number(x.xp);
                  if (data.ranking.enabled) go(6);
                  report("");
                }}
              >
                #{i + 1} {x.name} · ур. {progress(x.xp, data.ranking).level} ·{" "}
                {x.xp} XP
              </button>
            ))}
          </div>
          <div hidden={tab !== 6}>
            {data.ranking.enabled && (
              <>
                <h3>Установить опыт</h3>
                <div className="xpLine">
                  <Single
                    kind="Участники"
                    label="Участник"
                    value={user}
                    change={select}
                  />
                  <input
                    aria-label="Итого XP"
                    type="number"
                    min={0}
                    max={maxXP}
                    value={amount}
                    onChange={(e) => number(Number(e.target.value))}
                  />
                  <button
                    disabled={busy || dirty || !user}
                    onClick={async () => {
                      if (
                        !(await ask(
                          "Установить " +
                            amount +
                            " XP участнику " +
                            userName +
                            "? При повышении могут быть выданы роли.",
                        ))
                      )
                        return;
                      try {
                        await setXP(user, amount);
                        report("Опыт обновлён");
                      } catch (e) {
                        report(e instanceof Error ? e.message : "Ошибка");
                      }
                    }}
                  >
                    Применить
                  </button>
                </div>
                <output>{result}</output>
              </>
            )}
            {tab > 4 && !data.ranking.enabled && (
              <p>Включите рейтинг в разделе начисления опыта.</p>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
