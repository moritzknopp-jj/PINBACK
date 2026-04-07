// Electron Preload Script
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  runBacktest: (payload) => ipcRenderer.invoke('backtest:run', payload),
  runBacktest5: (payload) => ipcRenderer.invoke('backtest:run5', payload),
  validateScript: (payload) => ipcRenderer.invoke('backtest:validate', payload),
  runOptimization: (payload) => ipcRenderer.invoke('backtest:optimize', payload),
  runStressTests: (payload) => ipcRenderer.invoke('backtest:stress', payload),
  runWalkForward: (payload) => ipcRenderer.invoke('backtest:walkForward', payload),
  runMonteCarlo: (payload) => ipcRenderer.invoke('backtest:monteCarlo', payload),
  exportResults: (payload) => ipcRenderer.invoke('backtest:export', payload),
  pickPineFile: () => ipcRenderer.invoke('files:pickPine'),
  pickDataFile: () => ipcRenderer.invoke('files:pickData')
});
