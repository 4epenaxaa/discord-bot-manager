import type { Host, Login } from "../shared/vps";
import { viaSSH } from "./vps";

export const runtime = "/opt/dbm-node-22.23.4";
export function quote(script: string) {
  return "'" + script.replaceAll("'", "'\\''") + "'";
}

export function asOwner(
  host: Host,
  login: Login | undefined,
  command: string,
  input: string,
) {
  if (host.user === "root") return { command, input };
  if (login?.method !== "password")
    return { command: "sudo -n " + command, input };
  if (/[\r\n\0]/.test(login.password))
    throw Error("Пароль для sudo не должен содержать перевод строки.");
  // Separate sudo input from the application payload, including for cached authentication.
  return {
    command:
      "IFS= read -r pw || exit 1; if ! sudo -n -v 2>/dev/null; then printf '%s\\n' \"$pw\" | sudo -S -p '' -v || exit 1; fi; unset pw; sudo -n " +
      command +
      "; exit $?",
    input: login.password + "\n" + input,
  };
}

const script = `set -eu
export PATH=/usr/bin:/bin
umask 022
[ -d /run/systemd/system ] || { echo systemd; exit 0; }
if [ -e "/opt/dbm-$1/bot-id" ]; then echo installed; exit 0; fi
if [ -e "/opt/dbm-$1" ] || [ -e "/var/lib/dbm-$1" ] || [ -e "/etc/systemd/system/dbm@$1.service" ]; then echo occupied; exit 0; fi
dest=${runtime}
if [ -x "$dest/bin/node" ] && [ -x "$dest/bin/npm" ]; then echo ready; exit 0; fi
if [ -x /usr/bin/node ] && [ -x /usr/bin/npm ] && /usr/bin/node -e 'require("node:sqlite")' 2>/dev/null; then echo ready; exit 0; fi
case "$(uname -m)" in
x86_64) arch=x64; hash=b8492284c76a54baf58d61668dd0e41ee0fc98adabf9503d30f05d08f55b4406 ;;
aarch64|arm64) arch=arm64; hash=f7a1e486dbc8b286847815b477d4fb5e9fb963ed4489c3e1588853d685f589f9 ;;
*) echo unsupported; exit 0 ;;
esac
[ ! -e "$dest" ] || { echo occupied; exit 0; }
tmp=$(mktemp -d /opt/.dbm-runtime.XXXXXXXX)
trap 'rm -rf -- "$tmp"' EXIT
cd "$tmp"
url="https://nodejs.org/dist/v22.23.4/node-v22.23.4-linux-$arch.tar.gz"
if command -v curl >/dev/null; then
 curl -fsS --max-time 150 -o node.tar.gz "$url" || { echo download; exit 0; }
elif command -v wget >/dev/null; then
 wget -q -T 120 -t 1 -O node.tar.gz "$url" || { echo download; exit 0; }
else
 python3 -I -c 'import urllib.request,sys; urllib.request.urlretrieve(sys.argv[1],"node.tar.gz")' "$url" || { echo download; exit 0; }
fi
printf '%s  node.tar.gz\\n' "$hash" | sha256sum -c - --status || { echo checksum; exit 0; }
mkdir bundle
tar --no-same-owner -xzf node.tar.gz --strip-components=1 -C bundle
bundle/bin/node -e 'require("node:sqlite")'
PATH="$tmp/bundle/bin:$PATH" bundle/bin/npm --version >/dev/null
mv -T bundle "$dest"
echo ready`;

export async function prepare(
  host: Host,
  login: Login | undefined,
  send = viaSSH,
) {
  const { command, input } = asOwner(
    host,
    login,
    "/usr/bin/flock -w 180 /run/dbm-runtime.lock /bin/sh -c " +
      quote(script) +
      " dbm " +
      quote(host.instance),
    "\n",
  );
  const reply = (await send(host, command, input, undefined, login))
    .trim()
    .split("\n")
    .at(-1);
  switch (reply) {
    case "ready":
    case "installed":
      return reply;
    case "occupied":
      throw Error(
        "Папка или служба уже существует. Выберите другое имя в дополнительных настройках.",
      );
    case "unsupported":
      throw Error("Поддерживаются серверы x64 и ARM64.");
    case "download":
      throw Error(
        "VPS не смог загрузить Node.js с nodejs.org. Проверьте доступ сервера к интернету.",
      );
    case "checksum":
      throw Error("Контрольная сумма Node.js не совпала. Установка отменена.");
    case "systemd":
      throw Error("Для автозапуска нужен сервер с systemd.");
    default:
      throw Error(
        "Не удалось подготовить Node.js. Проверьте доступ VPS к nodejs.org.",
      );
  }
}
export const nodePath =
  "$(if [ -x " +
  runtime +
  "/bin/node ]; then echo " +
  runtime +
  "/bin/node; else echo /usr/bin/node; fi)";
