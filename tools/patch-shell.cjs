// Patches the DSH Desktop shell (app.asar) so the window has Apple-style rounded
// corners: frameless + transparent window, no opaque background repaints, macOS
// traffic-light IPC bridge, and the page's own rounded shell shows the desktop.
//
//   node tools/patch-shell.cjs            apply (validates, backs up once)
//   node tools/patch-shell.cjs --dry      validate only, do not swap
//   node tools/patch-shell.cjs --restore  put app.asar.bak-titlebar back
//
// Written to survive DSH updates: the anchors are matched by shape, not by a
// fixed bundle layout, so a new release only needs re-running this script.
process.noAsar = true;
const fs = require('node:fs');
const crypto = require('node:crypto');
const path = require('node:path');

const RES = process.env.DSH_DESKTOP_RESOURCES || 'D:/DeepSeek Harness/DSH Desktop/resources';
const ASAR = path.join(RES, 'app.asar');
const BAK = path.join(RES, 'app.asar.bak-titlebar');
const NEW = path.join(RES, 'app.asar.new');

const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const align4 = (n) => (n + 3) & ~3;

if (process.argv.includes('--restore')) {
  if (!fs.existsSync(BAK)) throw new Error('no backup at ' + BAK);
  fs.copyFileSync(BAK, ASAR);
  console.log('restored app.asar from', BAK);
  process.exit(0);
}

function parse(buf) {
  const headerSize = buf.readUInt32LE(4);
  const jsonLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.toString('utf8', 16, 16 + jsonLen));
  return { json, dataStart: 8 + headerSize };
}

function walk(node, prefix, out) {
  for (const [name, entry] of Object.entries(node.files)) {
    const p = prefix ? `${prefix}/${name}` : name;
    if (entry.files) walk(entry, p, out);
    else if (entry.unpacked) continue;
    else if (entry.size !== undefined) out.push({ path: p, entry });
  }
}

