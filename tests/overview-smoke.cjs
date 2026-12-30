async function exerciseDiagnostics() {
  const api = window.manager,
    original = [api.backup, api.audioCheck, api.bot.vps],
    wait = () => new Promise((r) => setTimeout(r, 70));
  const fail = async () => {
    throw Error("test");
  };
  try {
    const originalCommand = api.bot.command;
    const base = await originalCommand({ type: "status" });
    const refresh = async (state) => {
      api.bot.command = async (t) => {
        if (t.type === "status") return state;
        if (t.type === "music" && t.music.action === "test") return {};
        return originalCommand(t);
      };
      window.dispatchEvent(new Event("dbm-panel"));
      await wait();
      await wait();
    };
    const tab = async (n) => {
      document.querySelectorAll(".diagnosticTabs button")[n].click();
      await wait();
    };
    const openResult = async (index) => {
      const el = document.querySelectorAll(".checkResults .open24")[index];
      el.click();
      await wait();
      const dlg = el.nextElementSibling;
      if (!dlg.open) throw Error("diagnostic state");
      window.record(dlg, "Состояние подключения");
      return dlg;
    };
    Object.defineProperty(document, "hidden", {
      configurable: true,
      value: false,
    });
    try {
      for (const [changes, idx] of [
        [{ phase: "connecting" }, 0],
        [{ phase: "offline" }, 0],
        [{ reserved: true }, 0],
        [{ guilds: [] }, 1],
        [{ guilds: base.guilds.map((g) => ({ ...g, canSend: false })) }, 1],
      ]) {
        await refresh({ ...base, ...changes });
        await tab(1);
        (await openResult(idx)).close();
      }
      for (const available of [false, true]) {
        const data = {
          ...base,
          guilds: base.guilds.map((g) => ({
            ...g,
            music: { ...g.music, channel: "" },
            musicChannels: available ? [{ id: "room", name: "Игровая" }] : [],
          })),
        };
        await refresh(data);
        await tab(4);
        (await openResult(0)).close();
        if (available) {
          const select = document.querySelector(".checkActions select");
          select.value = "room";
          select.dispatchEvent(new Event("change", { bubbles: true }));
          await wait();
          for (const feedback of [0, 1]) {
            const check = select.closest("fieldset").querySelector("button");
            check.click();
            await wait();
            document.querySelector(".ask20[open] .primary").click();
            await wait();
            const dlg = await openResult(0);
            dlg.querySelectorAll(".actions button")[feedback].click();
            await wait();
            window.record(dlg, "Ответ участника");
            dlg.close();
          }
        }
      }
    } finally {
      await refresh(base);
      delete document.hidden;
      api.bot.command = originalCommand;
    }
    for (const [index, name, fn] of [
      [0, "db", async () => ({})],
      [0, "db", fail],
      [1, "codec", async () => 10],
      [1, "codec", fail],
      [2, "remote", async () => ({})],
      [2, "remote", fail],
      [2, "remote", async () => ({ host: {}, remote: { discord: false } })],
      [2, "remote", async () => ({ host: {}, remote: { discord: true } })],
    ]) {
      const tab = index === 2 ? 3 : 2;
      document.querySelectorAll(".diagnosticTabs button")[tab].click();
      await wait();
      if (!index) api.backup = fn;
      else if (index === 1) api.audioCheck = fn;
      else api.bot.vps = fn;
      const check = document.querySelector("[data-test-" + name + "]");
      if (!check?.offsetWidth) throw Error(name);
      check.click();
      await wait();
      const button = document.querySelectorAll(".checkResults .open24")[
        index === 1 ? 1 : 0
      ];
      button.click();
      await wait();
      const modal = button.nextElementSibling;
      if (!modal.open) throw Error(name);
      window.record(modal, "Результат проверки");
      modal.close();
    }
  } finally {
    [api.backup, api.audioCheck, api.bot.vps] = original;
    document.querySelector(".diagnosticTabs button").click();
  }
}
async function exerciseHost(checkSheets) {
  async function verify() {
    const [, errors] = await checkSheets();
    if (errors.length) throw Error(JSON.stringify(errors));
  }
  const wait = () => new Promise((r) => setTimeout(r, 90));
  const click = async (selector) => {
    const btn = document.querySelector(selector);
    if (!btn?.offsetWidth || btn.disabled) throw Error(selector);
    btn.click();
    await wait();
  };
  const capture = (label) =>
    window.record(document.querySelector(".workspace"), label);
  await verify();
  const host = document.querySelector(".vpsFields input");
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(
    host,
    "mock.invalid",
  );
  host.dispatchEvent(new Event("input", { bubbles: true }));
  await wait();
  await click(".quickInstall");
  await verify();
  await click("[data-vps-mode]");
  const pub = document.querySelector("input[placeholder^=ssh-ed25519]");
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(
    pub,
    "ssh-ed25519 test",
  );
  pub.dispatchEvent(new Event("input", { bubbles: true }));
  await wait();
  capture("Дополнительные настройки");
  const agent = document.querySelector("option[value=agent]").parentElement;
  agent.value = "file";
  agent.dispatchEvent(new Event("change", { bubbles: true }));
  await wait();
  await verify();
  agent.value = "agent";
  agent.dispatchEvent(new Event("change", { bubbles: true }));
  await wait();
  await click("[data-verify-host]");
  async function cancel(action) {
    await click("[data-operation=" + action + "]");
    const dlg = document.querySelector(".remote dialog[open]");
    window.record(dlg, "Управление службой");
    await click("[data-cancel-operation]");
    if (dlg.isConnected) throw Error(action);
  }
  await cancel("install");
  await cancel("release");
  await click("[data-status]");
  capture("Управление службой");
  for (const op of ["start", "stop", "restart", "update", "rollback"])
    await cancel(op);
  await click("[data-access]");
  capture("Доступ к VPS");
  await verify();
  const field = document.querySelector(".remote input[type=text]");
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(
    field,
    "alex",
  );
  field.dispatchEvent(new Event("input", { bubbles: true }));
  await wait();
  await cancel("access");
  await cancel("revoke");
  await click("[data-access]");
}
async function exerciseCopies(checkSheets) {
  let total = 0;
  const issues = [];
  for (const label of [
    "Создание копии",
    "Автокопирование",
    "Перенос на другой ПК",
    "Архивы на VPS",
    "Копии",
  ]) {
    const button = [
      ...document.querySelectorAll(".copyLayout24 .quick24 button"),
    ].find((el) => el.textContent === label);
    button.click();
    await new Promise((r) => setTimeout(r, 90));
    window.tab = label;
    window.record?.(document.querySelector(".workspace"), label);
    if (label === "Копии" && window.record) {
      const wait = () => new Promise((r) => setTimeout(r, 80));
      document.querySelector(".copyLayout24 details summary").click();
      await wait();
      document.querySelector('[data-inspect="Восстановление"]').click();
      await wait();
      window.tab = "Восстановление";
      window.record(document.querySelector(".workspace"), window.tab);
      for (const mode of ["new", "replace", "merge"]) {
        const field = document.querySelector("[data-restore-mode]");
        field.value = mode;
        field.dispatchEvent(new Event("change", { bubbles: true }));
        await wait();
        document.querySelector("[data-restore-preview]").click();
        await wait();
        const [k, e] = await checkSheets();
        total += k;
        issues.push(...e);
      }
      const [k, e] = await checkSheets();
      total += k;
      issues.push(...e);
      document.querySelector(".copyLayout24 [data-return]").click();
      await wait();
    }
    const [n, errors] = await checkSheets();
    total += n;
    if (errors.length) issues.push([label, errors]);
    const m = document.querySelector(".workspace>main");
    if (m.scrollWidth > m.clientWidth + 1) issues.push([label, "width"]);
  }
  return [total, issues];
}
function snapshot(root, tab) {
  const rect = (el) => {
    const b = el.getBoundingClientRect();
    return [b.x, b.y, b.width, b.height].map(Math.round);
  };
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const items = [];
  while (walker.nextNode()) {
    const n = walker.currentNode;
    if (
      !n.nodeValue.trim() ||
      n.parentElement.closest("option,svg,style,script")
    )
      continue;
    const range = document.createRange();
    range.selectNodeContents(n);
    // Figma stores fixed-width button text layers, including the space around centered glyphs.
    const b = rect(
      n.parentElement.matches(".buttonLabel24") ? n.parentElement : range,
    );
    if (b[2] && b[3]) items.push([n.nodeValue.trim(), ...b]);
  }
  for (const el of root.querySelectorAll(
    "input:not([type=password]):not([type=hidden]):not([type=file]):not([type=checkbox]):not([type=radio]),select,textarea",
  )) {
    const b = rect(el);
    if (b[2] && b[3]) {
      const value =
        el instanceof HTMLSelectElement
          ? el.selectedOptions[0]?.textContent
          : el.value || el.placeholder;
      if (value) items.push([value, ...b]);
    }
  }
  window.samples.push({
    section: window.section,
    tab,
    dialog: root.tagName === "DIALOG",
    box: rect(root),
    items,
  });
}
async function checkSheets() {
  const errors = [];
  let count = 0;
  async function visit(parent) {
    for (const el of parent.querySelectorAll(
      ".drill,.conditionRow,.saveDock,.people17>footer,.rules11 .modgrid>.detail24,#moduleControl .master input:checked",
    )) {
      if (!el.offsetWidth) continue;
      const style = getComputedStyle(el);
      if (
        el.matches(".drill") &&
        el.textContent.includes("›") &&
        getComputedStyle(el, "::after").content.includes("›")
      )
        errors.push(["double chevron", el.textContent]);
      if (
        el.matches(".saveDock,.people17>footer") &&
        parseFloat(style.paddingTop) < 12
      )
        errors.push(["action padding", el.className]);
      if (
        el.matches(".detail24") &&
        el.offsetWidth < el.parentElement.clientWidth - 4
      )
        errors.push(["filter row", el.innerText]);
      if (el.matches(".conditionRow")) {
        const select = el.querySelector("select"),
          button = el.querySelector(":scope>button");
        if (
          select &&
          button &&
          select.getBoundingClientRect().right <=
            button.getBoundingClientRect().left &&
          Math.abs(
            select.getBoundingClientRect().bottom -
              button.getBoundingClientRect().bottom,
          ) > 2
        )
          errors.push([
            "condition alignment",
            ...[el, select.parentElement, select, button].map((node) => {
              const style = getComputedStyle(node);
              return [
                node.tagName,
                node.getBoundingClientRect().bottom,
                style.margin,
                style.padding,
                style.display,
                style.alignItems,
                style.alignSelf,
                style.height,
              ];
            }),
          ]);
      }
      if (el.matches("input")) {
        const dot = getComputedStyle(el, "::before");
        if (dot.transform !== "none" || parseFloat(dot.right) < 2)
          errors.push(["switch", dot.transform, dot.right]);
      }
    }
    const triggers = [
      ...parent.querySelectorAll(".open24:not([data-inspect])"),
    ].filter(
      (b) =>
        b.offsetWidth &&
        b.closest("dialog") === (parent === document ? null : parent),
    );
    for (const button of triggers) {
      const dialog = button.nextElementSibling;
      const label = button.innerText.slice(0, 55);
      button.click();
      await new Promise((r) => setTimeout(r, 25));
      if (!(dialog instanceof HTMLDialogElement && dialog.open)) {
        errors.push(["closed", label]);
        continue;
      }
      const body = dialog.querySelector(".sheetBody24");
      const close = dialog.querySelector(":scope>footer .dismiss24");
      const primary = dialog.querySelector(":scope>footer button.primary");
      if (!primary?.offsetWidth) errors.push(["missing action", label]);
      const box = dialog.getBoundingClientRect();
      if (
        !body?.offsetHeight ||
        body.scrollWidth > body.clientWidth + 2 ||
        !close?.offsetWidth ||
        box.bottom > innerHeight + 1 ||
        box.right > innerWidth + 1
      )
        errors.push([
          label,
          body?.scrollWidth,
          body?.clientWidth,
          box.bottom,
          box.right,
        ]);
      window.record?.(dialog, window.tab);
      await visit(dialog);
      close?.click();
      if (dialog.open) errors.push(["not closed", label]);
      count++;
    }
  }
  await visit(document);
  return [count, errors];
}
function checkTabStyles() {
  const issues = [];
  for (const bar of document.querySelectorAll(
    ".chapter>.modtabs,.peopleIndex,.commandEditor main>.modtabs,.composeNav,.diagnosticTabs,.preferencesNav",
  )) {
    if (!bar.offsetWidth) continue;
    const style = getComputedStyle(bar);
    if (
      style.justifyContent === "space-between" ||
      style.flexDirection === "column"
    )
      issues.push(["spacing", bar.className]);
    for (const button of bar.querySelectorAll(":scope>button")) {
      if (button.hidden) continue;
      const selected = button.matches(
        "[aria-pressed=true],[aria-current=page]",
      );
      // Hidden Electron windows may pause the border transition at its first frame.
      for (const animation of button.getAnimations()) {
        if (animation instanceof CSSTransition) animation.finish();
      }
      const css = getComputedStyle(button);
      if (
        !button.offsetWidth ||
        css.boxShadow !== "none" ||
        (!button.matches(":focus-visible") && css.outlineStyle !== "none") ||
        (selected &&
          (parseFloat(css.borderBottomWidth) < 2 ||
            css.borderBottomColor === "rgba(0, 0, 0, 0)")) ||
        ["::before", "::after"].some((p) =>
          ["›", "←"].some((sign) =>
            getComputedStyle(button, p).content.includes(sign),
          ),
        )
      )
        issues.push([
          bar.className,
          button.textContent,
          button.offsetWidth,
          css.boxShadow,
          css.outlineStyle,
          css.borderBottom,
        ]);
    }
  }
  return issues;
}
async function exerciseTabs(checkSheets, checkTabStyles) {
  let checkedSheets = 0;
  const sel =
    ".chapter>.modtabs,.peopleIndex,.commandEditor main>.modtabs,.composeNav,.diagnosticTabs";
  const nav = () =>
    [...document.querySelectorAll(sel)].find((n) => n.offsetWidth);
  const count = nav()?.querySelectorAll(":scope>button").length || 0;
  const issues = [];
  for (let j = 1; j <= count; j++) {
    const b = nav()?.querySelectorAll(":scope>button")[j % count];
    if (!b || !b.offsetWidth) {
      issues.push("missing " + j);
      break;
    }
    b.click();
    await new Promise((r) => setTimeout(r, 60));
    issues.push(...checkTabStyles());
    if (
      nav()
        ?.querySelectorAll(":scope>button")
        [j % count]?.getAttribute("aria-pressed") !== "true"
    )
      issues.push("inactive " + b.textContent);
    if (b.textContent === "Участники" && window.section === "Модерация") {
      const el = document.querySelector("[data-sanction]");
      if (el) {
        el.value = "timeout";
        el.dispatchEvent(new Event("change", { bubbles: true }));
        await new Promise((r) => setTimeout(r, 80));
      }
    }
    if (b.textContent === "Сообщение" && window.record) {
      const file = document.querySelector(".drop15 input[type=file]");
      if (file) {
        const transfer = new DataTransfer();
        const canvas = document.createElement("canvas");
        const blob = await new Promise((r) => canvas.toBlob(r));
        transfer.items.add(
          new File([blob], "sample.png", { type: "image/png" }),
        );
        file.files = transfer.files;
        file.dispatchEvent(new Event("change", { bubbles: true }));
        await new Promise((r) => setTimeout(r, 100));
      }

      document.querySelector("[data-new-card]")?.click();
      await new Promise((r) => setTimeout(r, 80));
    }
    if (window.record && b.textContent === "Прощания") {
      const btn = [...document.querySelectorAll(".notice24")].find(
        (el) => el.offsetWidth,
      );
      if (btn) {
        btn.click();
        await new Promise((r) => setTimeout(r, 60));
        const d = document.querySelector(".noticeDialog24[open]");
        window.record(d, b.textContent);
        d.querySelector("[aria-expanded]").click();
        await new Promise((r) => setTimeout(r, 60));
        window.record(d, b.textContent);
        d.close();
      }
    }
    if (
      window.record &&
      b.textContent === "Настройки" &&
      window.section === "Команды"
    ) {
      const action = document.querySelector(".category24 button:nth-child(2)");
      if (action) {
        action.click();
        await new Promise((r) => setTimeout(r, 80));
      }
    }
    if (window.record && b.textContent === "Фильтры") {
      for (const kind of ["words", "links", "flood", "files"]) {
        const el = [
          ...document.querySelectorAll("[data-filter-kind=" + kind + "]"),
        ].find((el) => el.offsetWidth);
        if (!el) continue;
        el.click();
        await new Promise((r) => setTimeout(r, 80));
        window.tab = b.textContent;
        const [k, e] = await checkSheets();
        issues.push(...e);
        checkedSheets += k;
      }
    }
    window.tab = b.textContent;
    window.record?.(document.querySelector(".workspace"), window.tab);
    const [n, errors] = await checkSheets();
    checkedSheets += n;
    for (const name of [...document.querySelectorAll("[data-inspect]")]
      .filter(
        (el) =>
          el.offsetWidth &&
          (el.dataset.inspect !== "Предпросмотр" ||
            b.textContent === "Сообщение"),
      )
      .map((el) => el.dataset.inspect)) {
      const action = [...document.querySelectorAll("[data-inspect]")].find(
        (el) => el.dataset.inspect === name,
      );
      action.click();
      await new Promise((r) => setTimeout(r, 60));
      window.tab = name === "Карточка" ? b.textContent + " · карточка" : name;
      window.record?.(document.querySelector(".workspace"), window.tab);
      if (window.record && name === "Кнопки и меню") {
        const tick = () => new Promise((r) => setTimeout(r, 60));
        for (const kind of ["link", "give", "private", "menu"]) {
          document
            .querySelector(
              kind === "menu" ? "[data-add-menu]" : "[data-add-control]",
            )
            .click();
          await tick();
          const select = [
            ...document.querySelectorAll('select[aria-label="Действие"]'),
          ].at(-1);
          select.value = kind;
          select.dispatchEvent(new Event("change", { bubbles: true }));
          await tick();
        }
      }
      if (name.startsWith("Карточка Embed")) {
        document.querySelector("[data-new-field]")?.click();
        await new Promise((r) => setTimeout(r, 80));
      }
      const [extra, childErrors] = await checkSheets();
      checkedSheets += extra;
      if (
        window.tab === "Очередь" &&
        document.querySelector(".queueTrack")?.offsetWidth === 0
      )
        issues.push("Очередь скрыта");
      if (childErrors.length) issues.push([window.tab, childErrors]);
      if (
        window.record &&
        name === "Фильтры событий" &&
        b.textContent === "Все события"
      ) {
        const form = document.querySelector("[data-audit-search]");
        const input = form.querySelector("input");
        Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          "value",
        ).set.call(input, "19:00");
        input.dispatchEvent(new Event("input", { bubbles: true }));
        await new Promise((r) => setTimeout(r, 40));
        form.requestSubmit();
        await new Promise((r) => setTimeout(r, 80));
        const reset = document.querySelector("[data-reset-search]");
        if (!reset) throw Error("Нет результатов поиска");
        window.record(
          document.querySelector(".workspace"),
          "Результаты поиска",
        );
        reset.click();
        await new Promise((r) => setTimeout(r, 100));
        document.querySelector("[data-older-events]")?.click();
        await new Promise((r) => setTimeout(r, 100));
        const [more, err] = await checkSheets();
        if (!more) throw Error("pagination");
        issues.push(...err);
        continue;
      }
      [...document.querySelectorAll("[data-return]")]
        .find((el) => el.offsetWidth)
        .click();
      await new Promise((r) => setTimeout(r, 60));
    }
    if (errors.length) issues.push([b.textContent, errors]);
    const m = document.querySelector(".workspace>main");
    if (!m || m.scrollWidth > m.clientWidth + 1)
      issues.push([b.textContent, m?.scrollWidth, m?.clientWidth]);
  }
  return [count, issues, checkedSheets];
}
const { app, BrowserWindow } = require("electron");
const path = require("node:path"),
  fs = require("node:fs"),
  assert = require("node:assert/strict");
