'use strict';

const { Menu, app } = require('electron');

/** The macOS menu bar: the usual app/edit/window menus plus Go, with ⌘1–⌘5 for the main pages. */
function buildMenu({ win, isDev, send, openExternal }) {
  const go = (route) => () => send('navigate', route);

  const template = [
    {
      label: app.name,
      submenu: [
        { role: 'about', label: 'About Cipi' },
        { type: 'separator' },
        { label: 'Settings…', accelerator: 'Cmd+,', click: go('#/settings') },
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    {
      label: 'File',
      submenu: [
        { label: 'New App…', accelerator: 'Cmd+N', click: () => send('command', 'new-app') },
        { label: 'Add Server…', accelerator: 'Cmd+Shift+N', click: () => send('command', 'add-server') },
        { type: 'separator' },
        { label: 'Import Connections…', click: () => send('command', 'import-connections') },
        { label: 'Export Connections…', click: () => send('command', 'export-connections') },
        { type: 'separator' },
        { role: 'close' },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'pasteAndMatchStyle' },
        { role: 'delete' },
        { role: 'selectAll' },
        { type: 'separator' },
        { label: 'Find', accelerator: 'Cmd+F', click: () => send('command', 'focus-search') },
      ],
    },
    {
      label: 'View',
      submenu: [
        { label: 'Refresh', accelerator: 'Cmd+R', click: () => send('command', 'refresh') },
        { type: 'separator' },
        { label: 'Toggle Appearance', accelerator: 'Cmd+Shift+L', click: () => send('command', 'toggle-theme') },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
        ...(isDev ? [{ type: 'separator' }, { role: 'reload', accelerator: 'Cmd+Shift+R' }, { role: 'toggleDevTools' }] : []),
      ],
    },
    {
      label: 'Go',
      submenu: [
        { label: 'Dashboard', accelerator: 'Cmd+1', click: go('#/dashboard') },
        { label: 'Apps', accelerator: 'Cmd+2', click: go('#/apps') },
        { label: 'Databases', accelerator: 'Cmd+3', click: go('#/databases') },
        { label: 'Server', accelerator: 'Cmd+4', click: go('#/server') },
        { label: 'Connections', accelerator: 'Cmd+5', click: go('#/connections') },
        { type: 'separator' },
        { label: 'Back', accelerator: 'Cmd+[', click: () => { const w = win(); if (w && w.webContents.navigationHistory.canGoBack()) w.webContents.navigationHistory.goBack(); } },
        { label: 'Forward', accelerator: 'Cmd+]', click: () => { const w = win(); if (w && w.webContents.navigationHistory.canGoForward()) w.webContents.navigationHistory.goForward(); } },
      ],
    },
    { role: 'windowMenu' },
    {
      role: 'help',
      submenu: [
        { label: 'Cipi Documentation', click: () => openExternal('https://cipi.sh/docs') },
        { label: 'REST API Reference', click: () => openExternal('https://cipi.sh/docs/api') },
        { type: 'separator' },
        { label: 'Report an Issue', click: () => openExternal('https://github.com/cipi-sh/desktop/issues') },
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

module.exports = { buildMenu };