/* ---------------------------------------------------------------- main edits */
function patchMain(text) {
  let next = text;
  const applied = [];

  /* 1. Windows window chrome: frameless + transparent instead of caption overlay
        (Electron only composites alpha for frameless windows on Windows).
        Two shapes exist in the wild:
          0.14+  desktopWindowChrome() returns the caption object
          <=0.13 the options object spells the same fields inline          */
  const chromeRe = /return \{\s*titleBarStyle: "hidden",\s*titleBarOverlay: windowsTitleBarOverlay\(isDark\),\s*autoHideMenuBar: true,\s*backgroundColor: isDark \? "#141416" : "#f8f8f6"\s*\};/;
  const legacyOverlay = 'titleBarOverlay: windowsTitleBarOverlay(nativeTheme.shouldUseDarkColors),';
  if (chromeRe.test(next)) {
    next = next.replace(chromeRe, 'return { titleBarStyle: "hidden", frame: false, transparent: true, autoHideMenuBar: true, backgroundColor: "#00000000" };');
    applied.push('window chrome -> frameless+transparent (0.14 shape)');
  } else if (next.includes(legacyOverlay)) {
    next = next.replace(legacyOverlay, '');
    const anchor = 'show: false,\n    title: "",';
    if (!next.includes(anchor)) throw new Error('main: window options anchor not found');
    next = next.replace(anchor, 'show: false,\n    ...isWindows ? { transparent: true } : {},\n    title: "",');
    const winBlock = '...isWindows ? {\n      titleBarStyle: "hidden",';
    if (next.includes(winBlock)) next = next.replace(winBlock, '...isWindows ? {\n      titleBarStyle: "hidden",\n      frame: false,');
    const solidBg = 'backgroundColor: process.platform === "darwin" ? "#00000000" : nativeTheme.shouldUseDarkColors ? "#141416" : "#f8f8f6",';
    if (next.includes(solidBg)) next = next.replace(solidBg, 'backgroundColor: "#00000000",');
    applied.push('window chrome -> frameless+transparent (legacy shape)');
  } else if (next.includes('transparent: true') && next.includes('frame: false')) {
    applied.push('window chrome already patched');
  } else {
    throw new Error('main: Windows window-chrome block not found (bundle layout changed?)');
  }

  /* 2. Theme sync must not repaint an opaque background colour. */
  const bgRe = /function windowsChromeBackground\(isDark\) \{\s*return isDark \? "#141416" : "#ffffff";\s*\}/;
  const legacyBg = 'else window.setBackgroundColor(isDark ? "#141416" : "#ffffff");';
  if (bgRe.test(next)) {
    next = next.replace(bgRe, 'function windowsChromeBackground(isDark) { return "#00000000"; }');
    applied.push('theme background -> transparent');
  } else if (next.includes(legacyBg)) {
    next = next.split(legacyBg).join('else window.setBackgroundColor("#00000000");');
    applied.push('theme background -> transparent (legacy)');
  } else if (next.includes('setBackgroundColor("#00000000")') || next.includes('windowsChromeBackground(isDark) { return "#00000000"; }')) {
    applied.push('theme background already transparent');
  } else {
    throw new Error('main: windows background helper not found');
  }

  /* 3. With the overlay gone, setTitleBarOverlay throws — guard every call. */
  const callRe = /(\w+)\.setTitleBarOverlay\(windowsTitleBarOverlay\(isDark\)\);/g;
  if (callRe.test(next) && !next.includes('__lgNoOverlay')) {
    next = next.replace(callRe, 'try{ $1.setTitleBarOverlay(windowsTitleBarOverlay(isDark)); }catch(__lgNoOverlay){}');
    applied.push('setTitleBarOverlay guarded');
  }

  /* 4. Window / taskbar icon: Electron can override the executable's embedded
        icon per window, so the official brand mark is used instead. */
  const iconAnchor = 'show: false,\n    title: app.getName(),';
  if (next.includes(iconAnchor) && !next.includes('resourcesPath + "/icon.png"')) {
    next = next.replace(
      iconAnchor,
      'show: false,\n    icon: process.resourcesPath + "/icon.png",\n    title: app.getName(),',
    );
    applied.push('window icon -> resources/icon.png');
  }

  /* 4b. DevTools protocol on a fixed port so the running window can be inspected
         and driven while customising the shell (no token juggling). */
  if (!next.includes('remote-debugging-port') && next.includes('import("electron")')) {
    next = 'import("electron").then(({ app }) => { try { app.commandLine.appendSwitch("remote-debugging-port", "9333"); } catch (error) {} });\n' + next;
    applied.push('cdp port 9333 enabled');
  }

  /* 5. Window-control IPC for the traffic lights the plugin draws. */
  if (!next.includes('lg:window')) {
    next += `
void import("electron").then(({ ipcMain, BrowserWindow }) => {
  if (globalThis.__lgWindowIpc) return;
  globalThis.__lgWindowIpc = true;
  ipcMain.on("lg:window", (event, action) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win || win.isDestroyed()) return;
    if (action === "min") win.minimize();
    else if (action === "max") { if (win.isMaximized()) win.unmaximize(); else win.maximize(); }
    else if (action === "close") win.close();
  });
}).catch(() => {});
`;
    applied.push('lg:window ipc added');
  }

  return { next, applied };
}

/* ------------------------------------------------------------- preload edits */
function patchPreload(text) {
  const applied = [];
  if (text.includes('lgWindow')) return { next: text, applied: ['preload bridge already present'] };
  const bridge = `
;(() => {
  try {
    const { contextBridge, ipcRenderer } = require("electron");
    contextBridge.exposeInMainWorld("lgWindow", {
      minimize: () => ipcRenderer.send("lg:window", "min"),
      toggleMaximize: () => ipcRenderer.send("lg:window", "max"),
      close: () => ipcRenderer.send("lg:window", "close")
    });
  } catch (error) {}
})();
`;
  applied.push('lgWindow preload bridge added');
  return { next: text + bridge, applied };
}

