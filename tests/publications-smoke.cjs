const { app, BrowserWindow } = require("electron");
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const pause = require("node:timers/promises").setTimeout;
const dir = fs.mkdtempSync(path.join(app.getPath("temp"), "dbm-pubs-"));
app.setPath("userData", dir);
const timeout = setTimeout(() => app.exit(1), 20000);
app
  .whenReady()
  .then(async () => {
    require("esbuild").buildSync({
      stdin: {
        loader: "tsx",
        resolveDir: process.cwd(),
        contents: `
 import {PickerScope} from "./ui/Picker"; import React from "react";import {createRoot} from "react-dom/client";
 import {People} from "./ui/People";import {initial} from "./shared/people";import {Access} from "./ui/Access";import {Studio} from "./ui/Studio";import {Statistics} from "./ui/Statistics"; import {metrics} from "./shared/stats"; import {Journal} from "./ui/Journal";import {Moderation} from "./ui/Moderation";import {defaults} from "./shared/modules"; import {Queue,Listening} from "./ui/Player"; import {MusicPanel} from "./ui/MusicPanel";import {Sources} from "./ui/Sources";import {PublicationsPanel} from "./ui/Publications";
const values=Object.fromEntries(Object.keys(metrics).map(k=>[k,5]));
 const stats={start:20000,end:20001,zone:0,current:values,members:2,heat:Array(168).fill(1),series:[{label:"Today",values}],people:[{...values,id:"1",name:"Ник",level:3}],channels:[{...values,id:"2",name:"чат"}]};
 const common={roles:[{id:"123456789012345678",name:"test"}],channels:[{id:"c",name:"#test"}],busy:false,run:async command=>window.last=command};
 createRoot(document.getElementById("root")).render(<PickerScope api={{command:async t=>({directory:[{id:"123456789012345678",name:"Кирилл",hint:"@test"}]})}} guild="g" project={1}><Moderation guild={{policy:{enabled:true,auto:false,days:30},modules:{...common,assignable:[],rules:defaults}}} busy={false} save={async p=>window.policy=p} saveRules={async r=>window.rules=r} act={async (a,done)=>{window.member=a;done("OK")}}/><Journal guild={{modules:{...common,voiceChannels:[],membersReady:true}}} request={async task=>{window.journal=task;return {page:{counts:{messages:1},rows:[{seq:42,category:"messages",kind:"Удаление",before:"текст",event:"event",created:1,delivery:0}]}}}}/><Sources {...common} status={{accounts:{youtube:true,twitch:true,vk:true,telegram:true},subscriptions:{vk:[{name:'Алиса',login:'alice'}],telegram:[{name:'Алиса',login:'alice'}]},twitch:{login:'viewer',clientId:'client123',channels:[{name:'Алиса',login:'alice'},{name:'Bob',login:'bob'}]},feeds:[],waiting:false}}/><PublicationsPanel {...common} items={[]}/><MusicPanel {...common} status={{interfaces:["Ethernet","tun0"],route:"",channel:"",current:"",queue:[],volume:60,paused:false,repeat:false,seconds:0,dj:"",lists:[],note:""}}/><Statistics g={{modules:common}} request={async task=>{window.statsTask=task;return {stats}}}/><section id="player14"><Queue s={{entries:[{title:"Track"}]}} send={common.run}/><Listening s={{history:{recent:[{event:"event",title:"Track",replay:1,played:1,ms:1000,count:1}],best:[],total:1000}}} channel="c" send={common.run}/></section><Studio g={{name:"Server",members:2,modules:{...common,assignable:[]}}} request={async task=>{window.studioTask=task;return {studio:{entries:[],emojis:[]}}}}/><div id="controls16"><Access g={{name:"Server",id:"g",modules:common}} request={async task=>{window.cmd16=task;return {access:{directory:[],items:[{id:"ping",label:"Тест"},{id:"music play",label:"Музыка"}],config:task.config??{rules:{}}}}}}/></div><div id="members17"><People g={{name:"Server",id:"g",modules:{...common,assignable:common.roles}}} load={async()=>({})} request={async t=>{window.membersTask=t;return {people:{config:t.config??initial(),templates:[],leases:[],history:[],refs:[],pending:[]}}}}/></div></PickerScope>);`,
      },
      bundle: true,
      outfile: path.join(dir, "main.js"),
    });
    fs.copyFileSync("ui/index.html", path.join(dir, "index.html"));
    fs.copyFileSync("dist/renderer/main.css", path.join(dir, "main.css"));
    const w = new BrowserWindow({
      show: false,
      webPreferences: { backgroundThrottling: false },
    });
    await w.loadFile(path.join(dir, "index.html"));
    const run = (code) =>
      w.webContents.executeJavaScript(code).catch(async (e) => {
        console.error(
          code,
          await w.webContents.executeJavaScript(
            "document.body.innerText.slice(0,260)",
          ),
        );
        throw e;
      });
    await pause(450);
    const set = async (sel, v) =>
      run(
        `{const e=document.querySelector(${JSON.stringify(sel)});Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e),'value').set.call(e,${JSON.stringify(v)});e.dispatchEvent(new Event(e.tagName==="SELECT"?"change":"input",{bubbles:true}));}`,
      );
    const click = async (sel) =>
      run("document.querySelector(" + JSON.stringify(sel) + ").click()");
    await pause(100);

    await pause(100);
    const tab17 = async (n) => {
      await click(".people17 section:first-child button:nth-child(" + n + ")");
      await pause(60);
    };
    await click(".people17 .noticeAdd24 button");
    await pause(60);
    await click(".people17 .notice24");
    await set(".people17 .noticeDialog24[open] textarea", "Hello {user}");
    await pause(50);
    await click(".noticeDialog24[open] .primary");
    await tab17(5);
    await click("#bannerLibrary button");
    await click("#bannerLibrary .sheetBody24 > button");
    await run("document.querySelector('#bannerLibrary dialog').close()");
    await pause(75);
    for (const n of [2, 3, 4, 6, 7, 8]) await tab17(n);
    await click(".people17 footer [data-save]");
    await pause(120);
    assert.equal(
      await run("window.membersTask.config.notices[0].text"),
      "Hello {user}",
    );
    assert.equal(
      await run("window.membersTask.config.designs[0].layers.length"),
      3,
    );
    assert.ok(await run("!!document.querySelector('.people17.inlineEditor')"));
    console.log("PASS: members, banner presets and section tabs");

    await pause(60);
    await pause(120);
    await set(".access16 [aria-label='Найти в каталоге']", "ping");
    await pause(50);
    await click(".access16 .category24 button:last-child");
    await pause(50);
    assert.equal(
      await run(
        "document.querySelector('.access16 .commandPage h2').innerText",
      ),
      "/ping",
    );
    await set(".access16 [aria-label='Доступность']", "false");
    await pause(60);
    const chooseFrom = async (sel) => {
      await run(
        "document.querySelector(" +
          JSON.stringify(sel) +
          ").scrollIntoView({block:'center'})",
      );
      await pause(80);
      await click(sel);
    };
    await click(".commandEditor main>.modtabs button:nth-child(3)");
    await pause(80);
    await chooseFrom(".access16 [aria-label='Разрешённые пользователи']");
    await pause(120);
    await click(".access16 .entityMenu:popover-open .entityOption");
    await pause(50);
    await click(
      ".access16 .entityMenu:popover-open .entityBottom button:last-child",
    );
    assert.match(
      await run("document.querySelector('.access16 .entityTag').textContent"),
      /Кирилл/,
    );
    await click(".access16 [data-save]");
    await pause(100);
    assert.equal(await run("window.cmd16.config.rules.ping.enabled"), false);
    assert.equal(
      await run("window.cmd16.config.rules.ping.users[0]"),
      "123456789012345678",
    );
    await click(".access16 .entityTag");
    await pause(50);
    await click(".access16 [data-save]");
    await pause(50);
    assert.equal(await run("window.cmd16.config.rules.ping.users.length"), 0);
    await click(".access16 .entityLabel button");
    await pause(50);
    await click(".access16 [data-save]");
    await pause(50);
    assert.equal(await run("window.cmd16.config.rules.ping.users"), undefined);
    assert.ok(await run("!!document.querySelector('.access16.inlineEditor')"));
    console.log("PASS: command search and configuration");

    await pause(60);
    await pause(100);
    assert.equal(
      await run(
        "document.querySelectorAll('.studio15 option[value=youtube],.studio15 option[value=telegram],.studio15 option[value=publication]').length",
      ),
      0,
    );
    assert.equal(
      await run(
        "document.querySelector('.studio15').textContent.includes('Запланировать публикацию')",
      ),
      false,
    );
    await set(".studio15 #main15", "Привет, {server}");
    await click(".composeNav button:nth-child(2)");
    assert.ok(await run("document.querySelector('.library15').offsetWidth>0"));
    await click(".composeNav button:first-child");
    assert.equal(
      await run("document.querySelector('#main15').value"),
      "Привет, {server}",
    );
    await pause(100);
    assert.ok(
      await run(
        "document.querySelector('.message15').innerText.includes('Server')",
      ),
    );
    await click(".studio15 header button");
    await pause(80);
    assert.equal(await run("document.querySelector('#main15').value"), "");
    await click(".studio15 header button:nth-of-type(2)");
    await pause(850);
    assert.equal(await run("window.studioTask.op"), "draft");
    assert.ok(await run("!!document.querySelector('.studio15.inlineEditor')"));
    console.log("PASS: studio preview, undo, redo and autosave");

    await pause(60);
    await pause(120);
    await click(".stats13 [data-inspect='Активность по часам']");
    await pause(80);
    assert.equal(
      await run("document.querySelectorAll('.heat13 i').length"),
      168,
    );
    for (const i of [2, 3, 4, 5]) {
      await click(".stats13 > .modtabs button:nth-child(" + i + ")");
      await pause(80);
      if (i === 2 || i === 3) {
        await click(".stats13 .item13 button");
        await pause(80);
        assert.equal(
          await run(
            i === 2 ? "window.statsTask.user" : "window.statsTask.channel",
          ),
          i === 2 ? "1" : "2",
        );
      }
      if (i === 4)
        assert.ok(
          await run(
            "document.querySelector('.stats13').innerText.includes('Ник')",
          ),
        );
    }
    await click(".stats13 .check input");
    await pause(50);
    await run(
      "Array.from(document.querySelectorAll('.stats13 [data-save]')).find(b=>b.offsetWidth).click()",
    );
    await pause(70);
    assert.equal(await run("window.statsTask.config.enabled"), true);
    console.log(
      "PASS: stats charts, member, channel, leaderboard and settings",
    );

    await pause(60);
    const tab = async (n) => {
      await click(".modtabs button:nth-child(" + n + ")");
      await pause(45);
    };
    await tab(2);
    await click(".mod11 [data-inspect]");
    await pause(70);
    await click(".mod11 .chapterBody > button:not([data-return]):not(.back24)");
    await pause(50);
    assert.equal(
      await run(
        "document.querySelector('.mod11 .modbox input[type=number]').value",
      ),
      "1",
    );
    await click(".mod11 .chapterBody > .actions .primary");
    await pause(50);
    assert.equal(await run("window.policy.steps[0].action"), "warn");
    await tab(3);
    await click(".rules11 .filterGrid button:nth-child(3)");
    await pause(40);
    await click(".rules11 .modbox .check input");
    await pause(40);
    await click(".rules11 .actions .primary");
    await pause(40);
    assert.ok(await run("window.rules.checks.includes('links')"));
    await tab(4);
    assert.ok(
      await run(
        "document.querySelector('.mod11').innerText.includes('массовый вход')",
      ),
    );
    await tab(5);
    assert.ok(
      await run(
        "document.querySelector('.mod11').innerText.includes('Общие исключения')",
      ),
    );
    await tab(6);
    await chooseFrom(".mod11 .entityOpen");
    await pause(100);
    await click(".mod11 .entityOption");
    await pause(40);
    await click(".mod11 .chapterBody > button");
    await pause(40);
    assert.equal(await run("window.member.user"), "123456789012345678");
    await tab(7);
    await tab(8);
    assert.ok(
      await run(
        "document.querySelector('.mod11').innerText.includes('Отмена наказаний')",
      ),
    );
    console.log("PASS: moderation tabs, steps, rules and member lookup");

    await pause(60);
    await pause(80);
    const auditTab = async (n) => {
      await click(".journal12 .modtabs button:nth-child(" + n + ")");
      await pause(70);
    };
    await auditTab(2);
    await click(".journal12 [data-inspect]");
    await pause(70);
    await set(".journal12 input[type=search]", "Поиск");
    await pause(50);
    await click(".journal12 button[type=submit]");
    await pause(60);
    assert.equal(await run("window.journal.filter.text"), "Поиск");
    await click(".journal12 .detail24:has(.jrrow) > .open24");
    await pause(60);
    assert.ok(
      await run(
        "document.querySelector('.jrrow').innerText.includes('До · текст')",
      ),
    );
    await run(
      "document.querySelector('.jrrow .back24')?.click();document.querySelector('.journal12 dialog[open]')?.close()",
    );
    await pause(60);
    await click(".journal12 [data-inspect]");
    await pause(80);
    await click(".journal12 form .actions button:nth-child(3)");
    await pause(60);
    assert.equal(await run("window.journal.format"), "csv");
    await click(".journal12 .modtabs button:last-child");
    await pause(80);
    await click(".journal12 .check input");
    await pause(60);
    await click(".journal12 [data-save].primary");
    await pause(70);
    assert.equal(await run("window.journal.config.enabled"), true);
    assert.equal(await run("window.journal.config.text"), false);
    console.log(
      "PASS: audit dashboard, search, details, export request and privacy defaults",
    );

    await click(".sources summary");
    assert.deepEqual(
      await run(
        "Array.from(document.querySelector('.sources .providers').querySelectorAll('button'),b=>b.textContent.trim())",
      ),
      ["YouTube", "Telegram"],
    );
    for (const n of [2, 1]) {
      await click(".sources .providers button:nth-child(" + n + ")");
      await pause(50);
      if (n !== 1) {
        await set(".sources input[type=search]", "АЛИ");
        await pause(50);
        assert.equal(
          await run("document.querySelector('.sources select').options.length"),
          2,
        );
        await set(".sources select", "alice");
        await pause(50);
        assert.equal(
          await run(
            "document.querySelector('.sources input[placeholder]:not([type=search]):not([type=password]):not([placeholder^=\"+\"])').value",
          ),
          "alice",
        );
      }
    }
    await set(
      ".sources input[placeholder^='youtube.com']",
      "https://www.youtube.com/@kuplinovplay",
    );
    await set(".sources select", "c");
    await pause(80);
    await click(".sources .primary");
    await pause(100);
    assert.equal(await run("window.last.action"), "subscribe");
    const panel = ".publications:not(.sources) ";
    await click(panel + "summary");
    await set(panel + "select", "c");
    await set(panel + "textarea", "Проверка");
    await set(panel + "input[type=datetime-local]", "2099-01-01T10:00");
    await pause(100);
    await click(panel + ".primary");
    await pause(90);
    assert.equal(await run("window.last.action"), "add");
    assert.equal(await run("window.last.draft.content"), "Проверка");
    await pause(60);
    await set(".music select", "c");
    await set(".music select[aria-label]", "Ethernet");
    await pause(70);
    assert.equal(await run("window.last.action"), "route");
    assert.equal(await run("window.last.name"), "Ethernet");
    await set(".music select[aria-label='Сеть для YouTube']", "tun0");
    await pause(70);
    assert.equal(await run("window.last.action"), "youtubeRoute");
    assert.equal(await run("window.last.name"), "tun0");
    await click(".music input[type=checkbox]");
    await pause(80);
    assert.equal(await run("window.last.action"), "doh");
    assert.equal(await run("window.last.enabled"), true);
    await set(".music .songSearch input", "https://youtu.be/YE7VzlLtp-4");
    await pause(80);
    await click(".music .songSearch .primary");
    assert.equal(await run("window.last.action"), "play");
    assert.equal(await run("window.last.channel"), "c");
    await run(
      "[...document.querySelectorAll('.music button')].find(b=>b.textContent.includes('Проверить звук')).click()",
    );
    await click(".ask20 .primary");
    assert.equal(await run("window.last.action"), "test");
    await set(".music .songSearch input", "Кино — Группа крови");
    await pause(80);
    await click(".music .songSearch .primary");
    assert.equal(await run("window.last.url"), "Кино — Группа крови");
    await set(".music .songSearch input", "Artist");
    await pause(60);
    const musicClick = async (label) => {
      await run(
        "[...document.querySelectorAll('.music button')].find(x=>x.textContent.trim()===" +
          JSON.stringify(label) +
          ").click()",
      );
      await pause(65);
    };
    await musicClick("Найти");
    assert.equal(await run("window.last.action"), "search");
    await musicClick("Следующим");
    assert.equal(await run("window.last.next"), true);
    await musicClick("Настройки");
    await musicClick("Сохранить настройки музыки");
    assert.equal(await run("window.last.rules.idle"), 60);
    await click("#player14 button[title='Удалить из очереди']");
    assert.equal(await run("window.last.op"), "delete");
    await pause(50);
    await click("#player14 .history14 .song14 button");
    assert.equal(await run("window.last.action"), "replay");
    console.log(
      "PASS: music search, queue, options, history and playback request",
    );
    console.log(
      "PASS: YouTube and Telegram only, create subscription and schedule in isolated Electron",
    );

    clearTimeout(timeout);
    app.quit();
  })
  .catch((e) => {
    console.error(e);
    app.exit(1);
  });
