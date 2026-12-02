'use strict';
/* Lightshow Choreographer desktop shell.
 * The app is a single web page (app/index.html). It is served from a tiny local web server bound to 127.0.0.1 so that
 * it runs as a normal http origin: saved shows persist, and Spotify sign-in works (Spotify accepts http://127.0.0.1 redirects).
 * Updates come from this project's GitHub Releases through electron-updater, with a second, independent check as a safety net. */
const { app, BrowserWindow, Menu, dialog, shell, session, net } = require('electron');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { autoUpdater } = require('electron-updater');

const FIRST_PORT = 38475;   // keep stable: saved shows live under this origin
const OWNER_REPO = 'bogey2711-web/Lightshow-Choreographer';
const REPO_URL = 'https://github.com/' + OWNER_REPO;
let win = null, server = null, origin = '', manualCheck = false, outcome = '', shownProblem = false, retries = 0;

/* Everything the updater does is written to a log the user can open from Help, so a failed update is never silent. */
const logPath = () => path.join(app.getPath('userData'), 'update.log');
function ulog(msg) { try { fs.appendFileSync(logPath(), new Date().toISOString() + ' ' + msg + '\n'); } catch (e) { /* ignore */ } }

if (!app.requestSingleInstanceLock()) { app.quit(); }
else app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });

function listen(port, tries) {
  return new Promise((resolve, reject) => {
    const srv = http.createServer((req, res) => {
      const p = new URL(req.url, 'http://127.0.0.1').pathname;
      if (p === '/' || p === '/index.html') {
        let body;
        try { body = fs.readFileSync(path.join(__dirname, 'app', 'index.html')); }
        catch (e) { res.writeHead(500); res.end('Could not read the app.'); return; }
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(body);
      } else { res.writeHead(404); res.end(); }
    });
    srv.once('error', err => {
      if (err.code === 'EADDRINUSE' && tries > 0) resolve(listen(port + 1, tries - 1));
      else reject(err);
    });
    srv.listen(port, '127.0.0.1', () => { server = srv; resolve(srv.address().port); });
  });
}

function createWindow() {
  win = new BrowserWindow({
    width: 1480, height: 920, minWidth: 980, minHeight: 640,
    backgroundColor: '#0a0c11', title: 'Lightshow Choreographer v' + app.getVersion(), autoHideMenuBar: true,
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false }
  });
  win.on('page-title-updated', e => e.preventDefault());   // keep the version in the title bar
  win.loadURL(origin + '/');
  win.on('closed', () => { win = null; });
  // Links to other sites open in the normal browser; only the app itself and Spotify sign-in stay inside the window.
  // While the window is on a Spotify sign-in page (not the app), let the sign-in work normally: "Continue with Google / Facebook / Apple"
  // use extra pages and pop-ups, and blocking them is what made the sign-in fail.
  const inApp = () => { try { return win.webContents.getURL().startsWith(origin); } catch (e) { return true; } };
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (!/^https:\/\//.test(url)) return { action: 'deny' };
    if (!inApp() || /^https:\/\/accounts\.spotify\.com\//.test(url)) return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, parent: win } };
    shell.openExternal(url); return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    const u = new URL(url);
    if (url.startsWith(origin) || u.hostname === 'accounts.spotify.com' || !inApp()) return;
    e.preventDefault();
    if (u.protocol === 'https:') shell.openExternal(url);
  });
}

function setupMenu() {
  // Deliberately no Edit menu: the app uses Ctrl+C / Ctrl+X / Ctrl+V / Ctrl+Z itself for lighting nodes.
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'View', submenu: [
      { role: 'reload' }, { role: 'togglefullscreen' }, { type: 'separator' },
      { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'resetZoom' } ] },
    { label: 'Help', submenu: [
      { label: 'Check for updates…', click: () => checkForUpdates(true) },
      { label: 'Show the update log', click: () => { ulog('log opened'); shell.openPath(logPath()); } },
      { label: 'Download the latest installer', click: () => shell.openExternal(REPO_URL + '/releases/latest') },
      { label: 'Project page on GitHub', click: () => shell.openExternal(REPO_URL) },
      { type: 'separator' },
      { label: 'About', click: () => dialog.showMessageBox(win, {
          type: 'info', title: 'About', message: 'Lightshow Choreographer',
          detail: `Version ${app.getVersion()}\nSpotify redirect address: ${origin}/\nUpdates: ${REPO_URL}/releases` }) } ] }
  ]));
}

const newer = (a, b) => {   // is version a newer than b?
  const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) { if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0); }
  return false;
};

/* Independent safety net: ask GitHub for the newest release directly. If the automatic update did not work, offer the installer,
   but only when that release actually has its files attached (a release can be public for a minute or two before they finish uploading). */
