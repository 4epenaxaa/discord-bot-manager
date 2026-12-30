import { ask } from "./ask";
import { Appearance } from "./PostAppearance";
import type { Layout } from "../shared/layout";
import { parseDate } from "../shared/publications";
import React, { useState } from "react";
import type { Choice } from "../shared/modules";
import type { PlanAction, Publication, Draft } from "../shared/publications";
const labels = {
  waiting: "В очереди",
  sending: "Отправляется",
  sent: "Отправлено",
  blocked: "Проверьте канал и права",
  review: "Проверьте доставку в Discord",
};
const repeats = {
  once: "Один раз",
  hour: "Каждый час",
  day: "Ежедневно",
  week: "Еженедельно",
};
export function PublicationsPanel({
  channels,
  roles,
  items,
  busy,
  run,
}: {
  channels: Choice[];
  roles: Choice[];
  items: Publication[];
  busy: boolean;
  run: (action: PlanAction) => Promise<void>;
}) {
  const [channel, select] = useState(""),
    [content, write] = useState(""),
    [date, schedule] = useState(""),
    [period, repeat] = useState<Draft["period"]>("once"),
    [note, show] = useState("");
  const [zone, setZone] = useState(
    Intl.DateTimeFormat().resolvedOptions().timeZone,
  );
  const [layout, design] = useState<Layout>({});
  const upload = React.useRef<HTMLInputElement>(null);
  const [reading, read] = useState(false);
  async function submit(test: boolean) {
    try {
      if (
        test &&
        !(await ask(
          "Отправить тест в выбранный канал Discord без уведомления роли?",
        ))
      )
        return;
      const due = test ? 0 : parseDate(date, zone);
      const selected = Array.from(upload.current?.files ?? []);
      if (
        selected.length > 10 ||
        selected.reduce((sum, f) => sum + f.size, 0) > 8 * 1024 * 1024
      )
        throw Error("До 10 файлов общим размером до 8 МиБ.");
      read(true);
      const files = await Promise.all(
        selected.map(async (file) => new Uint8Array(await file.arrayBuffer())),
      );
      await save({
        action: test ? "test" : "add",
        draft: { channel, content, period, zone, due, layout, files },
      });
    } catch (e) {
      show((e as Error).message);
    } finally {
      read(false);
    }
  }
  async function save(action: PlanAction) {
    show("");
    try {
      await run(action);
      if (action.action === "test") show("Тест отправлен.");
      if (action.action === "add") {
        if (upload.current) upload.current.value = "";
        write("");
        schedule("");
        show("Публикация добавлена в очередь.");
      }
    } catch (e) {
      show(
        e instanceof Error
          ? e.message.split("Error: ").pop()!
          : "Не удалось сохранить задание.",
      );
    }
  }
  return (
    <details className="mod publications">
      <summary>
        Публикации и напоминания ·{" "}
        {items.filter((x) => x.state !== "sent").length}
      </summary>
      <p>
        Время по зоне {zone}. Если бот был выключен, после запуска он отправит
        одно пропущенное сообщение. Уведомление получит только выбранная роль.
      </p>
      <fieldset disabled={busy || reading}>
        <label>
          Канал
          <select value={channel} onChange={(e) => select(e.target.value)}>
            <option value="">Выберите канал</option>
            {channels.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Сообщение · {content.length}/2000
          <textarea
            rows={4}
            maxLength={2000}
            placeholder="Например, сегодня в 19:00 встречаемся в голосовом канале"
            value={content}
            onChange={(e) => write(e.target.value)}
          />
        </label>
        <label>
          Вложения · до 10 файлов и 8 МиБ суммарно
          <input
            type="file"
            multiple
            ref={upload}
            accept=".png,.jpg,.jpeg,.gif,.mp4"
          />
        </label>
        <Appearance
          value={layout}
          change={design}
          roles={roles}
          preview={content}
        />
        <label>
          Часовой пояс
          <select value={zone} onChange={(e) => setZone(e.target.value)}>
            {Array.from(
              new Set([zone, "UTC", ...Intl.supportedValuesOf("timeZone")]),
            ).map((z) => (
              <option key={z}>{z}</option>
            ))}
          </select>
        </label>
        <div className="postTime">
          <label>
            Первая отправка
            <input
              type="datetime-local"
              value={date}
              onChange={(e) => schedule(e.target.value)}
            />
          </label>
          <label>
            Повтор
            <select
              value={period}
              onChange={(e) => repeat(e.target.value as Draft["period"])}
            >
              {Object.entries(repeats).map(([v, n]) => (
                <option value={v} key={v}>
                  {n}
                </option>
              ))}
            </select>
          </label>
        </div>
        <button
          className="primary"
          disabled={!channel || !content.trim() || !date}
          onClick={() => submit(false)}
        >
          Запланировать
        </button>
        <button
          disabled={!channel || !content.trim()}
          onClick={() => submit(true)}
        >
          Отправить тест
        </button>
        {note && <p role="status">{note}</p>}
        {items.map((item) => (
          <div key={item.id} className="postItem">
            <strong>
              {channels.find((c) => c.id === item.channel)?.name ??
                "Канал недоступен"}{" "}
              · {labels[item.state]}{" "}
              {item.attempts && item.state === "waiting"
                ? "· повтор " + item.attempts
                : ""}
            </strong>
            <p>
              {new Date(item.due).toLocaleString("ru", { timeZone: item.zone })}{" "}
              · {item.zone} · {repeats[item.period]}
            </p>
            <div>{item.content}</div>
            {(item.state === "blocked" || item.state === "review") && (
              <button
                onClick={async () => {
                  if (
                    await ask(
                      "Проверьте канал, чтобы не отправить сообщение дважды. Повторить отправку?",
                    )
                  )
                    void save({ action: "retry", id: item.id });
                }}
              >
                Повторить отправку
              </button>
            )}
            <button
              disabled={item.state === "sending"}
              onClick={async () => {
                if (
                  await ask(
                    "Удалить задание? Уже отправленные сообщения останутся в Discord.",
                  )
                )
                  void save({ action: "remove", id: item.id });
              }}
            >
              Удалить
            </button>
          </div>
        ))}
      </fieldset>
    </details>
  );
}
