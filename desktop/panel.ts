import type { Command, Status } from "../shared/bot";
import type { Host, Login } from "../shared/vps";
import { asOwner, nodePath, quote } from "./runtime";
import { normalize, viaSSH } from "./vps";

export function relay(path: string) {
  return (
    'const s=require("node:net").connect(' +
    JSON.stringify(path) +
    ');s.on("error",()=>process.exit(1));s.setTimeout(95000,()=>process.exit(1));process.stdin.pipe(s,{end:false});process.stdin.on("end",()=>s.write(String.fromCharCode(10)));s.pipe(process.stdout);'
  );
}

type Session = { host: Host; login?: Login; bot: string };
export class Panels {
  private attempted = new Set<number>();
  private pending = new Map<number, Promise<void>>();
  resume(project: number, load: () => Promise<Session>) {
    const current = this.pending.get(project);
    if (current) return current;
    if (this.attempted.has(project)) return Promise.resolve();
    this.attempted.add(project);
    const attempt = load()
      .then(({ host, bot, login }) => {
        if (this.pending.get(project) === attempt)
          this.connect(project, host, bot, login);
      })
      .catch((error) => {
        if (this.pending.get(project) === attempt)
          this.failures.set(
            project,
            "Не удалось подключиться к VPS. " +
              (error instanceof Error ? error.message : "Проверьте SSH."),
          );
      })
      .finally(() => {
        if (this.pending.get(project) === attempt) this.pending.delete(project);
      });
    this.pending.set(project, attempt);
    return attempt;
  }
  private failures = new Map<number, string>();
  private sessions = new Map<number, Session>();
  constructor(private send = viaSSH) {}
  connect(project: number, host: Host, bot: string, login?: Login) {
    this.attempted.add(project);
    this.pending.delete(project);
    this.failures.delete(project);
    this.sessions.set(project, { host: normalize(host), bot, login });
  }
  close(project: number) {
    this.sessions.delete(project);
    this.attempted.add(project);
    this.pending.delete(project);
    this.failures.delete(project);
  }
  sessionLogin(project: number, host: Host) {
    const session = this.sessions.get(project);
    if (
      !session ||
      JSON.stringify(session.host) !== JSON.stringify(normalize(host))
    )
      throw Error("Сеанс SSH изменился. Подключите панель заново.");
    return session.login;
  }
  has(project: number) {
    return this.sessions.has(project);
  }
  async execute(command: Command): Promise<Status> {
    const session = this.sessions.get(command.project);
    if (!session)
      throw Error(
        this.failures.get(command.project) ??
          "Откройте «Личный VPS» и подключите панель по SSH.",
      );
    if (
      ["bind", "start", "stop", "restart", "forget", "feed"].includes(
        command.type,
      )
    )
      throw Error("Эта операция недоступна через панель VPS.");
    if (command.type === "music" && command.music.action === "file")
      throw Error("Для VPS используйте название или ссылку вместо файла с ПК.");
    const { host, bot, login } = session;
    const script = relay("/run/dbm-" + host.instance + "/panel.sock");
    const payload = JSON.stringify({ id: bot, command });
    if (Buffer.byteLength(payload) > 48 * 1024 * 1024)
      throw Error("Запрос превышает 48 МБ.");
    const owner = asOwner(
      host,
      login,
      nodePath + " -e " + quote(script) + " dbm-panel",
      payload,
    );
    let response;
    try {
      const data = await this.send(
        host,
        owner.command,
        owner.input,
        undefined,
        login,
      );
      response = JSON.parse(data);
    } catch (e) {
      const message =
        e instanceof Error && /Ключ сервера|отклонил вход/.test(e.message)
          ? e.message
          : "Нет связи с панелью VPS. Проверьте SSH и службу. Для старой версии нажмите «Проверить службу» → «Обновить».";
      if (this.sessions.get(command.project) === session) {
        this.close(command.project);
        this.failures.set(command.project, message);
      }
      throw Error(message);
    }
    if (this.sessions.get(command.project) !== session)
      throw Error("Сеанс VPS изменился.");
    if (response?.error) throw Error(String(response.error));
    const result = response?.result as Status;
    if (
      !result ||
      !Array.isArray(result.guilds) ||
      (result.bot && result.bot.id !== bot)
    )
      throw Error("Некорректный ответ панели VPS.");
    if (typeof response.media === "string")
      result.media = Buffer.from(response.media, "base64");
    return { ...result, reserved: true, remoteConnected: true };
  }
}
