// Takes the place of server/store.js on GitHub Pages: keeps the data in this browser.
export function createStore(dataDir, name, initial) {
  const key = `demo:${name}`;
  const saved = localStorage.getItem(key);
  const data = saved ? JSON.parse(saved) : initial();
  const save = () => localStorage.setItem(key, JSON.stringify(data));
  if (name === 'team.json' && !data.rosterVersion) {
    if (saved) {
      const defaults = initial().members;
      // Match legacy seed entries by checksum, preserving IDs, custom names and days.
      const legacyKeys = [2249195252, 1526004542, 124499813, 630315046, 4027238153, 3958808732, 1942705177];
      for (const member of data.members) {
        const key = [...member.name].reduce((n, c) => (Math.imul(n, 31) + c.codePointAt(0)) >>> 0, 0);
        const next = defaults[legacyKeys.indexOf(key)]?.name;
        if (next && !data.members.some(m => m.name.toLowerCase() === next.toLowerCase())) member.name = next;
      }
    }
    data.rosterVersion = 1;
    save();
  } else if (!saved) save(); // keeps the generated ids after a reload
  return { data, save };
}
