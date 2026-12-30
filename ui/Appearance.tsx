import { confirmAction } from "./ask";
import { Detail } from "./next/Detail";
import { ThemeTools, defaults, type Look } from "./ThemeTools";
import { Check, Monitor } from "lucide-react";
import { themes, accents, Snapshot, Theme } from "../shared/api";
const labels = {
  amoled: "AMOLED",
  dark: "Тёмная",
  light: "Светлая",
  midnight: "Полночь",
  system: "Как в Windows",
};
export function Appearance({
  look,
  apply,
  state,
  save,
}: {
  look: Look;
  apply: (l: Look) => void;
  state: Snapshot;
  save: (theme: Theme, accent: string) => void;
}) {
  return (
    <>
      <h1>Внешний вид</h1>
      <p>Настройки действуют для всех проектов на этом компьютере.</p>
      <div className="lookGrid">
        <section>
          <Detail caption="Тема приложения">
            <summary>Тема приложения · {labels[state.theme]}</summary>
            <p>Для всех проектов на этом ПК.</p>
            <div className="themes">
              {themes.map((theme) => (
                <button
                  key={theme}
                  aria-pressed={state.theme === theme}
                  onClick={() => save(theme, state.accent)}
                >
                  <div className="sample" data-theme={theme}>
                    <div className="sampleRows">
                      <i />
                      <i />
                      <i />
                    </div>
                    {theme === "system" && <Monitor size={22} />}
                  </div>
                  <span>
                    {labels[theme]}
                    {state.theme === theme && <Check size={17} />}
                  </span>
                </button>
              ))}
            </div>
          </Detail>
          <h2 className="accentTitle">Цвет элементов управления</h2>
          <div className="swatches">
            {accents.map((color, i) => (
              <button
                key={color}
                aria-label={
                  [
                    "Индиго",
                    "Сиреневый",
                    "Мятный",
                    "Голубой",
                    "Розовый",
                    "Оранжевый",
                  ][i]
                }
                aria-pressed={state.accent === color}
                style={{ background: color }}
                onClick={() => save(state.theme, color)}
              >
                {state.accent === color && <Check />}
              </button>
            ))}
          </div>
          <div className="example" aria-label="Пример выбранного оформления">
            <div>
              <b>Предпросмотр</b>
              <p>Цвет кнопок и переключателей.</p>
            </div>
            <span className="primary">Готово</span>
          </div>
        </section>
        <div className="lookActions24">
          <ThemeTools value={look} set={apply} save={save} state={state} />
          <button
            onClick={async () => {
              if (!(await confirmAction("resetLook"))) return;
              apply(defaults);
              save("dark", accents[0]);
            }}
          >
            Вернуть исходный стиль
          </button>
        </div>
      </div>
    </>
  );
}
