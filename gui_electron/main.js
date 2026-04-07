// Electron Main Process
const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');

function getPythonCommand() {
  if (process.platform === 'win32') {
    return ['py', ['-3']];
  }
  return ['python3', []];
}

function runPython(payload) {
  return new Promise((resolve, reject) => {
    const [command, baseArgs] = getPythonCommand();
    const scriptPath = path.join(__dirname, '..', 'main.py');
    const py = spawn(command, [...baseArgs, scriptPath], {
      cwd: path.join(__dirname, '..'),
      windowsHide: true
    });

    let stdout = '';
    let stderr = '';

    py.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
    });

    py.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });

    py.on('error', (err) => {
      reject(new Error(`Python process failed: ${err.message}`));
    });

    py.on('close', (code) => {
      if (!stdout) {
        reject(new Error(stderr || `Python exited with code ${code}`));
        return;
      }

      let parsed;
      try {
        parsed = JSON.parse(stdout.trim());
      } catch (e) {
        reject(new Error(`Invalid backend response: ${stdout}\n${stderr}`));
        return;
      }

      if (!parsed.ok) {
        reject(new Error(parsed.error || 'Unknown backend error'));
        return;
      }

      resolve(parsed.data);
    });

    py.stdin.write(JSON.stringify(payload));
    py.stdin.end();
  });
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1200,
    height: 800,
    icon: path.join(__dirname, '..', 'icon.ico'),
    backgroundColor: '#000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true
    },
    frame: true,
    roundedCorners: true
  });
  win.loadFile(path.join(__dirname, 'index.html'));
}

app.whenReady().then(() => {
  createWindow();
  app.on('activate', function () {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', function () {
  if (process.platform !== 'darwin') app.quit();
});

ipcMain.handle('backtest:run', async (_event, payload) => {
  return runPython({ action: 'run_backtest', ...payload });
});

ipcMain.handle('backtest:run5', async (_event, payload) => {
  return runPython({ action: 'run_automation_5', ...payload });
});

ipcMain.handle('backtest:validate', async (_event, payload) => {
  return runPython({ action: 'validate_script', ...payload });
});

ipcMain.handle('backtest:optimize', async (_event, payload) => {
  return runPython({ action: 'run_optimization', ...payload });
});

ipcMain.handle('backtest:stress', async (_event, payload) => {
  return runPython({ action: 'run_stress_tests', ...payload });
});

ipcMain.handle('backtest:walkForward', async (_event, payload) => {
  return runPython({ action: 'run_walk_forward', ...payload });
});

ipcMain.handle('backtest:monteCarlo', async (_event, payload) => {
  return runPython({ action: 'run_monte_carlo', ...payload });
});

ipcMain.handle('backtest:export', async (_event, payload) => {
  return runPython({ action: 'export_results', ...payload });
});

ipcMain.handle('files:pickPine', async () => {
  const result = await dialog.showOpenDialog({
    properties: ['openFile'],
    filters: [{ name: 'Text Files', extensions: ['txt', 'pine'] }, { name: 'All Files', extensions: ['*'] }]
  });
  if (result.canceled || !result.filePaths.length) {
    return null;
  }
  const filePath = result.filePaths[0];
  return {
    path: filePath,
    content: fs.readFileSync(filePath, 'utf-8')
  };
});

ipcMain.handle('files:pickData', async () => {
  const result = await dialog.showOpenDialog({
    properties: ['openFile'],
    filters: [{ name: 'Data Files', extensions: ['csv', 'json'] }]
  });
  if (result.canceled || !result.filePaths.length) {
    return null;
  }
  return result.filePaths[0];
});
