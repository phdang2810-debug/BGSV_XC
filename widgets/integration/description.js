import { parseBlocks, plain } from '../../web/wiki-table.js';

// Reads a ticket description to pre-fill the form. Tickets may use the tables of an
// integration request, follow "Label: value", or be free-form, in
// English or Vietnamese, so the result is only a suggestion: the user always reviews it before running.
const IS = String.raw`\s*(?::|=|->|\|{1,2}|(?:là|is)(?=\s))\s*`;
const VALUE = String.raw`([\w][\w./-]*)`;

const findValue = (text, fullName, shortName) => {
  const match = text.match(new RegExp(`(?<![\\p{L}\\w])${fullName}${IS}${VALUE}`, 'iu'))
    ?? text.match(new RegExp(`^[\\s|#-]*${shortName}${IS}${VALUE}`, 'imu'));
  return match?.[1].replace(/[.\/-]+$/, '') ?? '';
};

// target: KmsOn or KmsOff when the ticket names exactly one. warnings: what the user has to look at.
export function parseDescription(description) {
  const blocks = parseBlocks(description ?? '');
  const tables = readTables(blocks);
  // Tables that were understood are left out of the text, except for a mark where a PR table was.
  const text = plain(blocks.map((b, i) => (typeof b === 'string' ? b : tables.used.has(i) ? `\n\0${i}\0\n` : b.raw)).join('\n'));
  const { links, warnings } = findLinks(text, tables.pulls);
  const targets = new Set([...plain(description ?? '').matchAll(/(?<![a-z])kms[ _-]?(on|off)(?![a-z])/gi)].map((m) => m[1].toLowerCase()));
  return {
    baseBranch: tables.baseBranch || findValue(text, 'base[ -]?branch', 'base'),
    releaseBranch: findValue(text, 'release[ -]?branch', 'release'),
    tag: tables.tag || findValue(text, '(?:sw[ -]?)?tag[ -]?name', '(?:sw[ -]?)?tag'),
    f195: tables.f195.join('; ') || findF195(text),
    ...links,
    target: targets.size === 1 ? `Kms${targets.has('on') ? 'On' : 'Off'}` : '',
    warnings: [...tables.warnings, ...warnings],
  };
}

// The tables of an integration ticket: version, F195 of each model, branch and tag, and PRs.
function readTables(blocks) {
  const found = { baseBranch: '', tag: '', f195: [], pulls: new Map(), used: new Set(), warnings: [] };
  let version = '';
  blocks.forEach((block, index) => {
    if (typeof block === 'string') return;
    const rows = block.rows.map((row) => row.map((cell) => plain(cell.text).trim()));
    const [head, ...body] = rows;
    const column = (pattern) => head.findIndex((name) => pattern.test(name));
    const use = () => found.used.add(index);

    const branch = column(/^(base )?branch$/i);
    const tag = column(/^tag( name)?$/i);
    if (branch >= 0 && body.length) {
      use();
      const [row] = body;
      found.baseBranch ||= refOf(row[branch]);
      if (tag >= 0) found.tag ||= refOf(row[tag]);
      if (body.length > 1) found.warnings.push(`The branch table has ${body.length} rows. Only the first one was used.`);
      const commit = row[column(/commit/i)];
      if (commit && !/latest|newest|mới nhất/i.test(commit)) {
        found.warnings.push(`The ticket names commit "${commit}", but the tool starts from the latest commit of the branch.`);
      }
      return;
    }

    const pull = column(/^(PRs?|pull requests?|commits?|links?)$/i);
    if (pull >= 0) {
      use();
      found.pulls.set(index, body.map((row) => row[pull] ?? '').filter(Boolean));
      return;
    }

    const f195 = body.find((row) => /^F195\b/i.test(row[0]));
    if (f195) {
      use();
      f195.slice(1).forEach((text, i) => {
        const model = head[i + 1] ?? '';
        if (!text) return;
        const { bytes, differs } = readBytes(text);
        if (!bytes.length || !/^[\w-]+$/.test(model)) found.warnings.push(`F195 ${model ? `of ${model} ` : ''}could not be read: "${text.replace(/\s+/g, ' ')}".`);
        else found.f195.push(`${model} = ${bytes.join(' ')}`);
        if (differs) found.warnings.push(`F195 of ${model}: the hexadecimal and the decimal values in the ticket are not the same.`);
      });
      return;
    }

    const row = rows.find(([name]) => /^internal sw version$/i.test(name));
    if (row) {
      use();
      version = refOf(row[1]);
    }
  });
  if (version && found.tag && version !== found.tag) {
    found.warnings.push(`The internal SW version (${version}) differs from the tag (${found.tag}).`);
  }
  found.tag ||= version;
  return found;
}

