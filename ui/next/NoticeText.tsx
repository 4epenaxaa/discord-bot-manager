import { useRef, useState } from "react";
import { ChevronRight, X, FileText } from "lucide-react";
import { keys, expand, example } from "../../shared/studioText";
import { blank } from "../../shared/studio";
type Props = {
  value: string;
  farewell: boolean;
  server: string;
  members: number;
  save: (value: string) => void;
};
export function NoticeText({ value, farewell, server, members, save }: Props) {
  const dialog = useRef<HTMLDialogElement>(null),
    area = useRef<HTMLTextAreaElement>(null);
  const [draft, set] = useState(value),
    [preview, show] = useState(false);
  const title = preview
    ? farewell
      ? "Предпросмотр прощания"
      : "Предпросмотр"
    : farewell
      ? "Текст прощания"
      : "Текст приветствия";
  const message = preview
    ? expand({ ...blank(), content: draft }, example(server, members, ""))
        .content
    : "";
  function insert(token: string) {
    const input = area.current;
    if (!input || !token) return;
    const next = input.selectionStart + token.length;
    set(
      draft.slice(0, input.selectionStart) +
        token +
        draft.slice(input.selectionEnd),
    );
    requestAnimationFrame(() => {
      input.focus();
      input.setSelectionRange(next, next);
    });
  }
  return (
    <>
      <button
        type="button"
        className="notice24"
        onClick={() => {
          set(value);
          show(false);
          dialog.current?.showModal();
          area.current?.focus();
        }}
      >
        <FileText size={17} />
        Текст сообщения<span>{value || "Написать"}</span>
        <ChevronRight size={16} />
      </button>
      <dialog className="noticeDialog24" aria-label={title} ref={dialog}>
        <div className="heading24">
          <strong>{title}</strong>
          <button
            type="button"
            aria-label="Закрыть"
            onClick={() => dialog.current?.close()}
          >
            <X size={18} />
          </button>
        </div>
        <textarea
          hidden={preview}
          ref={area}
          aria-label={title}
          value={draft}
          rows={5}
          onChange={(e) => set(e.target.value)}
        />
        <select
          hidden={preview}
          value=""
          aria-label="Вставить переменную"
          onChange={(e) => insert(e.target.value)}
        >
          <option value="" disabled>
            Вставить переменную
          </option>
          {keys(farewell ? "farewell" : "welcome")
            .filter((k) => k !== "{content}")
            .map((v) => (
              <option key={v}>{v}</option>
            ))}
        </select>
        {preview && (
          <>
            <div className="noticeBanner24">
              <FileText size={32} />
              <div>
                <strong>{message || "Нет текста"}</strong>
                <small>{server}</small>
              </div>
            </div>
            <p>{message || "Нет текста"}</p>
          </>
        )}
        <button
          type="button"
          aria-expanded={preview}
          onClick={() => show(!preview)}
        >
          {preview ? "Вернуться к тексту" : "Предпросмотр"}
        </button>

        <div className="actions">
          <button type="button" onClick={() => dialog.current?.close()}>
            <span className="buttonLabel24">Закрыть</span>
          </button>
          <button
            type="button"
            className="primary"
            onClick={() => {
              save(draft);
              dialog.current?.close();
            }}
          >
            <span className="buttonLabel24">Готово</span>
          </button>
        </div>
      </dialog>
    </>
  );
}
