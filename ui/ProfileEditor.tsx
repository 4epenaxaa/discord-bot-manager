import { Detail } from "./next/Detail";
import { inform } from "./ask";
import { useState, useRef } from "react";
import { Bot, Pencil } from "lucide-react";
import type { Identity, ProfilePatch } from "../shared/bot";

async function avatarPreview(file: File) {
  if (
    !["image/png", "image/jpeg", "image/webp"].includes(file.type) ||
    file.size > 8 * 1024 * 1024
  )
    throw Error();
  const image = await createImageBitmap(file);
  try {
    const side = Math.min(image.width, image.height);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = Math.min(512, side);
    canvas
      .getContext("2d")!
      .drawImage(
        image,
        (image.width - side) / 2,
        (image.height - side) / 2,
        side,
        side,
        0,
        0,
        canvas.width,
        canvas.height,
      );
    return canvas.toDataURL("image/png");
  } finally {
    image.close();
  }
}

type Props = {
  bot: Identity;
  busy: boolean;
  save: (changes: ProfilePatch) => Promise<void>;
};
export function ProfileEditor({ bot, busy, save }: Props) {
  const modal = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(bot.name);
  const [avatar, setAvatar] = useState(bot.avatar);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [confirming, confirm] = useState(false);
  const changes: ProfilePatch = {};
  if (name.trim() !== bot.name) changes.username = name.trim();
  if (avatar !== bot.avatar) changes.avatar = avatar;
  const blocked = busy || loading;
  function open() {
    setError("");
    confirm(false);
    setName(bot.name);
    setAvatar(bot.avatar);
    modal.current?.showModal();
  }
  async function submit() {
    if (!confirming) {
      confirm(true);
      return;
    }
    try {
      await save(changes);
      modal.current?.close();
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message.split("Error: ").pop()!
          : "Не удалось сохранить профиль.",
      );
      confirm(false);
    }
  }
  return (
    <>
      <button disabled={busy} className="editProfile" onClick={open}>
        <Pencil size={16} />
        Изменить профиль
      </button>
      <dialog
        className="profileEditor"
        ref={modal}
        onCancel={(e) => {
          if (blocked) e.preventDefault();
        }}
      >
        <h2>{confirming ? "Сохранить в Discord?" : "Изменить профиль"}</h2>
        <p>
          Изменения затронут все серверы этого бота. Название проекта и
          серверные никнеймы сохранятся.
        </p>
        <div className="profilePreview">
          {avatar ? (
            <img src={avatar} alt="Предпросмотр аватара" />
          ) : (
            <Bot size={54} />
          )}
          <div>
            <h2>{name.trim() || bot.name}</h2>
          </div>
        </div>
        {!confirming ? (
          <>
            <label>
              Имя бота
              <input
                value={name}
                disabled={blocked}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <Detail>
              <summary>Аватар бота</summary>
              <label>
                Аватар · PNG, JPEG или WebP до 8 МБ
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  disabled={blocked}
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (!file) return;
                    setLoading(true);
                    setError("");
                    try {
                      setAvatar(await avatarPreview(file));
                    } catch {
                      void inform("badAvatar");
                      setError(
                        "Не удалось открыть изображение. Проверьте формат и размер файла.",
                      );
                    } finally {
                      setLoading(false);
                    }
                  }}
                />
              </label>
              {avatar && (
                <button
                  className="link"
                  disabled={blocked}
                  onClick={() => setAvatar(null)}
                >
                  Убрать аватар
                </button>
              )}
              <p>Квадратная область вырезается по центру.</p>
            </Detail>
          </>
        ) : (
          <p>
            {changes.username &&
              "Имя изменится с «" +
                bot.name +
                "» на «" +
                changes.username +
                "». "}
            {changes.avatar !== undefined &&
              (avatar ? "Аватар будет заменён." : "Аватар будет удалён.")}
          </p>
        )}
        {error && <p role="alert">{error}</p>}
        <div className="actions">
          <button
            disabled={blocked}
            onClick={() =>
              confirming ? confirm(false) : modal.current?.close()
            }
          >
            {confirming ? "Назад" : "Отмена"}
          </button>
          <button
            data-save=""
            className="primary"
            disabled={
              blocked ||
              !Object.keys(changes).length ||
              Array.from(name.trim()).length < 2 ||
              Array.from(name.trim()).length > 32
            }
            onClick={submit}
          >
            {busy
              ? "Сохранение…"
              : confirming
                ? "Сохранить в Discord"
                : "Продолжить"}
          </button>
        </div>
      </dialog>
    </>
  );
}