/* --------------------------------------------------------------- archive i/o */
const original = fs.readFileSync(ASAR);
const { json, dataStart } = parse(original);
const pkgEntry = json.files['package.json'];
const pkg = JSON.parse(original.toString('utf8', dataStart + Number(pkgEntry.offset), dataStart + Number(pkgEntry.offset) + pkgEntry.size));
const mainPath = (pkg.main || './out/main/index.js').replace(/^\.\//, '');

const leaves = [];
walk(json, '', leaves);
const preloadLeaf = leaves.find((l) => /^out\/preload\/.*\.cjs$/.test(l.path));
const mainLeaf = leaves.find((l) => l.path === mainPath);
if (!mainLeaf) throw new Error('main entry not found in archive: ' + mainPath);
if (!preloadLeaf) throw new Error('preload entry not found in archive');

console.log('archive', (original.length / 1048576).toFixed(1), 'MB | version', pkg.version, '| main', mainPath, '| preload', preloadLeaf.path);

const payloads = [];
const report = [];
for (const leaf of leaves) {
  const start = dataStart + Number(leaf.entry.offset);
  const bytes = original.subarray(start, start + leaf.entry.size);
  let out = bytes;
  if (leaf === mainLeaf) {
    const res = patchMain(bytes.toString('utf8'));
    out = Buffer.from(res.next, 'utf8');
    report.push(...res.applied.map((a) => 'main: ' + a));
  } else if (leaf === preloadLeaf) {
    const res = patchPreload(bytes.toString('utf8'));
    out = Buffer.from(res.next, 'utf8');
    report.push(...res.applied.map((a) => 'preload: ' + a));
  }
  if (out !== bytes) {
    leaf.entry.size = out.length;
    leaf.entry.integrity = { algorithm: 'SHA256', hash: sha(out), blockSize: 4194304, blocks: [sha(out)] };
    console.log('patched', leaf.path, bytes.length, '->', out.length);
  }
  payloads.push({ leaf, bytes: out });
}
console.log(report.join('\n'));

let offset = 0;
for (const item of payloads) {
  item.leaf.entry.offset = String(offset);
  offset += item.bytes.length;
}

const headerJson = Buffer.from(JSON.stringify(json), 'utf8');
const jsonLen = headerJson.length;
const padBytes = align4(4 + jsonLen) - (4 + jsonLen);
const size2 = 4 + jsonLen + padBytes;
const size1 = 4 + size2;
const head = Buffer.alloc(8 + size1);
head.writeUInt32LE(4, 0);
head.writeUInt32LE(size1, 4);
head.writeUInt32LE(size2, 8);
head.writeUInt32LE(jsonLen, 12);
headerJson.copy(head, 16);

const fd = fs.openSync(NEW, 'w');
fs.writeSync(fd, head);
for (const item of payloads) fs.writeSync(fd, item.bytes);
fs.closeSync(fd);
console.log('wrote', NEW, (fs.statSync(NEW).size / 1048576).toFixed(1), 'MB');

/* validate a full re-read before swapping */
const check = fs.readFileSync(NEW);
const parsed = parse(check);
const checkLeaves = [];
walk(parsed.json, '', checkLeaves);
let bad = 0;
for (const leaf of checkLeaves) {
  const start = parsed.dataStart + Number(leaf.entry.offset);
  const bytes = check.subarray(start, start + leaf.entry.size);
  const expected = leaf.entry.integrity && leaf.entry.integrity.hash;
  if (expected && sha(bytes) !== expected) bad += 1;
}
console.log('integrity failures:', bad);
if (bad !== 0) throw new Error('validation failed, original archive untouched');

if (process.argv.includes('--dry')) {
  fs.unlinkSync(NEW);
  console.log('dry run: archive valid, not swapped');
  process.exit(0);
}
if (!fs.existsSync(BAK)) fs.copyFileSync(ASAR, BAK);
fs.copyFileSync(NEW, ASAR);
fs.unlinkSync(NEW);
console.log('app.asar replaced; backup at', BAK);
