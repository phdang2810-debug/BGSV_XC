import { readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

// Edits the config files and the script. files: paths tracked by git. Returns the changed paths.
export function applyEdits(dir, files, { tag, f195, bswPath }, options, warn) {
  // tagLength counts the two quotes around the tag.
  const { configDir, configPrefix, tagField, tagLength, f195Field, pathScript, pathVariable } = options;
  const configs = files.filter((f) => f.split('/').slice(0, -1).includes(configDir)
    && basename(f).startsWith(configPrefix) && f.endsWith('.json'));
  const changed = new Set();
  const replace = (file, label, pattern, replacement) => {
    const old = replaceInFile(join(dir, file), pattern, replacement);
    if (old.length > 1) throw new Error(`${file}: found ${old.length} ${label} lines, cannot tell which one to change`);
    if (old.length) changed.add(file);
    return old[0];
  };

  const tagLine = new RegExp(`("${tagField}"\\s*:\\s*)"[^"\\r\\n]*"`, 'g');
  const tagged = configs.filter((file) => {
    const found = replace(file, tagField, tagLine, `"${tag.padEnd(tagLength - 2)}"`);
    if (!found) warn(`Tag not changed in ${file}: it has no ${tagField} field`);
    return found;
  });
  if (!tagged.length) throw new Error(`No ${configPrefix}*.json file in the ${configDir} folder has a ${tagField} field`);

  // Tickets write models in capitals, file names do not have to.
  const f195Line = new RegExp(`("${f195Field}"\\s*:\\s*)\\[[^\\]]*\\]`, 'g');
  for (const { model, bytes } of f195) {
    const names = [`${configPrefix}${model}.value.json`, `${configPrefix}${model}.json`];
    const found = configs.filter((f) => names.some((name) => name.toLowerCase() === basename(f).toLowerCase()));
    if (found.length !== 1) throw new Error(`Expected exactly 1 file ${names.join(' or ')} in the ${configDir} folder, found ${found.length}`);
    const old = replace(found[0], f195Field, f195Line, `[${bytes.join(', ')}]`);
    if (!old) throw new Error(`${found[0]}: no ${f195Field} field with values in [ ]`);
    const count = old.match(/\[([^\]]*)\]/)[1].split(',').filter((v) => v.trim()).length;
    if (count && count !== bytes.length) warn(`F195 in ${found[0]} had ${count} values and now has ${bytes.length}`);
  }

  const scripts = files.filter((f) => basename(f) === pathScript);
  if (scripts.length !== 1) throw new Error(`Expected exactly 1 ${pathScript}, found ${scripts.length}`);
  const pathLine = new RegExp(`^([ \\t]*(?:export[ \\t]+)?${pathVariable}=)"[^"\\r\\n]*"`, 'gm');
  if (!replace(scripts[0], pathVariable, pathLine, `"${bswPath}"`)) {
    throw new Error(`${scripts[0]}: no ${pathVariable}="" line`);
  }
  return [...changed];
}

// Writes the file only when there is exactly 1 match. Returns the old text of every match.
function replaceInFile(path, pattern, replacement) {
  const original = readFileSync(path);
  const content = original.toString('utf8');
  if (!Buffer.from(content).equals(original)) throw new Error(`${path} is not UTF-8`);
  const old = content.match(pattern) ?? [];
  if (old.length === 1) writeFileSync(path, content.replace(pattern, (_, start) => start + replacement));
  return old;
}
