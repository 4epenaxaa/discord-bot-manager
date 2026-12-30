import type { Identity, ProfilePatch } from "../shared/bot";

export function profileBody(changes: ProfilePatch) {
  const result: ProfilePatch = {};
  if (changes.username !== undefined) {
    const name = changes.username.trim();
    if (
      Array.from(name).length < 2 ||
      Array.from(name).length > 32 ||
      /[\x00-\x1f]/.test(name)
    )
      throw Error("Имя должно содержать от 2 до 32 символов.");
    result.username = name;
  }
  if (changes.avatar !== undefined) {
    const image = changes.avatar;
    if (
      image !== null &&
      (typeof image !== "string" ||
        image.length > 1500000 ||
        !/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(image))
    )
      throw Error("Выберите другой файл аватара.");
    result.avatar = image;
  }
  if (!Object.keys(result).length) throw Error("Нет изменений.");
  return result;
}

export async function discordProfile(
  token: string,
  request = fetch,
  changes?: ProfilePatch,
): Promise<Identity> {
  if (!/^[A-Za-z0-9._-]{30,256}$/.test(token))
    throw Error("Проверьте формат токена бота.");
  const response = await request("https://discord.com/api/v10/users/@me", {
    method: changes ? "PATCH" : "GET",
    headers: {
      Authorization: "Bot " + token,
      ...(changes ? { "Content-Type": "application/json" } : {}),
    },
    body: changes ? JSON.stringify(profileBody(changes)) : undefined,
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  }).catch(() => null);
  if (response?.status === 401)
    throw Error("Discord отклонил токен. Проверьте его в разделе Bot.");
  if (response?.status === 429) {
    const info = await response.json().catch(() => null);
    throw Error(
      "Discord ограничил частоту изменений. " +
        (Number.isFinite(info?.retry_after)
          ? "Повторите через " + Math.ceil(info.retry_after) + " с."
          : "Попробуйте позже."),
    );
  }
  if (response?.status === 400) {
    const info = await response.json().catch(() => null);
    throw Error(
      info?.errors?.username
        ? "Discord отклонил имя. Укажите другое имя или повторите позже."
        : info?.errors?.avatar
          ? "Discord отклонил аватар. Попробуйте другое изображение."
          : "Discord отклонил изменения профиля.",
    );
  }
  if (!response?.ok) throw Error("Discord недоступен. Повторите позже.");
  const user = await response.json().catch(() => null);
  if (
    !user?.bot ||
    !/^\d{16,22}$/.test(user.id) ||
    typeof user.username !== "string"
  )
    throw Error("Не удалось подтвердить бота.");
  return {
    id: user.id,
    name: user.username,
    avatar: user.avatar
      ? "https://cdn.discordapp.com/avatars/" +
        user.id +
        "/" +
        user.avatar +
        ".png?size=128"
      : null,
  };
}
