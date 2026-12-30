import { inform } from "./ask";
import { Detail, ValueRow } from "./next/Detail";
import React, { useState } from "react";
import { themes, type Snapshot, type Theme } from "../shared/api";
export const defaults = {
  mode: "Тема",
  start: "#191923",
  end: "#42315e",
  opacity: 92,
  blur: 4,
  font: 15,
  scale: 100,
  density: "Обычная",
  motion: true,
  image: "",
};
export type Look = typeof defaults;
const modes = ["Тема", "Цвет", "Градиент", "Изображение"],
  densities = ["Компактная", "Обычная", "Просторная"];
const color = (s: unknown) =>
  typeof s === "string" && /^#[a-f0-9]{6}$/i.test(s);
export function parseLook(raw: string): Look {
  const a = JSON.parse(raw);
  if (
    !a ||
    !modes.includes(a.mode) ||
    !densities.includes(a.density) ||
    !color(a.start) ||
    !color(a.end) ||
    typeof a.motion !== "boolean" ||
    typeof a.image !== "string" ||
    a.image.length > 3000000 ||
    (a.image &&
      !/^data:image\/(png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(a.image))
  )
    throw Error("Некорректная тема");
  for (const [v, min, max] of [
    [a.opacity, 30, 100],
    [a.blur, 0, 24],
    [a.font, 13, 20],
    [a.scale, 80, 125],
  ])
    if (!Number.isInteger(v) || v < min || v > max)
      throw Error("Проверьте параметры темы.");
  return Object.fromEntries(
    Object.keys(defaults).map((k) => [k, a[k]]),
  ) as Look;
}
export function localLook() {
  try {
    return parseLook(localStorage.getItem("appearance20") || "");
  } catch {
    return defaults;
  }
}
export function style(look: Look, accent: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(accent.slice(i, i + 2), 16));
  const bg =
    look.mode === "Градиент"
      ? "linear-gradient(125deg," + look.start + "," + look.end + ")"
      : look.mode === "Изображение" && look.image
        ? 'url("' + look.image + '")'
        : look.mode === "Цвет"
          ? look.start
          : "var(--bg)";
  return {
    "--accent": accent,
    "--contrast": r * 0.299 + g * 0.587 + b * 0.114 < 140 ? "white" : "#151525",
    "--wall": bg,
    "--blur": look.blur + "px",
    "--wash": 100 - look.opacity + "%",
    "--type": look.font + "px",
    "--pad": [12, 18, 26][densities.indexOf(look.density)] + "px",
    "--control": [7, 10, 14][densities.indexOf(look.density)] + "px",
  } as React.CSSProperties;
}
export function ThemeTools({
  state,
  value,
  set,
  save,
}: {
  state: Snapshot;
  value: Look;
  set: (l: Look) => void;
  save: (theme: Theme, accent: string) => void;
}) {
  const [expanded, expand] = useState(false);
  const [message, tell] = useState("");
  async function load(file: File, image: boolean) {
    try {
      if (file.size > (image ? 2100000 : 3200000))
        throw Error("Файл слишком большой.");
      if (image) {
        const reader = new FileReader();
        reader.onload = () => {
          try {
            set(
              parseLook(
                JSON.stringify({
                  ...value,
                  mode: "Изображение",
                  image: reader.result,
                }),
              ),
            );
            tell("");
          } catch {
            tell("Нужен PNG, JPEG или WebP.");
          }
        };
        reader.readAsDataURL(file);
      } else {
        const j = JSON.parse(await file.text());
        if (!themes.includes(j.theme) || !color(j.accent) || j.format !== 1)
          throw Error();
        set(parseLook(JSON.stringify(j.look)));
        save(j.theme, j.accent);
        tell("Тема загружена.");
      }
    } catch {
      void inform("theme");
      tell("Проверьте тип и размер файла темы или изображения.");
    }
  }
  return (
    <section className="themeTools">
      <h2>Оформление рабочего пространства</h2>
      <p>
        Параметры этого ПК сохраняются сразу. Для переноса используйте файл
        темы.
      </p>
      <button
        data-look
        onClick={() => expand(!expanded)}
        aria-expanded={expanded}
      >
        {expanded ? "Свернуть оформление" : "Фон, масштаб и плотность"}
      </button>
      {expanded && (
        <>
          <div className="toolsGrid">
            <ValueRow title="Цвет элементов управления" value={state.accent}>
              <label>
                Свой акцент
                <input
                  type="color"
                  value={state.accent}
                  onChange={(e) => save(state.theme, e.target.value)}
                />
              </label>
            </ValueRow>
            <ValueRow title="Фон рабочего пространства" value={value.mode}>
              <label>
                Фон
                <select
                  data-background
                  value={value.mode}
                  onChange={(e) => set({ ...value, mode: e.target.value })}
                >
                  {modes.map((m) => (
                    <option key={m}>{m}</option>
                  ))}
                </select>
              </label>
              {["Цвет", "Градиент"].includes(value.mode) && (
                <Detail>
                  <summary>Цвета фона</summary>
                  <label>
                    Основной цвет
                    <input
                      type="color"
                      value={value.start}
                      onChange={(e) => set({ ...value, start: e.target.value })}
                    />
                  </label>
                </Detail>
              )}
              {value.mode === "Градиент" && (
                <label>
                  Второй цвет
                  <input
                    type="color"
                    value={value.end}
                    onChange={(e) => set({ ...value, end: e.target.value })}
                  />
                </label>
              )}
              {value.mode === "Изображение" && (
                <Detail>
                  <summary>Фоновое изображение</summary>
                  <label>
                    Изображение до 2 МБ
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void load(f, true);
                      }}
                    />
                  </label>
                </Detail>
              )}
            </ValueRow>
            <ValueRow title="Плотность интерфейса" value={value.density}>
              <label>
                Плотность
                <select
                  value={value.density}
                  onChange={(e) => set({ ...value, density: e.target.value })}
                >
                  {densities.map((m) => (
                    <option key={m}>{m}</option>
                  ))}
                </select>
              </label>
            </ValueRow>
            {(
              [
                ["opacity", "Непрозрачность фона", 30, 100, "%"],
                ["blur", "Размытие", 0, 24, " px"],
                ["font", "Текст", 13, 20, " px"],
                ["scale", "Масштаб", 80, 125, "%"],
              ] as const
            ).map(([k, label, min, max, unit]) => (
              <label key={k}>
                {label} · {value[k]}
                {unit}
                <input
                  type="range"
                  min={min}
                  max={max}
                  value={value[k]}
                  onChange={(e) => set({ ...value, [k]: +e.target.value })}
                />
              </label>
            ))}
            <label className="check">
              <input
                type="checkbox"
                checked={value.motion}
                onChange={(e) => set({ ...value, motion: e.target.checked })}
              />
              Анимации
            </label>
          </div>
        </>
      )}
      <div className="actions">
        <Detail>
          <summary>Экспорт темы</summary>
          <button
            onClick={() => {
              const a = document.createElement("a");
              a.href = URL.createObjectURL(
                new Blob(
                  [
                    JSON.stringify({
                      format: 1,
                      theme: state.theme,
                      accent: state.accent,
                      look: value,
                    }),
                  ],
                  { type: "application/json" },
                ),
              );
              a.download = "DBM-theme.json";
              a.click();
              setTimeout(() => URL.revokeObjectURL(a.href), 30000);
            }}
          >
            Экспорт темы
          </button>
        </Detail>
        <Detail>
          <summary>Импорт темы</summary>
          <label>
            Импорт темы
            <input
              type="file"
              accept=".json"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void load(f, false);
              }}
            />
          </label>
        </Detail>
      </div>
      {value.image && (
        <button onClick={() => set({ ...value, image: "", mode: "Тема" })}>
          Удалить изображение
        </button>
      )}
      <output>{message}</output>
    </section>
  );
}
