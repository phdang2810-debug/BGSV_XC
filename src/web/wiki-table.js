// Reads the text format of Jira descriptions. Used by the server and by the page.

// Removes Jira formatting: *bold*, _italic_, {{code}}, {color:red}, and backslashes before symbols.
export const plain = (text) => text
  .replace(/\{color(?::[^}]*)?\}|\{\{|\}\}|\{[*_]\}|[*`]/g, '')
  .replace(/(?<![\p{L}\w])_([^_\n]+)_(?![\p{L}\w])/gu, '$1')
  .replace(/\\([^\p{L}\d\s\\])/gu, '$1')
  .replace(/\u00a0/g, ' ');

// Splits a description into lines (strings) and tables ({ rows, raw }). A row is a list of { text, header }.
export function parseBlocks(description) {
  const lines = description.replace(/\r/g, '').split('\n');
  const blocks = [];
  let table = null;
  for (let i = 0; i < lines.length; i++) {
    if (!/^\s*\|/.test(lines[i])) {
      table = null;
      blocks.push(lines[i]);
      continue;
    }
    // A cell may hold line breaks, so a row ends at the first line that ends with "|".
    let end = i;
    while (end < lines.length && !/\|\s*$/.test(lines[end]) && (end === i || !/^\s*\|/.test(lines[end]))) end++;
    if (end >= lines.length || (end > i && /^\s*\|/.test(lines[end]))) end = i;
    const raw = lines.slice(i, end + 1).join('\n');
    i = end;
    if (!table) blocks.push(table = { rows: [], raw: '' });
    table.rows.push(splitRow(raw.trim()));
    table.raw += `${raw}\n`;
  }
  return blocks;
}

function splitRow(row) {
  // Links contain "|" too: [text|address].
  const body = row.replace(/\[[^\]\n]*\]/g, (link) => link.replaceAll('|', '\0')).replace(/\|{1,2}$/, '');
  return [...body.matchAll(/(\|{1,2})([^|]*)/g)].map(([, mark, text]) => ({
    header: mark === '||', text: text.replaceAll('\0', '|').replace(/\\\\/g, '\n').trim(),
  }));
}