const dir = fs.mkdtempSync(path.join(app.getPath("temp"), "dbm20-"));
app.setPath("userData", dir);
const timer = setTimeout(() => app.exit(1), 540000);
app
  .whenReady()
  .then(async () => {
    const db = new (require("../dist/desktop/store").Store)(":memory:");
    db.execute({ type: "create", name: "Test" });
    const modules = {
      ...db.credentials.history.scope(1, "123", "124").modules(),
      roles: [],
      channels: [],
      assignable: [],
      voiceChannels: [{ id: "voice", name: "Общий" }],
      leaders: [],
      voiceLeaders: [],
    };
    modules.assignable = [{ id: "333333333333333333", name: "Ветеран" }];
    modules.ranking = {
      ...modules.ranking,
      rewards: [{ role: modules.assignable[0].id, level: 5 }],
      multipliers: [{ kind: "all", factor: 2, id: "", until: 0 }],
    };
    db.close();
    const guild = {
      id: "124",
      name: "Сервер Demo",
      members: 1248,
      journal: {
        ...require("../dist/shared/journal").initialJournal,
        alarms: Object.fromEntries(
          Object.keys(require("../dist/shared/journal").risks).map((k) => [
            k,
            { count: 3, seconds: 60, channel: "" },
          ]),
        ),
        enabled: true,
      },
      connectedVoice: 24,
      canSend: true,
      policy: {
        enabled: true,
        steps: [{ count: 3, action: "warn", minutes: 0 }],
        auto: false,
        days: 30,
      },
      music: {
        route: "",
        channel: "voice",
        current: "Ночной город",
        song: { title: "Ночной город", author: "Линия света", duration: 208 },
        results: [
          {
            id: "demo",
            title: "Синий час",
            duration: 252,
            author: "Вечерний свет",
          },
        ],
        queue: ["Тёплый ветер", "На рассвете", "Берег"],
        entries: ["Тёплый ветер", "На рассвете", "Берег"].map((title, i) => ({
          title,
          author: ["Север", "Сова", "Лер"][i],
          duration: 235 + i,
        })),
        volume: 60,
        paused: false,
        repeat: false,
        seconds: 72,
        dj: "",
        lists: ["Вечерний эфир"],
        interfaces: ["Ethernet"],
        note: "",
      },
      modules,
      stats: { ...require("../dist/shared/stats").initialStats, enabled: true },
    };
    const avatar =
      "data:image/png;base64," +
      fs.readFileSync("assets/icon.png").toString("base64");
    const state = {
      theme: "dark",
      accent: "#5865f2",
      projects: [
        { id: 1, name: "Основной", avatar },
        { id: 2, name: "Игровой", botName: "Nova" },
      ],
      selected: 1,
    };
    const status = {
      phase: "online",
      bot: { name: "bot_Demo", id: "123", avatar },
      uptimeMs: 224000000,
      ping: 32,
      guilds: [guild, { ...guild, name: "Другой", id: "125", members: 90 }],
      logs: ["14:15:00 · Бот подключён", "14:14:00 · Запуск бота"],
    };
    const scale = Number(process.env.DBM_LONG_NAMES);
    if (scale) {
      const long = "ОченьДлинноеНазвание".repeat(5);
      guild.name = long;
      modules.assignable[0].name = long;
      modules.roles = [...modules.assignable];
      modules.channels = [{ id: "444444444444444444", name: long }];
      modules.voiceChannels[0].name = long;
      status.bot.name = long.slice(0, 32);
      state.projects[0].name = long.slice(0, 32);
      guild.music.song.title = long;
      guild.music.current = long;
    }
    const stats = {
      start: Date.UTC(2026, 11, 14) / 86400000,
      end: Date.UTC(2026, 11, 20) / 86400000,
      zone: 0,
      members: 2,
      heat: Array.from({ length: 168 }, (_, i) => (i === 140 ? 460 : 1)),
      people: [],
      channels: [],
      current: {
        ...Object.fromEntries(
          Object.keys(require("../dist/shared/stats").metrics).map((k) => [
            k,
            5,
          ]),
        ),
        messages: 8432,
      },
      series: [2, 4, 3, 5, 7, 8, 5].map((n, i) => ({
        label: "2026-12-" + (14 + i),
        values: {
          ...Object.fromEntries(
            Object.keys(require("../dist/shared/stats").metrics).map((k) => [
              k,
              5,
            ]),
          ),
          messages: n * 100,
          joins: n,
          peak: n * 2,
        },
      })),
    };
    for (const [key, name] of [
      ["people", "Алиса"],
      ["channels", "Игровая"],
    ])
      stats[key].push({
        ...stats.current,
        id: "111111111111111111",
        name,
        level: 5,
        days: 2,
      });
    if (process.env.DBM_AUDIT)
      for (const [list, names] of [
        [stats.people, ["Михаил", "Полина", "Артём", "София", "Даниил"]],
        [
          stats.channels,
          ["# общее", "# мемы", "Лобби", "# помощь", "# события"],
        ],
      ])
        names.forEach((name, i) =>
          list.push({
            ...list[0],
            name,
            id: String(i + 2).repeat(18),
            messages: 512 - i * 15,
          }),
        );
    fs.cpSync(process.env.DBM_RENDERER || "dist/renderer", dir, {
      recursive: true,
    });
    const file = path.join(dir, "main.js");
    fs.writeFileSync(
      file,
      "window.manager={backup:async t=>({...(" +
        JSON.stringify({
          items: [
            {
              id: "test",
              title: "Перед обновлением",
              description: "",
              profiles: ["Основной"],
              at: Date.now(),
              kind: "upgrade",
              size: 1024,
            },
          ],
          size: 1024,
          home: "DBM",
          remote: {
            free: 1000,
            files: [{ id: "test", at: Date.now(), size: 1024 }],
            preview: {
              projects: [],
              groups: [],
              counts: {},
              at: Date.now(),
              add: 4,
              skip: 1,
              replace: 1,
              remove: 0,
            },
          },
          policy: {
            folders: [],
            interval: 0,
            keep: 10,
            days: 30,
            mb: 512,
            minutes: 1200,
            status: "Отключено",
          },
        }) +
        "),preview:t.op==='preview'?{projects:[],groups:[],counts:{},at:Date.now(),add:4,skip:1,replace:1,remove:0}:undefined}),desktop:async()=>" +
        JSON.stringify([require("../dist/shared/desktop").defaults]) +
        "[0],execute:async()=>" +
        JSON.stringify([state]) +
        "[0],bot:{vps:async t=>{if(t.type==='identify')return {identity:{key:'demo',fingerprint:'demo'}};if(window.testPanel&&t.action==='stop')return {remote:{role:'owner',state:'inactive',...(t.acceptSnapshot==='pc-hash'?{synced:'pull'}:{syncConflict:{direction:'pull',pc:'pc-hash',vps:'vps-hash'}})}};if(t.action==='status'&&window.testPanel)window.panelConnected=true;if(window.conflictTest&&t.type==='operate'){if(t.action==='install')return {remote:{role:'owner',state:'active',bot:'123456789012345678',conflict:true}};if(t.action==='uninstall'&&t.confirmation==='main'&&t.expectedBot==='123456789012345678')return {remote:{state:'removed',archive:'/example/archive'}}}if(t.type==='operate'&&t.action!=='status')throw Error('unexpected operation');return {host:{host:'example.invalid',key:'test',port:22,user:'test',instance:'main'},reserved:true,check:{os:'Ubuntu',systemd:true,npm:true,node:'22'},remote:{role:'owner',state:'active',previous:true,grants:[{user:'demo',role:'observer'}]}}},command:async t=>t.type==='journal'?{page:{more:true,counts:{members:1,roles:1,moderation:1,messages:1},bytes:0,database:0,rows:['Участник присоединился','Выдана роль','Отправлено сообщение','Выдано предупреждение','Выполнена команда','Вступление на сервер','Переход между каналами','Переименован канал','Изменена иконка','Удаление каналов','Изменено сообщение','Удалено сообщение'].map((kind,seq)=>({kind,seq,event:seq===11?'msg:11':'event-'+seq,file:seq===2?'афиша.png':undefined,size:seq===2?1280000:0,delivery:seq===1?1:seq===9?-1:0,category:['members','roles','messages','moderation','commands','members','voice','channels','server','security','messages','messages'][seq],before:seq===10?'В 18:00':undefined,after:seq===10?'В 19:00':undefined,created:Date.now(),authorName:'Алиса'}))}}:t.type==='studio'?{studio:{doc:" +
        JSON.stringify({
          ...require("../dist/shared/studio").blank(),
          controls: [
            {
              ...require("../dist/shared/studio").button(),
              kind: "give",
              value: "999999999999999999",
            },
          ],
        }) +
        ",entries:[{kind:'draft',folder:'post',name:'Черновик',id:'d',channel:''},{kind:'sent',id:'s',name:'Объявление',updated:Date.now()},{kind:'template',id:'a',name:'Вечер игр',folder:'События'}],emojis:[]}}:t.type==='directory'?{directory:[{name:'" +
        (scale ? "Участник".repeat(4) : "Алексей") +
        "',hint:'@alex',id:'111111111111111111'},{name:'Алексей',hint:'@alexander',id:'222222222222222222'}]}:t.type==='people'?{people:{config:" +
        JSON.stringify({
          ...require("../dist/shared/people").initial(),
          panels: [
            {
              id: "panel",
              title: "Роли",
              channel: "",
              message: "",
              template: "",
              category: "",
              required: "",
              level: 0,
              min: 0,
              max: 1,
              mode: "buttons",
              items: [
                {
                  role: "",
                  label: "Участник",
                  description: "Участник",
                  color: 1,
                  limit: 0,
                  emoji: "",
                },
              ],
            },
          ],
          designs: [require("../dist/shared/banner").design()],
          rules: [
            {
              id: "rule",
              role: "",
              delay: 0,
              remove: false,
              reverse: false,
              exclude: [],
              any: false,
              when: [{ kind: "join", value: "" }],
            },
          ],
          notices: [
            {
              event: "leave",
              channel: "",
              text: "До встречи!",
              delay: 0,
              remove: 0,
              random: false,
              template: "",
              banner: "",
              exclude: [],
            },
            {
              event: "join",
              channel: "dm",
              text: "Добро пожаловать, {user}!",
              delay: 1,
              remove: 0,
              random: false,
              template: "",
              banner: "",
              exclude: [],
            },
          ],
        }) +
        ",templates:[],leases:[],history:[{at:Date.now(),user:'111111111111111111',detail:'Выдана роль'}],refs:[],pending:[{user:'111111111111111111',tries:1,requested:true}]}}:t.type==='access'?{access:{report:{days:[32,44,37,61,49,65,42].map((n,i)=>({day:i+1,n})),totals:[],rows:[],top:[[{name:'/music play',n:42}]]},directory:[],items:['ping','role give','invites me','mod clear','rank','stats','music play'].map(id=>({id,label:id})),config:{rules:{},groups:[{name:'Помощники',roles:[],users:[]}]}}}:t.type==='stats'?{stats:" +
        JSON.stringify(stats) +
        "}:Object.assign(" +
        JSON.stringify([status]) +
        "[0],window.panelConnected?{reserved:true,remoteConnected:true}:{})}};" +
        fs.readFileSync(file, "utf8"),
    );
    const w = new BrowserWindow({
      width: 1366,
      height: 840,
      useContentSize: true,
      show: false,
      webPreferences: { backgroundThrottling: false },
    });
    w.webContents.on("console-message", (_, d, msg) => {
      if (typeof d === "number") {
        if (d === 3) console.error(String(msg).slice(0, 240));
      } else if (d.level === "error") console.error(d.message.slice(0, 240));
    });
    await w.loadFile(path.join(dir, "index.html"));
    await w.webContents.executeJavaScript(
      "window.visitSection=" + require("./visit-section.cjs").toString()+";void 0",
    );
    const wait = () => new Promise((r) => setTimeout(r, 550)),
      run = (s) => w.webContents.executeJavaScript(s);
    await wait();
    if (process.env.DBM_SECTIONS) {
      const issues = [];
      let checked = 0,
        sheets = 0;
      const names = [
        "Рейтинг",
        "Модерация",
        "Статистика",
        "Участники",
        "Команды",
        "Редактор",
        "Аудит",
        "Музыка",
        "Диагностика",
        "Настройки бота",
        "Личный VPS",
        "Мои проекты",
        "Внешний вид",
        "Приложение",
        "Резервные копии",
      ];
      if (scale) {
        assert.equal(
          await run(
            "getComputedStyle(document.querySelector('.guildSelect select')).backgroundImage",
          ),
          "none",
        );
        assert.equal(
          await run("document.querySelectorAll('.guildSelect svg').length"),
          1,
        );
        assert.ok(Math.abs((await run("devicePixelRatio")) - scale) < 0.02);
        await run(`(async()=>{
          const click=async selector=>{
            const b=document.querySelector(selector);
            if(!b||b.disabled||!b.offsetWidth) throw Error(selector);
            b.click();
            await new Promise(resolve=>setTimeout(resolve,300));
          };
          window.conflictTest=true;
          await click('.serverRail button[title="Личный VPS"]');
          if (!document.querySelector('.hostForm input[name=instance]')?.offsetWidth) throw Error('hidden instance');
          const box=document.querySelector('.rememberSSH input').getBoundingClientRect();
          const label=document.querySelector('.rememberSSH span').getBoundingClientRect();
          if(Math.abs(box.y+box.height/2-label.y-label.height/2)>2||box.right>label.left)throw Error('SSH checkbox alignment');
          window.panelConnected=true;
          window.dispatchEvent(new Event('dbm-panel'));
          await new Promise(resolve=>setTimeout(resolve,600));
          const header=document.querySelector('.serviceHeading');
          const line=header.querySelector('strong').getBoundingClientRect();
          if(Math.abs(line.left-header.querySelector('p').getBoundingClientRect().left)>1||header.innerText.includes('active'))throw Error("VPS status alignment");
          await click('[data-operation=restart]');
          await click('[data-cancel-operation]');
          window.panelConnected=false;
          window.dispatchEvent(new Event('dbm-panel'));
          await new Promise(resolve=>setTimeout(resolve,400));
          window.testPanel=true;
          await click('[data-connect-panel]');
          if(!document.querySelector('.vps .remoteHint')?.innerText.includes('Панель подключена'))throw Error("remote status");
          await click('[data-operation=stop]');
          await click('.remote dialog[open] button.primary');
          await click('[data-sync-source=vps]');
          await click('.remote dialog[open] button.primary');
          if(!document.querySelector('.remote').innerText.includes('сохранены'))throw Error("VPS handoff");
          window.testPanel=false;
          window.panelConnected=false;
          window.dispatchEvent(new Event('dbm-panel'));
          await click('[data-vps-mode]');
          await click('[data-vps-mode]');
          await click('.quickInstall');
          await click('[data-operation=uninstall]');
          const dialog=document.querySelector('.remote dialog[open]');
          if(!dialog.querySelector('button.primary').disabled) throw Error('missing confirmation');
          const input=dialog.querySelector('input');
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'main');
          input.dispatchEvent(new Event('input',{bubbles:true}));
          await new Promise(resolve=>setTimeout(resolve,100));
          await click('.remote dialog[open] button.primary');
          if(!document.querySelector('.remote').innerText.includes('/example/archive')) throw Error('missing archive');
          await click('[data-operation=install]');
          await click('[data-cancel-operation]');
          window.conflictTest=false;
        })()`);
        console.log("PASS VPS conflict, confirmation and reinstall UI");
        for (const [width, height, palette] of [
          [920, 660, "dark"],
          [1264, 801, "light"],
        ]) {
          w.setContentSize(width, height);
          await wait();
          await run(
            "document.querySelector('.workspace').dataset.palette=" +
              JSON.stringify(palette),
          );
          const result = await run(
            "(" +
              require("./layout25.cjs").toString() +
              ")(" +
              JSON.stringify(names) +
              ")",
          );
          console.log("Scale", scale, width, palette, JSON.stringify(result));
          assert.deepEqual(result, []);
        }
        clearTimeout(timer);
        app.quit();
        return;
      }
      if (process.env.DBM_AUDIT) {
        w.setContentSize(1440, 940);
        await wait();
        await run(
          "window.samples=[];window.record=" +
            snapshot.toString() +
            ";window.section='Обзор';window.record(document.querySelector('.workspace'),'');window.section='Настройки бота';document.querySelector('.detail24:has(>dialog>.botControls)>.open24').click();window.record(document.querySelector('.botControls').closest('dialog'),'Обзор');document.querySelector('.botControls').closest('dialog').close();const log=document.querySelector('#sessionLog>.open24');if(log?.offsetWidth){log.click();window.record(log.nextElementSibling,'Обзор');log.nextElementSibling.close()}",
        );
      }
      if (process.env.DBM_AUDIT) {
        await run(
          "document.querySelector('.findButton').click();window.section='Приложение';window.record(document.querySelector('.finder20'),'Поиск');document.querySelector('.finder20').close()",
        );
        const prompts = require("typescript").transpileModule(
          fs.readFileSync("ui/ask.ts", "utf8"),
          { compilerOptions: { module: 1, target: 9 } },
        ).outputText;
        const cases = [
          ["Команды", "info:noCalls"],
          ["Редактор", "info:emptyPosts"],
          ["Настройки бота", "info:noGuilds"],
          ["Резервные копии", "info:noArchives"],
          ["Резервные копии", "info:emergency"],
          ["Аудит", "info:auditOff"],
          ["Аудит", "info:noEvents"],
          ["Аудит", "info:contentOff"],
          ["Статистика", "info:statsEmpty"],
          ["Статистика", "info:statsOff"],
          ["Диагностика", "info:diagSaved"],
          ["Диагностика", "info:diagFailed"],
          ["Личный VPS", "info:changedKey"],
          ["Личный VPS", "info:loginRejected"],
          ["Музыка", "info:voiceFailed"],
          ["Музыка", "info:voiceIdle"],
          ["Музыка", "info:noQueue"],
          ["Музыка", "info:testDone"],
          ["Музыка", "info:buffering"],
          ["Модерация", "memberCard"],
          ["Участники", "confirm"],
          ["Резервные копии", "info:transferReady"],
          ["Резервные копии", "info:archiveBad"],
          ["Настройки бота", "stopBot"],
          ["Редактор", "info:channelDenied"],
          ["Редактор", "editPost"],
          ["Участники", "info:peopleSaved"],
          ["Участники", "info:peopleRights"],
          ["Редактор", "unbind"],
          ["Редактор", "jumpPost"],
          ["Внешний вид", "resetLook"],
          ["Статистика", "info:statsFailed"],
          ["Аудит", "info:noRestore"],
          ["Аудит", "info:journalError"],
          ["Аудит", "eraseJournal"],
          ["Аудит", "discardJournal"],
          ...[
            ["Приложение", "info:settings"],
            ["Приложение", "info:cacheDone"],
            ["Приложение", "info:denied"],
            ["Внешний вид", "info:theme"],
            ["Настройки бота", "info:badAvatar"],
            ["Настройки бота", "info:bind"],
            ["Настройки бота", "info:bindError"],
            ["Настройки бота", "info:invite"],
            ["Настройки бота", "info:copied"],
            ["Редактор", "info:badJson"],
            ["Редактор", "info:asset"],
            ["Редактор", "info:sent"],
            ["Редактор", "info:updated"],
            ["Статистика", "info:exported"],
            ["Статистика", "info:statsSaved"],
            ["Аудит", "info:dates"],
            ["Аудит", "info:restored"],
            ["Аудит", "info:downloaded"],
            ["Аудит", "info:auditSaved"],
            ["Резервные копии", "info:recovery"],
            ["Резервные копии", "info:archive"],
            ["Резервные копии", "info:remote"],
          ],
          ["Личный VPS", "endSSH"],
          ["Личный VPS", "forgetHost"],
          ["Приложение", "cache"],
          ["Музыка", "clear"],
          ["Музыка", "sound"],
          ["Музыка", "playlist"],
          ["Редактор", "entry"],
          ["Редактор", "post"],
          ["Редактор", "test"],
          ["Редактор", "send"],
          ["Редактор", "asset"],
          ["Аудит", "shorten"],
          ["Аудит", "audit"],
          ["Диагностика", "voice"],
          ["Резервные копии", "replace"],
          ["Резервные копии", "transfer"],
          ["Резервные копии", "remove"],
          ["Резервные копии", "restore"],
          ["Настройки бота", "unlink"],
          ["Мои проекты", "deleteProject"],
          ["Музыка", "stop"],
          ["Музыка", "resume"],
        ];
        await run(
          "(async()=>{const exports={};" +
            prompts +
            ";for(const [section,key] of " +
            JSON.stringify(cases) +
            "){window.section=section;const result=key==='confirm'?exports.ask('Снять роль досрочно?'):key==='memberCard'?exports.ask('Алиса · 928 XP','Карточка участника',''):key.startsWith('info:')?exports.inform(key.slice(5)):exports.confirmAction(key);const modal=document.querySelector('.ask20[open]');window.record(modal,'Компонент подтверждения');modal.querySelector('.actions button').click();if(await result)throw Error(key)}})()",
        );
      }
      for (const name of ["Лидеры", "Голос", "Опыт"]) {
        await run("document.querySelector('.findButton').click()");
        await new Promise((r) => setTimeout(r, 90));
        await run(
          "[...document.querySelectorAll('.finder20 .result')].find(x=>x.textContent.includes('Рейтинг')&&x.textContent.includes(" +
            JSON.stringify(name) +
            ")).click()",
        );
        await new Promise((r) => setTimeout(r, 120));
        assert.equal(
          await run(
            "document.querySelector('.ranking .modtabs [aria-pressed=true]')?.textContent",
          ),
          name,
        );
      }
      for (const width of process.env.DBM_CONTROLS
        ? [1264]
        : process.env.DBM_AUDIT
          ? [1440]
          : [1440, 1264, 920, 1920]) {
        w.setContentSize(
          width,
          width === 1264
            ? 801
            : width === 920
              ? 660
              : width === 1920
                ? 1057
                : 940,
        );
        if (width === 1920)
          await run(
            "document.querySelector('.workspace').dataset.palette='light'",
          );
        await run(
          "document.querySelector('.serverRail button[title=Обзор]').click()",
        );
        await wait();
        for (const [i, title] of names.entries()) {
          if (process.env.DBM_CONTROLS && ![1, 3, 7].includes(i)) continue;
          if (process.env.DBM_AUDIT)
            await run("window.section=" + JSON.stringify(title));
          await run("window.visitSection(" + JSON.stringify(title) + ")");
          await new Promise((resolve) => setTimeout(resolve, 300));
          await w.webContents.capturePage();
          await new Promise((r) => setTimeout(r, 140));
          const tabErrors = await run("(" + checkTabStyles.toString() + ")()");
          if (tabErrors.length) issues.push([width, title, tabErrors]);
          if (process.env.DBM_CONTROLS) {
            const capture = async (label) => {
              await wait();
              await run(
                "document.querySelector('.workspace>main').scrollTo({top:10000,behavior:'instant'})",
              );
              await wait();
              await w.webContents.capturePage();
              await new Promise((r) => setTimeout(r, 350));
              const image = await w.webContents.capturePage();
              if (process.env.DBM24_CAPTURE)
                fs.writeFileSync(
                  path.join(process.env.DBM24_CAPTURE, label + ".png"),
                  image.toPNG(),
                );
              const [, errors] = await run(
                "(" + checkSheets.toString() + ")()",
              );
              assert.deepEqual(errors, []);
            };
            if (i === 1) {
              await run(
                "document.querySelector('#moduleControl input').click()",
              );
              await wait();
              await capture("draft");
              await run(
                "document.querySelector('#moduleControl input').click()",
              );
              await capture("enabled");
              await run(
                "document.querySelector('.mod11 .saveDock button:not(.primary)').click()",
              );
              for (const [tab, label] of [
                [1, "steps"],
                [2, "links"],
                [2, "domains"],
                [5, "apply"],
                [6, "history"],
              ]) {
                await run(
                  "document.querySelectorAll('.mod11>.modtabs button')[" +
                    tab +
                    "].click()",
                );
                await wait();
                if (tab === 2)
                  await run(
                    "[...document.querySelectorAll('.filterGrid button')].find(b=>b.textContent==='" +
                      (label === "links" ? "Ссылки" : "Подозрительные домены") +
                      "').click()",
                  );
                await capture(label);
              }
            } else if (i === 3) {
              assert.equal(
                await run(
                  "getComputedStyle(document.querySelector('.peopleIndex')).justifyContent",
                ),
                "flex-start",
              );
              await capture("members");
              assert.ok(
                await run(
                  "document.querySelector('.people17>footer .primary').offsetWidth < 120",
                ),
              );
              assert.equal(
                await run(
                  "getComputedStyle(document.querySelector('.people17>footer .primary')).justifyContent",
                ),
                "center",
              );
              await run(
                "document.querySelectorAll('.peopleIndex > button')[2].click()",
              );
              await wait();
              await run(
                "document.querySelector('.conditionRow').closest('dialog').previousElementSibling.click()",
              );
              await wait();
              await run(
                "document.querySelector('dialog[open] .conditionRow').scrollIntoView({block:'center'})",
              );
              await capture("conditions");
              await run(
                "document.querySelector('.conditionRow').closest('dialog').close()",
              );
              continue;
            } else if (i === 7) {
              await run(
                "document.querySelectorAll('.music .modtabs button')[1].click()",
              );
              await wait();
              assert.equal(
                await run(
                  "getComputedStyle(document.querySelector('.music .modtabs button[aria-pressed=true]')).boxShadow",
                ),
                "none",
              );
              assert.equal(
                await run(
                  "getComputedStyle(document.querySelector('.music .modtabs button[aria-pressed=true]')).outlineStyle",
                ),
                "none",
              );
              await capture("playlists");
              clearTimeout(timer);
              app.quit();
              return;
            }
            continue;
          }
          if (width === 1920)
            assert.equal(
              await run(
                "getComputedStyle(document.querySelector('.workspaceTop button.findButton')).backgroundColor",
              ),
              "rgb(226, 228, 239)",
            );
          if (i === 0) {
            await run(
              "document.querySelector('.ranking .modtabs button').click()",
            );
            await new Promise((resolve) => setTimeout(resolve, 100));
            assert.ok(
              await run(
                "!!document.querySelector('.ranking .rateField')?.closest('dialog') && document.querySelector('.ratingSwitch24 input').offsetWidth===38",
              ),
            );
          }
          if (i > 8 && process.env.DBM_AUDIT) {
            await run(
              "window.record(document.querySelector('.workspace'),window.section);window.tab=window.section",
            );
            if (i === 11)
              await run(
                "document.querySelector('.projectShelf .primary').click();const modal=document.querySelector('.projectCreation24');window.record(modal,'Создание проекта');modal.close()",
              );
            if (i === 9)
              await run(
                `(async()=>{for(const btn of document.querySelectorAll("[data-bot-page]")){btn.click();await new Promise(r=>setTimeout(r,80));window.record(document.querySelector(".workspace"),btn.textContent);if(btn.textContent==="Профиль бота"){document.querySelector("#module-settings .editProfile").click();await new Promise(r=>setTimeout(r,80));const d=document.querySelector(".profileEditor[open]");window.record(d,btn.textContent);const field=d.querySelector("input");Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(field,"Новое имя");field.dispatchEvent(new Event("input",{bubbles:true}));await new Promise(r=>setTimeout(r,60));const avatar=d.querySelector(".open24");if(avatar){avatar.click();await new Promise(r=>setTimeout(r,50));const sub=avatar.nextElementSibling;if(!sub.open)throw Error("avatar");window.record(sub,btn.textContent);sub.close();if(field.value!=="Новое имя")throw Error("draft lost")}const next=[...d.querySelectorAll(".primary")].find(el=>el.offsetWidth);if(next.textContent!=="Продолжить")throw Error("profile");next.click();await new Promise(r=>setTimeout(r,60));window.record(d,btn.textContent);d.close()}}})()`,
              );
            if (i === 10)
              await run(
                "(" +
                  exerciseHost.toString() +
                  ")(" +
                  checkSheets.toString() +
                  ")",
              );
            if (i === 12) {
              await run(
                "(async()=>{const btn=document.querySelector('" +
                  (i === 12 ? "[data-look]" : "[data-vps-mode]") +
                  "');if(!btn)return;const label=btn.textContent;btn.click();await new Promise(r=>setTimeout(r,80));window.record(document.querySelector('.workspace'),label)})()",
              );
            }
            if (i === 12)
              await run(
                "(" +
                  async function (check) {
                    const input = document.querySelector("[data-background]");
                    if (!input) throw Error("background");
                    const old = input.value;
                    for (const value of ["Градиент", "Изображение", old]) {
                      input.value = value;
                      input.dispatchEvent(
                        new Event("change", { bubbles: true }),
                      );
                      await new Promise((r) => setTimeout(r, 80));
                      const [, errors] = await check();
                      if (errors.length) throw Error(JSON.stringify(errors));
                    }
                  }.toString() +
                  ")(" +
                  checkSheets.toString() +
                  ")",
              );
            const extra = await run("(" + checkSheets.toString() + ")()");
            if (extra[1].length) issues.push([title, extra]);
          }
          if (i === 14) {
            const report = await run(
              "(" +
                exerciseCopies.toString() +
                ")(" +
                checkSheets.toString() +
                ")",
            );
            sheets += report[0];
            if (report[1].length) issues.push(report[1]);
          }
          if (i === 3) {
            if (
              width === 1440 &&
              (await run(
                "document.querySelector('.people17>footer .primary').getBoundingClientRect().bottom > innerHeight",
              ))
            )
              throw new Error("Кнопка сохранения приветствия вне экрана");
            await run("document.querySelector('.notice24').click()");
            await new Promise((r) => setTimeout(r, 140));
            assert.ok(
              await run(
                "document.querySelector('.noticeDialog24[open] textarea').value.includes('{user}')",
              ),
            );
            await run(
              "window.record?.(document.querySelector('.noticeDialog24'),'Текст приветствия');document.querySelector('.noticeDialog24 [aria-expanded]').click()",
            );
            await new Promise((r) => setTimeout(r, 80));
            assert.ok(
              await run("!!document.querySelector('.noticeDialog24 p')"),
            );
            await run(
              "window.record?.(document.querySelector('.noticeDialog24'),'Текст приветствия')",
            );
            await w.webContents.capturePage();
            await new Promise((r) => setTimeout(r, 200));
            if (process.env.DBM24_CAPTURE)
              fs.writeFileSync(
                path.join(process.env.DBM24_CAPTURE, width + "-notice.png"),
                (await w.webContents.capturePage()).toPNG(),
              );
            await run(
              "document.querySelector('.noticeDialog24 .actions button').click()",
            );
            await new Promise((r) => setTimeout(r, 150));
          }
          await w.webContents.capturePage();
          await new Promise((r) => setTimeout(r, 170));
          const info = await run(
            `(()=>{const m=document.querySelector('.workspace>main');return [m.scrollWidth-m.clientWidth,m.innerText.slice(0,52),[...m.querySelectorAll('*')].filter(el=>el.clientWidth>0&&el.scrollWidth>el.clientWidth+6&&getComputedStyle(el).overflowX==='visible').map(el=>el.className.toString()).slice(0,6)]})()`,
          );
          if (info[0] > 1 || !info[1] || info[1].includes("is not a function"))
            issues.push([width, title, info]);
          console.log(width, title, JSON.stringify(info));
          if (process.env.DBM24_CAPTURE)
            fs.writeFileSync(
              path.join(process.env.DBM24_CAPTURE, width + "-" + i + ".png"),
              (await w.webContents.capturePage()).toPNG(),
            );

          if (i <= 8) {
            const results = await run(
              "(" +
                exerciseTabs.toString() +
                ")(" +
                checkSheets.toString() +
                "," +
                checkTabStyles.toString() +
                ")",
            );
            if (i === 8 && process.env.DBM_AUDIT)
              await run("(" + exerciseDiagnostics.toString() + ")()");
            sheets += results[2];
            checked += results[0];
            if (!results[0] || results[1].length)
              issues.push([width, title, results]);
          }
        }
      }
      if (process.env.DBM_AUDIT)
        await run(
          "(" +
            async function (check) {
              const wait = () => new Promise((r) => setTimeout(r, 250));
              window.section = "Настройки бота";
              window.tab = "Остановлен";
              const cmd = window.manager.bot.command;
              window.manager.bot.command = async (t) => ({
                ...(await cmd(t)),
                phase: "offline",
                guilds: [],
              });
              document.querySelector(".serverRail button[title=Обзор]").click();
              await wait();
              await window.visitSection("Настройки бота");
              await wait();
              window.dispatchEvent(new Event("dbm-panel"));
              await wait();
              if (!document.querySelector(".tokenSetup"))
                throw Error("Offline binding form missing");
              const [, errors] = await check();
              if (errors.length) throw Error(JSON.stringify(errors));
              window.manager.bot.command = cmd;
            }.toString() +
            ")(" +
            checkSheets.toString() +
            ")",
        );
      console.log("Sheets", sheets, "Tabs", checked, JSON.stringify(issues));
      if (process.env.DBM_AUDIT)
        fs.writeFileSync(
          process.env.DBM_AUDIT,
          JSON.stringify(await run("window.samples")),
        );
      assert.deepEqual(issues, []);
      clearTimeout(timer);
      app.quit();
      return;
    }
    for (const width of [1440, 920, 1920]) {
      w.setContentSize(
        width,
        width === 920 ? 660 : width === 1440 ? 940 : 1057,
      );
      await wait();
      await w.webContents.capturePage();
      await wait();
      if (process.env.DBM24_CAPTURE)
        fs.writeFileSync(
          path.join(process.env.DBM24_CAPTURE, width + ".png"),
          (await w.webContents.capturePage()).toPNG(),
        );
      assert.ok(
        await run(
          "!!document.querySelector('.home24 .curve24') && document.querySelector('main').scrollWidth<=document.querySelector('main').clientWidth+1",
        ),
      );
    }
    await run("document.querySelector('.findButton').click()");
    await wait();
    assert.ok(await run("!!document.querySelector('.finder20[open]')"));
    await run("document.querySelector('.finder20').close()");
    await run(
      "const period=document.querySelector('.home24 select');period.value='30';period.dispatchEvent(new Event('change',{bubbles:true}))",
    );
    await wait();
    assert.ok(
      await run(
        "document.querySelector('.metrics24').textContent.includes('30 дней')",
      ),
    );
    await run(
      "document.querySelector('.detail24:has(>dialog>.botControls)>.open24').click()",
    );
    await wait();
    assert.ok(
      await run(
        "document.querySelector('.botControls .actions').offsetHeight>0",
      ),
    );
    await run(
      "document.querySelector('.botControls').closest('dialog').close();document.querySelector('.serverRail button[aria-label=Участники]').click()",
    );
    await wait();
    assert.ok(await run("!!document.querySelector('.pageHeading')"));
    await run(
      "document.querySelector('.serverRail button[aria-label=Обзор]').click()",
    );
    await wait();
    await run(
      "document.querySelector('.serverRail button[aria-label=Настройки]').click()",
    );
    await wait();
    assert.ok(
      await run(
        "document.querySelectorAll('.preferencesNav button').length===4",
      ),
    );

    await run("document.querySelector('.findButton').click()");
    await wait();
    await run(
      `{const input=document.querySelector('.finder20 input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'награды');input.dispatchEvent(new Event('input',{bubbles:true}))}`,
    );
    await wait();
    await run("document.querySelector('.finder20 .result').click()");
    await wait();
    assert.equal(
      await run(
        "document.querySelector('.ranking .modtabs button[aria-pressed=true]').textContent",
      ),
      "Награды",
    );
    await run(
      "document.querySelector('.serverRail button[title=Обзор]').click()",
    );
    await wait();
    await run(
      "var select=document.querySelector('.guildSelect select');select.value='125';select.dispatchEvent(new Event('change',{bubbles:true}))",
    );
    await wait();
    assert.equal(
      await run("document.querySelector('.metrics24 strong').textContent"),
      "90",
    );
    await run(
      "document.querySelector('.serverRail button[title=Рейтинг]').click()",
    );
    await wait();
    assert.ok(
      await run("document.querySelector('.ranking .modtabs').offsetWidth>0"),
    );
    console.log(
      "PASS real overview, chart, server switch, module navigation and widths",
    );
    for (const [i, title] of [
      "Рейтинг",
      "Модерация",
      "Статистика",
      "Участники",
      "Команды",
      "Редактор",
      "Аудит",
      "Музыка",
      "Диагностика",
      "Настройки бота",
      "Личный VPS",
      "Мои проекты",
      "Внешний вид",
      "Приложение",
    ].entries()) {
      await run("window.visitSection(" + JSON.stringify(title) + ")");
      await wait();
      if (["Участники", "Команды", "Редактор"].includes(title))
        assert.ok(
          await run(
            "!![...document.querySelectorAll('.inlineEditor main section')].find(x=>x.offsetWidth>0)",
          ),
        );
      if (title === "Музыка" || title === "Рейтинг")
        assert.ok(
          await run(
            "!![...document.querySelectorAll('.modulePage .modtabs')].find(x=>x.offsetWidth>0&&getComputedStyle(x).flexDirection==='row')",
          ),
        );
      if (title === "Участники" || title === "Команды") {
        assert.ok(
          await run(
            "[...document.querySelectorAll('.inlineEditor.access16 main>section:first-child')].every(x=>x.scrollWidth<=x.clientWidth+1)",
          ),
        );
      }
      if (title === "Команды") {
        await run(
          "document.querySelector('.commandEditor main>.modtabs button:nth-child(3)').click()",
        );
        await wait();
        await run(
          `{const b=document.querySelector('.access16 [aria-label="Разрешённые пользователи"]');b.scrollIntoView({block:'center'});b.click()}`,
        );
        await wait();
        assert.equal(
          await run(
            "document.querySelectorAll('.entityMenu:popover-open .entityOption').length",
          ),
          2,
        );
        await w.webContents.capturePage();
        await wait();
        assert.ok(
          await run(
            "(()=>{const el=document.querySelector('.entityMenu:popover-open .entityOption');const b=el.getBoundingClientRect();return b.width>0&&b.top>0&&b.bottom<innerHeight&&el.contains(document.elementFromPoint(b.x+10,b.y+10))})()",
          ),
        );
        if (process.env.DBM_CAPTURE)
          fs.writeFileSync(
            "work/module24.png",
            (await w.webContents.capturePage()).toPNG(),
          );
        await run(
          "document.querySelector('.entityMenu:popover-open .entityOption').click()",
        );
        await wait();
        assert.ok(
          await run(
            "document.querySelector('.access16 .entityTag').textContent.includes('@alex')",
          ),
        );
        await run(
          "document.querySelector('.entityMenu:popover-open').hidePopover()",
        );
      }
      if (title === "Настройки бота") {
        assert.equal(
          await run("document.querySelectorAll('.setup20').length"),
          1,
        );
        await run("document.querySelector('.setup20 .primary').click()");
        await wait();
        await run(
          "document.querySelector('.serverRail button[title=Рейтинг]').click()",
        );
        await wait();
        await run("window.visitSection('Настройки бота')");
        await wait();
        assert.equal(
          await run(
            "document.querySelector('.setup20 .steps20 span[data-active=true]').textContent.trim()",
          ),
          "5 Модули",
        );
        await run("document.querySelector('.setup20 .primary').click()");
        await wait();
        await run("document.querySelector('.setup20 .actions button').click()");
        await wait();
        assert.equal(
          await run("document.querySelectorAll('.setup20').length"),
          0,
        );
        await run("window.visitSection('Настройки бота')");
        await wait();
        assert.equal(
          await run("document.querySelectorAll('.setup20').length"),
          0,
        );
      }
      await w.webContents.capturePage();
      await wait();
      const result = await run(
        "(()=>{const main=document.querySelector('.workspace>main');return main&&[main.scrollWidth-main.clientWidth,main.innerText.slice(0,120)]})()",
      );
      console.log(title, result);
      if (title === "Мои проекты")
        assert.ok(
          await run(
            "document.querySelector('.projectShelf .project small').offsetWidth>100",
          ),
        );
      if (title === "Музыка")
        assert.equal(
          await run("document.querySelectorAll('.music .taskPanel').length"),
          2,
        );
      if (title === "Диагностика")
        assert.ok(
          await run("document.querySelector('.checkActions').offsetWidth>0"),
        );
      assert.ok(result && result[1].length > 5);
      assert.equal(result[0], 0);
      if (title === "Редактор")
        assert.ok(
          await run(
            "document.querySelector('.composeNav').offsetHeight<110 && document.querySelector('#main15').getBoundingClientRect().top<document.querySelector('.studio15 > footer').getBoundingClientRect().top",
          ),
        );
      if (title === "Рейтинг")
        assert.equal(
          await run("document.querySelectorAll('.levelBars strong').length"),
          5,
        );
      if (title === "Музыка")
        assert.ok(
          await run(
            "(()=>{const el=document.querySelector('.channelStrip .open24');if(!el?.offsetWidth)return false;el.click();const ok=document.querySelector('.channelStrip select').offsetWidth>=180;el.nextElementSibling.close();return ok})()",
          ),
        );
      if (title === "Музыка")
        assert.ok(
          await run(
            "document.querySelectorAll('.queueTrack').length===3 && document.querySelector('.playerRow').scrollWidth<=document.querySelector('.playerRow').clientWidth+1",
          ),
        );
      if (title === "Участники")
        assert.ok(
          await run(
            "document.querySelector('.people17 > footer').getBoundingClientRect().top>=document.querySelector('.peopleContent').getBoundingClientRect().bottom",
          ),
        );
      if (title === "Музыка" || title === "Участники") {
        w.setContentSize(1920, 1057);
        await wait();
        if (title === "Участники")
          assert.ok(
            await run(
              `(()=>{const form=document.querySelector('.peopleContent article');const add=[...document.querySelectorAll('.peopleContent button')].find(x=>x.textContent.includes('Добавить сообщение'));const footer=document.querySelector('.people17 > footer');return form.offsetWidth>500 && form.querySelector('.notice24').offsetWidth>0 && footer.getBoundingClientRect().top>=add.getBoundingClientRect().bottom && getComputedStyle(footer).position==="static"})()`,
            ),
          );
        if (process.env.DBM_CAPTURE)
          fs.writeFileSync(
            "work/full" + i + ".png",
            (await w.webContents.capturePage()).toPNG(),
          );
        if (title === "Участники") {
          await run(
            "[...document.querySelectorAll('.peopleContent button')].find(x=>x.textContent.includes('Добавить сообщение')).scrollIntoView({block:'center'})",
          );
          await wait();
          assert.ok(
            await run(
              `(()=>{const add=[...document.querySelectorAll('.peopleContent button')].find(x=>x.textContent.includes('Добавить сообщение'));const rect=add.getBoundingClientRect();return add.contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2))})()`,
            ),
          );
          if (process.env.DBM_CAPTURE)
            fs.writeFileSync(
              "work/peopleSave.png",
              (await w.webContents.capturePage()).toPNG(),
            );
          await run("document.querySelector('.workspace>main').scrollTo(0,0)");
        }
      }
      if (i < 8) {
        w.setContentSize(1366, 840);
        await wait();
        assert.ok(
          await run(
            "document.querySelector('.workspace>main').scrollWidth<=document.querySelector('.workspace>main').clientWidth+1",
          ),
        );
        if (process.env.DBM_CAPTURE && i < 8)
          fs.writeFileSync(
            "work/wide" + i + ".png",
            (await w.webContents.capturePage()).toPNG(),
          );
        w.setContentSize(920, 660);
        await wait();
      }
      if (process.env.DBM_CAPTURE)
        fs.writeFileSync(
          "work/module" + i + ".png",
          (await w.webContents.capturePage()).toPNG(),
        );
    }
    clearTimeout(timer);
    app.quit();
  })
  .catch((e) => {
    console.error(e);
    app.exit(1);
  });
