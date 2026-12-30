const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  { spawnSync } = require("node:child_process");
const { version, productName } = require("../package.json");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "DBM чистый профиль "));
const dir = path.join(root, "app");
try {
  function copy(source, target) {
    fs.mkdirSync(target);
    for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
      const a = path.join(source, entry.name),
        b = path.join(target, entry.name);
      if (entry.isDirectory()) copy(a, b);
      else if (entry.isFile()) fs.copyFileSync(a, b);
    }
  }
  copy(path.resolve("release", version, productName), dir);
  console.log("Copied");
  const resources = path.join(dir, "resources/app");
  const pkg = JSON.parse(
    fs.readFileSync(path.join(resources, "package.json"), "utf8"),
  );
  fs.writeFileSync(
    path.join(resources, "qa.cjs"),
    'const {app,dialog}=require(\'electron\')\nconst fs=require("node:fs"),assert=require("node:assert/strict")\napp.setPath("userData",process.env.QA_PROFILE)\nconst result=process.env.QA_RESULT\nconst fail=err=>{fs.writeFileSync(result,String(err));app.exit(1)}\ndialog.showErrorBox=(title,body)=>fail(title+" "+body)\nsetTimeout(()=>fail("timeout"),30000).unref()\napp.once("browser-window-created",(_,w)=>{\nw.show=w.focus=()=>{}\nw.webContents.once("did-finish-load",async()=>{\ntry{\nassert.ok(app.isPackaged)\nconst api=action=>w.webContents.executeJavaScript("window.manager.execute("+JSON.stringify(action)+")")\nconst before=await api({type:"read"})\nif(process.env.QA_FIRST==="1"){\nassert.equal(before.projects.length,0)\nawait api({type:"create",name:"Тестовый проект"})\n}else assert.equal(before.projects[0].name,"Тестовый проект")\nconst prefs=await w.webContents.executeJavaScript(\'window.manager.desktop("get")\')\nassert.ok(prefs.tray)\nw.close()\nassert.ok(!w.isDestroyed()&&!w.isVisible())\nfs.writeFileSync(result,"PASS")\napp.quit()\n}catch(e){fail(e)}\n})\n})\nrequire("./"+require("./package.json").qaMain)\n',
  );
  fs.writeFileSync(
    path.join(resources, "package.json"),
    JSON.stringify({ ...pkg, qaMain: pkg.main, main: "qa.cjs" }),
  );
  const profile = path.join(root, "profile");
  fs.mkdirSync(profile);
  for (const n of [1, 2]) {
    const result = path.join(root, String(n) + ".txt");
    console.log("Starting", n);
    const child = spawnSync(path.join(dir, productName + ".exe"), [], {
      cwd: dir,
      windowsHide: true,
      timeout: 50000,
      env: {
        ...process.env,
        Path: process.env.SystemRoot + "\\System32",
        NODE_PATH: "",
        QA_FIRST: String(n),
        QA_PROFILE: profile,
        QA_RESULT: result,
      },
    });
    if (child.status !== 0 || fs.readFileSync(result, "utf8") !== "PASS")
      throw Error(
        fs.existsSync(result)
          ? fs.readFileSync(result, "utf8")
          : "No result " + child.status,
      );
    console.log("PASS isolated Windows executable, tray and profile", n);
  }
} finally {
  fs.rmSync(root, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 500,
  });
}