async function fallbackCheck(userInitiated) {
  try {
    const res = await net.fetch(`https://api.github.com/repos/${OWNER_REPO}/releases/latest`,
      { headers: { 'User-Agent': 'Lightshow-Choreographer', 'Accept': 'application/vnd.github+json' } });
    if (!res.ok) throw new Error('GitHub answered ' + res.status);
    const rel = await res.json(), latest = String(rel.tag_name || '').replace(/^v/, ''), names = (rel.assets || []).map(a => a.name);
    const ready = names.includes('latest.yml') && names.some(n => /\.exe$/i.test(n));
    ulog(`fallback check: latest=${latest} current=${app.getVersion()} filesReady=${ready}`);
    if (latest && newer(latest, app.getVersion())) {
      if (!ready) {
        ulog('newest release is still being published');
        if (userInitiated) dialog.showMessageBox(win, { type: 'info', message: `Version ${latest} is being published right now.`, detail: 'Its files are still uploading. Try Help → Check for updates again in a few minutes; the app will then download it by itself.' });
        return;
      }
      const r = await dialog.showMessageBox(win, {
        type: 'info', buttons: ['Download the new installer', 'Not now'], defaultId: 0, cancelId: 1,
        title: 'Update available', message: `Version ${latest} is available (you have ${app.getVersion()}).`,
        detail: 'The automatic update did not complete, so you can download the installer and run it. It installs over the top and keeps your saved shows. Help → Show the update log explains what went wrong.' });
      if (r.response === 0) shell.openExternal(rel.html_url);
    } else if (userInitiated) {
      dialog.showMessageBox(win, { type: 'info', message: 'You have the latest version.', detail: `Version ${app.getVersion()}` });
    }
  } catch (err) {
    ulog('fallback check failed: ' + (err && err.message || err));
    if (userInitiated) dialog.showMessageBox(win, { type: 'warning', message: 'Could not check for updates.', detail: String(err && err.message || err) + '\n\nCheck your internet connection, or download the latest installer from the Help menu.' });
  }
}

function checkForUpdates(manual) {
  if (!app.isPackaged) {
    if (manual) dialog.showMessageBox(win, { type: 'info', message: 'Updates are only checked in the installed app.' });
    return;
  }
  manualCheck = !!manual;
  ulog('checking for updates (' + (manual ? 'manual' : 'automatic') + '), current ' + app.getVersion());
  autoUpdater.checkForUpdates().catch(err => {
    ulog('checkForUpdates rejected: ' + (err && err.message || err));
  });
}

function setupUpdates() {
  autoUpdater.logger = { info: m => ulog('info ' + m), warn: m => ulog('warn ' + m), error: m => ulog('error ' + m), debug: () => {} };
  if (!app.isPackaged) return;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('update-available', info => {
    outcome = 'available'; ulog('update available: ' + info.version);
    if (manualCheck) dialog.showMessageBox(win, { type: 'info', message: `Version ${info.version} is available.`, detail: 'It is downloading now. You will be asked to restart when it is ready.' });
  });
  autoUpdater.on('update-not-available', () => {
    outcome = 'none'; ulog('no update available');
    if (manualCheck) dialog.showMessageBox(win, { type: 'info', message: 'You have the latest version.', detail: `Version ${app.getVersion()}` });
    manualCheck = false;
  });
  autoUpdater.on('download-progress', p => ulog('downloading ' + Math.round(p.percent) + '%'));
  autoUpdater.on('update-downloaded', async info => {
    outcome = 'available'; manualCheck = false; ulog('update downloaded: ' + info.version);
    const r = await dialog.showMessageBox(win, {
      type: 'info', buttons: ['Restart and update', 'Later'], defaultId: 0, cancelId: 1,
      title: 'Update ready', message: `Version ${info.version} has been downloaded.`,
      detail: 'Restart to install it. Your shows are saved automatically. If you choose Later, it installs when you close the app.' });
    if (r.response === 0) autoUpdater.quitAndInstall(true, true);   // silent install, then reopen the app
  });
  autoUpdater.on('error', err => {
    const msg = String(err && err.message || err);
    outcome = 'error'; ulog('updater error: ' + msg);
    const wasManual = manualCheck; manualCheck = false;
    if (wasManual) { fallbackCheck(true); return; }
    // An automatic check that fails is usually a release that is still uploading: retry quietly a few times before saying anything.
    if (retries < 3) { retries++; ulog(`will check again in 2 minutes (${retries}/3)`); setTimeout(() => { outcome = ''; checkForUpdates(false); }, 2 * 60 * 1000); return; }
    if (!shownProblem) { shownProblem = true; fallbackCheck(false); }
  });
  checkForUpdates(false);
  // If the automatic check has not produced an answer after a minute, ask GitHub directly.
  setTimeout(() => { if (!outcome) { ulog('no answer from the updater after 60 s'); fallbackCheck(false); } }, 60 * 1000);
  setInterval(() => checkForUpdates(false), 4 * 60 * 60 * 1000);
}

app.whenReady().then(async () => {
  // The page only needs normal web features; refuse camera, microphone, location and the rest.
  session.defaultSession.setPermissionRequestHandler((wc, permission, cb) => cb(false));
  try { origin = 'http://127.0.0.1:' + await listen(FIRST_PORT, 20); }
  catch (e) { dialog.showErrorBox('Lightshow Choreographer', 'Could not start the local app server.\n' + e.message); app.quit(); return; }
  ulog('started version ' + app.getVersion() + (app.isPackaged ? '' : ' (not packaged)'));
  setupMenu();
  createWindow();
  setupUpdates();
});
app.on('window-all-closed', () => { if (server) server.close(); app.quit(); });
