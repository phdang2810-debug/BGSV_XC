// Takes the place of server/store.js on GitHub Pages: keeps the data in this browser.
export function createStore(dataDir, name, initial) {
  const key = `demo:${name}`;
  const saved = localStorage.getItem(key);
  const data = saved ? JSON.parse(saved) : initial();
  const save = () => localStorage.setItem(key, JSON.stringify(data));
  if (!saved) save(); // keeps the generated ids after a reload
  return { data, save };
}
