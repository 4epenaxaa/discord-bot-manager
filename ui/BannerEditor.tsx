import { Detail } from "./next/Detail";
import { Single } from "./Picker";
import { ask } from "./ask";
import { useState } from "react";
import type { Design, Layer } from "../shared/people";
import { design, layer, presets, substitute } from "../shared/banner";
import { example } from "../shared/studioText";
function Upload({ set }: { set: (s: string) => void }) {
  return (
    <input
      type="file"
      accept="image/png,image/jpeg"
      onChange={async (e) => {
        const f = e.target.files?.[0];
        if (!f) return;
        try {
          const img = await createImageBitmap(f),
            c = document.createElement("canvas"),
            ratio = Math.min(1, 1600 / Math.max(img.width, img.height));
          c.width = img.width * ratio;
          c.height = img.height * ratio;
          c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
          img.close();
          set(c.toDataURL());
        } catch {
          alert("Не удалось прочитать изображение");
        }
      }}
    />
  );
}
export function BannerEditor({
  rows,
  set,
  preview,
  src,
}: {
  rows: Design[];
  set: (a: Design[]) => void;
  preview: (d: Design, u: string) => void;
  src?: string;
}) {
  const [layers, showLayers] = useState(false);
  const [index, pick] = useState(0),
    [i, select] = useState(0),
    [user, person] = useState("");
  const d = rows[index],
    l = d?.layers[i];
  function change(p: Partial<Design>) {
    set(rows.map((x, j) => (j === index ? { ...d, ...p } : x)));
  }
  function patch(p: Partial<Layer>) {
    change({ layers: d.layers.map((x, j) => (j === i ? { ...l, ...p } : x)) });
  }
  function move(k: number) {
    const a = d.layers.slice();
    a.splice(k, 0, ...a.splice(i, 1));
    change({ layers: a });
    select(k);
  }
  return (
    <>
      <Detail id="bannerLibrary" caption="Библиотека шаблонов">
        <summary>Шаблоны · {d?.name || "Создать баннер"}</summary>
        <p>Создать из заготовки</p>
        {presets.map(([n], k) => (
          <button
            key={n}
            onClick={() => {
              showLayers(false);
              pick(rows.length);
              select(0);
              set([
                ...rows,
                { ...design(k), name: n + " " + (rows.length + 1) },
              ]);
            }}
          >
            ＋ {n}
          </button>
        ))}
        <hr />
        {rows.map((x, j) => (
          <button
            key={j}
            aria-pressed={index === j}
            onClick={() => {
              showLayers(false);
              pick(j);
              select(0);
            }}
          >
            {x.name}
          </button>
        ))}
        {d && (
          <label>
            Название
            <input
              value={d.name}
              onChange={(e) => change({ name: e.target.value })}
            />
          </label>
        )}
      </Detail>
      {d && (
        <>
          <div
            style={{
              position: "relative",
              overflow: "hidden",
              aspectRatio: Math.max(1, d.width) + "/" + Math.max(1, d.height),
              width:
                "min(100%, " +
                (240 * Math.max(1, d.width)) / Math.max(1, d.height) +
                "px)",
              margin: "12px auto",
              borderRadius: 10,
              containerType: "inline-size",
              background: d.background
                ? "url(" + d.background + ") center / 100% 100%"
                : "linear-gradient(125deg," + d.from + "," + d.to + ")",
            }}
          >
            <div
              style={{
                position: "absolute",
                inset: 0,
                background: "black",
                opacity: d.shade / 100,
              }}
            />
            {d.layers.map((x, j) => (
              <div
                key={j}
                onPointerDown={(e) => {
                  select(j);
                  e.currentTarget.setPointerCapture(e.pointerId);
                }}
                onPointerMove={(e) => {
                  if (
                    i !== j ||
                    !e.currentTarget.hasPointerCapture(e.pointerId)
                  )
                    return;
                  const r =
                    e.currentTarget.parentElement!.getBoundingClientRect();
                  patch({
                    x: Math.round(x.x + (e.movementX * d.width) / r.width),
                    y: Math.round(x.y + (e.movementY * d.height) / r.height),
                  });
                }}
                style={{
                  position: "absolute",
                  left: (x.x * 100) / d.width + "%",
                  top: (x.y * 100) / d.height + "%",
                  whiteSpace: "nowrap",
                  touchAction: "none",
                  cursor: "move",
                  userSelect: "none",
                  outline: i === j ? "1px dashed white" : "",
                  color: x.color,
                  opacity: x.opacity / 100,
                  font: "bold " + (x.size * 100) / d.width + "cqw " + x.font,
                  filter: x.shadow ? "drop-shadow(0 3px 4px #111)" : "",
                  ...(x.kind !== "text"
                    ? {
                        width: (x.size * 100) / d.width + "%",
                        aspectRatio: "1",
                        borderRadius: x.round ? "50%" : "0",
                        background:
                          x.kind === "image" && x.value
                            ? "url(" + x.value + ") center / cover"
                            : "#656896",
                        border: x.stroke + "px solid " + x.color,
                      }
                    : {
                        WebkitTextStroke:
                          (x.stroke * 100) / d.width + "cqw #111",
                      }),
                }}
              >
                {x.kind === "text"
                  ? substitute(x.value, example("Сервер", 152, ""))
                  : x.kind === "avatar"
                    ? "☺"
                    : ""}
              </div>
            ))}
          </div>
          <button
            data-layers
            data-inspect={layers ? undefined : "Слои баннера"}
            data-return={layers ? true : undefined}
            onClick={() => showLayers(!layers)}
          >
            {layers ? "← Баннер" : "Слои баннера · " + d.layers.length}
          </button>
          <Detail id="bannerBackground">
            <summary>Фоновое изображение</summary>
            <Upload set={(background) => change({ background })} />
            <button onClick={() => change({ background: "" })}>
              Убрать фон
            </button>
          </Detail>
          {!layers ? (
            <>
              <Detail caption="Размер и цвета">
                <summary>
                  Размер и цвета · {d.width} × {d.height}
                </summary>
                <div className="grid17">
                  {(["width", "height", "shade", "from", "to"] as const).map(
                    (k, j) => (
                      <label key={k}>
                        {
                          [
                            "Ширина",
                            "Высота",
                            "Затемнение %",
                            "Цвет 1",
                            "Цвет 2",
                          ][j]
                        }
                        <input
                          type={j < 3 ? "number" : "color"}
                          value={d[k]}
                          onChange={(e) =>
                            change({
                              [k]:
                                j < 3 ? Number(e.target.value) : e.target.value,
                            })
                          }
                        />
                      </label>
                    ),
                  )}
                </div>
              </Detail>
            </>
          ) : (
            <>
              <hr />
              {(["text", "avatar", "image"] as const).map((k, j) => (
                <button
                  key={k}
                  onClick={() => {
                    select(d.layers.length);
                    change({ layers: [...d.layers, layer(k)] });
                  }}
                >
                  ＋ {["Текст", "Аватар", "Логотип"][j]}
                </button>
              ))}
              <p>Слои · перетаскивайте мышью</p>
              {d.layers.map((x, j) => (
                <button
                  key={j}
                  aria-pressed={i === j}
                  onClick={() => select(j)}
                >
                  {j + 1} ·{" "}
                  {x.kind === "text"
                    ? x.value.slice(0, 20)
                    : x.kind === "avatar"
                      ? "Аватар"
                      : "Лого"}
                </button>
              ))}
              {l && (
                <Detail>
                  <summary>Слой баннера</summary>
                  {l.kind === "text" && (
                    <>
                      <input
                        value={l.value}
                        onChange={(e) => patch({ value: e.target.value })}
                      />
                      <select
                        value={l.font}
                        onChange={(e) => patch({ font: e.target.value })}
                      >
                        {[
                          "Arial",
                          "Georgia",
                          "Verdana",
                          "Courier New",
                          "Segoe UI",
                          "sans-serif",
                        ].map((f) => (
                          <option key={f}>{f}</option>
                        ))}
                      </select>
                    </>
                  )}
                  {l.kind === "image" && (
                    <Upload set={(value) => patch({ value })} />
                  )}
                  <div className="grid17">
                    {(
                      ["x", "y", "size", "opacity", "stroke", "color"] as const
                    ).map((k, j) => (
                      <label key={k}>
                        {
                          [
                            "X",
                            "Y",
                            "Размер",
                            "Видимость %",
                            "Обводка",
                            "Цвет",
                          ][j]
                        }
                        <input
                          type={j === 5 ? "color" : "number"}
                          value={l[k]}
                          onChange={(e) =>
                            patch({
                              [k]:
                                j === 5
                                  ? e.target.value
                                  : Number(e.target.value),
                            })
                          }
                        />
                      </label>
                    ))}
                  </div>
                  <button
                    aria-pressed={l.shadow}
                    onClick={() => patch({ shadow: !l.shadow })}
                  >
                    Тень
                  </button>
                  {l.kind !== "text" && (
                    <button
                      aria-pressed={l.round}
                      onClick={() => patch({ round: !l.round })}
                    >
                      Круг
                    </button>
                  )}
                  <button disabled={!i} onClick={() => move(i - 1)}>
                    Ниже
                  </button>
                  <button
                    disabled={i === d.layers.length - 1}
                    onClick={() => move(i + 1)}
                  >
                    Выше
                  </button>
                  <button
                    onClick={() => {
                      select(0);
                      change({ layers: d.layers.filter((_, j) => i !== j) });
                    }}
                  >
                    Удалить слой
                  </button>
                </Detail>
              )}
            </>
          )}
          <Single
            kind="Участники"
            label="Участник для предпросмотра (необязательно)"
            value={user}
            change={person}
          />
          <button data-preview-banner onClick={() => preview(d, user)}>
            Предпросмотр PNG
          </button>
          <button
            onClick={async () => {
              if (await ask("Удалить баннер?")) {
                showLayers(false);
                set(rows.filter((_, j) => j !== index));
                pick(0);
                select(0);
              }
            }}
          >
            Удалить баннер
          </button>
          {src && (
            <img alt="Предпросмотр PNG" style={{ width: "100%" }} src={src} />
          )}
        </>
      )}
    </>
  );
}
