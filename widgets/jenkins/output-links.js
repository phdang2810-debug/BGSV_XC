// Finds output links in a GitHub Actions log. Returns unique [{ name, url }].
export function findOutputLinks(log, pattern) {
  const plain = log.replace(/\x1b\[[0-9;]*m/g, '');
  const urls = plain.match(new RegExp(pattern, 'g')) ?? [];
  // Logs also echo commands (links with $VARIABLES) and mask secrets as ***. Those links are unusable.
  const usable = urls.map((u) => u.replace(/[.,;)\]]+$/, '')).filter((u) => !/[$]|\*\*\*/.test(u));
  return [...new Set(usable)].map((url) => ({ name: fileName(url), url }));
}

const fileName = (url) => {
  // GitHub release files have a number as path, so the sample workflow adds the name to the link.
  const name = url.match(/[?&]name=([\w.-]+)/)?.[1];
  if (name) return name;
  const path = url.replace(/[?#].*$/, '');
  return path.slice(path.lastIndexOf('/') + 1) || path;
};
