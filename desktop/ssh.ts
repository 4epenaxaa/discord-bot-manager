import { Client, type ConnectConfig } from "ssh2";
import { createHash } from "node:crypto";
import type { Host, Login } from "../shared/vps";

export function fingerprint(key: string) {
  return (
    "SHA256:" +
    createHash("sha256")
      .update(Buffer.from(key.split(" ")[1], "base64"))
      .digest("base64")
      .replace(/=+$/, "")
  );
}

function options(h: Host): ConnectConfig {
  return {
    host: h.host,
    port: h.port,
    username: h.user,
    readyTimeout: 12000,
    algorithms: { serverHostKey: ["ssh-ed25519"] },
  };
}

// Stop during key exchange, before user authentication.
export function identify(h: Host): Promise<string> {
  return new Promise((resolve, reject) => {
    const c = new Client();
    const fail = () => {
      reject(Error("Не удалось получить Ed25519. Проверьте адрес и порт SSH."));
      c.destroy();
    };
    const timer = setTimeout(fail, 15000);
    c.on("error", fail).on("close", () => {
      clearTimeout(timer);
      reject(Error("Сервер закрыл подключение."));
    });
    c.connect({
      ...options(h),
      hostVerifier: (key: Buffer) => {
        resolve("ssh-ed25519 " + key.toString("base64"));
        return false;
      },
    });
  });
}

export function executeSSH(
  h: Host,
  login: Login,
  command: string,
  payload?: string,
): Promise<string> {
  if (!login || (login.method !== "password" && login.method !== "file"))
    return Promise.reject(Error("Выберите способ входа SSH."));
  if (
    login.method === "password" &&
    (typeof login.password !== "string" || !login.password)
  )
    return Promise.reject(Error("Введите пароль SSH."));
  if (
    login.method === "file" &&
    (typeof login.key !== "string" ||
      !login.key ||
      Buffer.byteLength(login.key) > 65536)
  )
    return Promise.reject(Error("Выберите приватный ключ OpenSSH до 64 КБ."));
  return new Promise((resolve, reject) => {
    const c = new Client();
    let done = false,
      mismatch = false;
    const finish = (error?: string, result?: string) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (error) reject(Error(error));
      else resolve(result ?? "");
      c.destroy();
    };
    const timer = setTimeout(
      () => finish("Время ожидания SSH истекло. Проверьте состояние VPS."),
      payload ? 360000 : 20000,
    );
    c.on("error", (e: Error & { level?: string }) =>
      finish(
        mismatch
          ? "Ключ сервера изменился. Сверьте его через консоль провайдера."
          : e.level === "client-authentication"
            ? "Сервер отклонил вход. Проверьте логин и разрешённый способ входа."
            : "Ошибка SSH. Проверьте адрес, порт и поддержку Ed25519.",
      ),
    )
      .on("close", () => finish("Соединение с VPS прервано."))
      .once("ready", () => {
        c.exec(command, (err, channel) => {
          if (done) return;
          if (err) return finish("Сервер не разрешил выполнить команду.");
          let out = "",
            stderr = "";
          channel.setEncoding("utf8");
          channel.on("data", (chunk: string) => {
            if (done) return;
            out += chunk;
            if (
              out.length >
              (command.match(/manager\.cjs backup |dbm-owner dbm-sync/)
                ? 365 * 1024 * 1024
                : command.includes(" dbm-panel")
                  ? 50 * 1024 * 1024
                  : 16384)
            )
              finish("Слишком большой ответ VPS.");
          });
          channel.stderr.on("data", (b: Buffer) => {
            if (stderr.length < 4096) stderr += b.toString();
          });
          channel.on("error", () =>
            finish("Не удалось передать запрос по SSH."),
          );
          channel.on("close", (code: number) => {
            if (code !== 0)
              return finish(
                /sudo:|sudoers/.test(stderr)
                  ? "Нужны права root или sudo. Для sudo используется пароль SSH."
                  : "Команда на VPS завершилась ошибкой. Проверьте права и состояние службы.",
              );
            finish(undefined, out);
          });
          channel.end(payload ?? "");
        });
      });
    try {
      c.connect({
        ...options(h),
        hostVerifier: (key: Buffer) => {
          const ok = h.key === "ssh-ed25519 " + key.toString("base64");
          mismatch = !ok;
          if (!ok)
            queueMicrotask(() =>
              finish(
                "Ключ сервера изменился. Сверьте его через консоль провайдера.",
              ),
            );
          return ok;
        },
        ...(login.method === "password"
          ? { password: login.password }
          : {
              privateKey: login.key,
              passphrase: login.passphrase || undefined,
            }),
      });
    } catch {
      finish(
        "Не удалось открыть ключ. Проверьте формат OpenSSH и пароль ключа.",
      );
    }
  });
}
