import { inform } from "./ask";
import { confirmAction } from "./ask";
import { Detail } from "./next/Detail";

import { useState, useRef } from "react";
import {
  blank,
  type StudioPage,
  type StudioTask,
  type Letter,
} from "../shared/studio";
import type { Update } from "./Studio";
export function Images({
  d,
  update,
  page,
  send,
  tell,
}: {
  d: Letter;
  update: Update;
  page: StudioPage;
  send: (task: StudioTask) => Promise<StudioPage | undefined>;
  tell: (s: string) => void;
}) {
  const [src, show] = useState(""),
    [name, title] = useState(""),
    [slot, place] = useState("file"),
    [zoom, scale] = useState(1),
    [x, left] = useState(50),
    [y, top] = useState(50);
  const img = useRef<HTMLImageElement>(null);
  function load(data: string, label: string) {
    show(data);
    title(label);
    scale(1);
    left(50);
    top(50);
  }
  function open(file?: File) {
    if (!file) return;
    if (!/^image\/(png|jpeg|gif)$/.test(file.type) || file.size > 8388608) {
      void inform("asset");
      tell("Выберите JPG, GIF или PNG до 8 МиБ.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => load(String(reader.result), file.name);
    reader.onerror = () => {
      void inform("asset");
      tell("Не удалось прочитать файл.");
    };
    reader.readAsDataURL(file);
  }
  function crop() {
    const el = img.current;
    if (!el?.naturalWidth) return;
    const w = el.naturalWidth / zoom,
      h = el.naturalHeight / zoom,
      canvas = document.createElement("canvas"),
      ratio = Math.min(1, 2048 / Math.max(w, h));
    canvas.width = Math.max(1, Math.round(w * ratio));
    canvas.height = Math.max(1, Math.round(h * ratio));
    canvas
      .getContext("2d")!
      .drawImage(
        el,
        ((el.naturalWidth - w) * x) / 100,
        ((el.naturalHeight - h) * y) / 100,
        w,
        h,
        0,
        0,
        canvas.width,
        canvas.height,
      );
    load(canvas.toDataURL("image/png"), name);
  }
  function apply() {
    if (slot === "file") update({ ...d, attachments: [...d.attachments, src] });
    else {
      const [i, k] = slot.split(":");
      update({
        ...d,
        cards: d.cards.map((c, index) =>
          index === Number(i) ? { ...c, [k]: src } : c,
        ),
      });
    }
  }
  return (
    <Detail
      className="media15"
      pageName="Изображения"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        open(e.dataTransfer.files[0]);
      }}
      onPaste={(e) => {
        if (e.clipboardData.files.length) {
          e.preventDefault();
          open(e.clipboardData.files[0]);
        }
      }}
    >
      <summary>Изображения и вложения · {d.attachments.length}</summary>
      <Detail>
        <summary>Добавить изображение</summary>
        <div tabIndex={0} className="drop15">
          Перетащите изображение сюда или нажмите здесь и вставьте через Ctrl+V
          <input
            type="file"
            accept="image/png,image/jpeg,image/gif"
            onChange={(e) => {
              open(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </div>
      </Detail>
      {src && (
        <>
          <div style={{ overflow: "hidden" }}>
            <img
              ref={img}
              alt="Обрезка"
              style={{
                width: "100%",
                display: "block",
                transform: "scale(" + zoom + ")",
                transformOrigin: x + "% " + y + "%",
              }}
              src={src}
            />
          </div>
          <label>
            Масштаб
            <input
              type="range"
              min={1}
              max={5}
              step={0.1}
              value={zoom}
              onChange={(e) => scale(+e.target.value)}
            />
          </label>
          <div className="pair15">
            <label>
              По горизонтали
              <input
                type="range"
                value={x}
                onChange={(e) => left(+e.target.value)}
              />
            </label>
            <label>
              По вертикали
              <input
                type="range"
                value={y}
                onChange={(e) => top(+e.target.value)}
              />
            </label>
          </div>
          <button onClick={crop}>Обрезать в PNG</button>
          <label>
            Название
            <input value={name} onChange={(e) => title(e.target.value)} />
          </label>
          <button
            onClick={() =>
              send({
                op: "asset",
                doc: { ...blank(), attachments: [src] },
                name,
                folder: "",
                channel: "",
                target: "post",
              })
            }
          >
            В библиотеку
          </button>
          <Detail>
            <summary>Куда вставить</summary>
            <select
              aria-label="Куда вставить"
              value={slot}
              onChange={(e) => place(e.target.value)}
            >
              <option value="file">Отдельное вложение</option>
              {d.cards.flatMap((_, i) =>
                ["image", "thumbnail", "icon", "footerIcon"].map((k, j) => (
                  <option key={i + k} value={i + ":" + k}>
                    Embed {i + 1} ·{" "}
                    {["Баннер", "Миниатюра", "Автор", "Подпись"][j]}
                  </option>
                )),
              )}
            </select>
          </Detail>
          <button
            disabled={
              slot === "file"
                ? d.attachments.length >= 10
                : Number(slot.split(":")[0]) >= d.cards.length
            }
            onClick={apply}
          >
            Вставить изображение
          </button>
        </>
      )}
      {d.attachments.map((_, i) => (
        <button
          key={i}
          onClick={() =>
            update({
              ...d,
              attachments: d.attachments.filter((_, n) => n !== i),
            })
          }
        >
          Убрать файл {i + 1}
        </button>
      ))}
      <Detail>
        <summary>Библиотека изображений</summary>
        {!page.entries.some((x) => x.kind === "asset") && (
          <p>Загрузите изображение и сохраните его в библиотеку.</p>
        )}
        {page.entries
          .filter((x) => x.kind === "asset")
          .map((a) => (
            <div className="tools15" key={a.id}>
              <button
                onClick={async () => {
                  const r = await send({ op: "load", kind: "asset", id: a.id });
                  if (r?.doc?.attachments[0])
                    load(r.doc.attachments[0], a.name);
                }}
              >
                {a.name}
              </button>
              <button
                onClick={async () =>
                  (await confirmAction("asset")) &&
                  send({ op: "remove", kind: "asset", id: a.id })
                }
              >
                Удалить
              </button>
            </div>
          ))}
      </Detail>
    </Detail>
  );
}
