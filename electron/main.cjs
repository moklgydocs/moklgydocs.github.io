const { app, BrowserWindow, protocol } = require('electron');
const path = require('path');
const { serveFile, resolveAppFile } = require('./serve.cjs');

const DIST = path.join(__dirname, '..', 'src', '.vuepress', 'dist');

// 注册为标准安全协议,保证 localStorage / fetch 等 Web 能力可用(必须在 ready 前调用)
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, bypassCSP: true },
  },
]);

app.whenReady().then(() => {
  // 用 app:// 协议托管 dist 目录,让 VuePress 生成的绝对路径(/assets/...)正常工作
  protocol.handle('app', (request) => {
    const { pathname } = new URL(request.url);
    const rel = decodeURIComponent(pathname);
    const filePath = resolveAppFile(DIST, rel);
    if (!filePath) return new Response(null, { status: 404 });
    return serveFile(filePath, request);
  });

  const win = new BrowserWindow({
    width: 1366,
    height: 900,
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  });
  win.loadURL('app://localhost/index.html');
});

app.on('window-all-closed', () => {
  app.quit();
});
