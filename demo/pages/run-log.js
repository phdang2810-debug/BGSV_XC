// Takes the place of widgets/integration/run-log.js on GitHub Pages: logs last until the page is reloaded.
export function createRunLogs() {
  const logs = [];
  return {
    start(ticket, kind) {
      const log = { name: `${logs.length + 1}`, ticket, kind, status: 'unfinished', startedAt: new Date().toISOString(), text: '' };
      logs.unshift(log);
      return { write: (text) => { log.text += `${text}\n`; }, finish: (status) => { log.status = status; } };
    },
    list: () => logs.map(({ text, ...log }) => log),
    read: (name) => logs.find((l) => l.name === name)?.text ?? '',
  };
}