const refOf = (text = '') => text.match(/^[\w][\w./-]*$/)?.[0] ?? '';

// A cell may give the same bytes twice: "0x66,0x77" and below it "102 119". The decimal ones go into the config file.
function readBytes(text) {
  const hex = (text.match(/(?<!\w)0x[0-9a-f]{1,2}(?!\w)/gi) ?? []).map(Number);
  const rest = text.replace(/(?<!\w)0x[0-9a-f]{1,2}(?!\w)/gi, ' ').trim();
  const decimal = /^[\d\s,]+$/.test(rest) ? rest.split(/[\s,]+/).filter(Boolean).map(Number) : [];
  return { bytes: decimal.length ? decimal : hex, differs: hex.length > 0 && decimal.length > 0 && hex.join() !== decimal.join() };
}

// In paragraphs that mention F195, find "<model> ... <bytes>".
function findF195(text) {
  const byte = '(?:0x[0-9a-f]{1,2}|\\d{1,3})';
  const pattern = new RegExp(
    String.raw`(?<![\p{L}\w])(?!(?:change[sd]?|set|is|to|of|for|and|with|values?)(?![\w-]))([a-z][\w-]*)(?![\p{L}])(?:[\s:=|>\-{]|change[sd]?|set|is|to|đổi|thành|sang|là)*?[\s:=|>{](${byte}(?:[\s,]+${byte})+)(?![\p{L}\w])(?![\s,]+[0-9a-f]{2}(?![\p{L}\w]))`,
    'giu',
  );
  return text.split(/\n\s*\n/).filter((part) => /F195/i.test(part))
    .flatMap((part) => part.split('\n'))
    .filter((line) => !/https?:/.test(line))
    .flatMap((line) => [...line.replace(/F195/gi, ' ').matchAll(pattern)])
    .map(([, model, bytes]) => `${model} = ${bytes.split(/[\s,]+/).map(Number).join(' ')}`)
    .join('; ');
}

// Each PR/commit link belongs to the nearest keyword before it in the same paragraph. pulls: the cells of the
// PR tables, whose place in the text is marked with \0<number>\0.
function findLinks(text, pulls) {
  const links = { cherryPick: [], revert: [] };
  const names = { cherryPick: 'cherry-pick', revert: 'revert' };
  const warnings = [];
  const tokens = /(cherry[ -]?pick)|(revert)|(https?:\/\/[^\s|\];,<>"]+)|\0(\d+)\0|(\n\s*\n)/gi;
  const isLink = (link) => /\/(pull|commit)\//.test(link);
  const clean = (link) => link.replace(/[.)]+$/, '');
  let current = null;
  let hasLink = false;
  for (const [, cherryPick, revert, link, table, gap] of text.matchAll(tokens)) {
    if (cherryPick || revert) {
      current = cherryPick ? 'cherryPick' : 'revert';
      hasLink = false;
    } else if (table) {
      const cells = pulls.get(Number(table));
      if (!cells) continue;
      if (!current) warnings.push('A PR table was not used: the text above it says neither "cherry-pick" nor "revert".');
      for (const cell of current ? cells : []) {
        const found = [...new Set((cell.match(/https?:\/\/[^\s|\];,<>"]+/g) ?? []).map(clean).filter(isLink))];
        links[current].push(...found);
        if (!found.length) warnings.push(`"${cell}" in the ${names[current]} table is not a PR or commit link.`);
      }
      current = null;
    } else if (gap) {
      if (hasLink) current = null;
    } else if (current && isLink(link)) {
      links[current].push(clean(link));
      hasLink = true;
    }
  }
  return { links: { cherryPick: links.cherryPick.join('; '), revert: links.revert.join('; ') }, warnings };
}
