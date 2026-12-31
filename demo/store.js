// Match the original seed order, even if the UI has sorted the saved members.
const originalTeam = [
  'Nguyễn Thị Minh Anh', 'Trần Quốc Gia Bảo', 'Lê Hoàng Phương Linh', 'Phạm Ngọc Minh Anh',
  'Võ Trần Đăng Khoa', 'Đặng Nguyễn Hải Yến', 'Huỳnh Lê Thanh Tùng',
];

// Takes the place of server/store.js on GitHub Pages: keeps the data in this browser.
export function createStore(dataDir, name, initial) {
  const key = `demo:${name}`;
  const saved = localStorage.getItem(key);
  const data = saved ? JSON.parse(saved) : initial();
  const save = () => localStorage.setItem(key, JSON.stringify(data));
  if (name === 'team.json' && !data.rosterVersion) {
    if (saved) {
      const defaults = initial().members;
      for (const member of data.members) {
        const replacement = defaults[originalTeam.indexOf(member.name)]?.name;
        if (replacement && !data.members.some(m => m.name.toLowerCase() === replacement.toLowerCase())) {
          member.name = replacement; // Keep the same ID, selected member and calendar.
        }
      }
    }
    data.rosterVersion = 1;
    save();
  } else if (!saved) save(); // keeps the generated ids after a reload
  return { data, save };
}
