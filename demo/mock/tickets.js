// The sample tickets, used by the mock Jira and by tools/setup/jira.js. They follow the layout of an integration request:
// tables for the version, F195, the branch and the PRs, in Jira's text format.
import { BASE_BRANCH } from './sample-repo.js';

const table = (head, rows) => [`||${head.join('||')}||`, ...rows.map((row) => `|${row.map((cell) => cell || ' ').join('|')}|`)].join('\n');
const toHex = (byte) => `0x${byte.toString(16).toUpperCase().padStart(2, '0')}`;

// f195: { MODEL: [bytes] }. cherryPick, revert: [link, person, change point] for each PR.
function request({ note, tag, base = BASE_BRANCH, f195, cherryPick = [], revert = [], build = 'KMSOn' }) {
  const models = Object.keys(f195 ?? {});
  const pulls = (rows) => table(['PR', 'Resp', 'Change point'], rows);
  return [
    `*Pls integrate the ${tag} CSW pkg*, and put it into Artifactory`,
    note,
    table(['Input', 'Content'], [['*Internal SW version*', tag]]),
    f195 && '* _update the Data in F195_',
    f195 && [
      `| |${models.map((model) => `*${model}*`).join('|')}|`,
      `|*F195*|${models.map((model) => `*${f195[model].map(toHex).join(',')}*\\\\ ${f195[model].join(' ')}`).join('|')}|`,
    ].join('\n'),
    `|Component|Branch|Last commit|Tag|\n|BSW|${base}|latest commit|${tag}|`,
    cherryPick.length && 'cherrypick following PR',
    cherryPick.length && pulls(cherryPick),
    revert.length && 'revert following PR',
    revert.length && pulls(revert),
    '*SW INT:*',
    `# ${build} + OTA`,
  ].filter(Boolean).join('\n\n');
}

// pr(number): link of a sample PR. commit(number): link of its last commit.
export const createTickets = ({ pr, commit }) => [
  {
    number: 101, summary: 'SW Integration S6HC SAMPLE_BSW_1.0.0', status: 'Open', priority: 'High', assignee: 'Phung Huu Dang',
    description: request({
      tag: 'SAMPLE_BSW_1.0.0', f195: { S6HC: [0x66, 0x77, 0x88] },
      cherryPick: [[pr(12), 'Phung Huu Dang', 'Diagnostics'], [pr(13), 'Dinh Thi Thu Thuy', 'OTA retry']],
      revert: [[pr(10), 'Phan Thanh An', 'CAN timeout']],
    }),
  },
  {
    number: 102, summary: 'SW Integration with a cherry-pick conflict', status: 'Open', priority: 'High', assignee: 'Dinh Thi Thu Thuy',
    description: request({
      note: 'Sample ticket for conflict handling: "Change VOLTAGE_LIMIT" changes the same line as the base branch.',
      tag: 'SAMPLE_BSW_1.0.1', f195: { S7EV: [0x44, 0x55, 0x66] }, build: 'KMSOff',
      cherryPick: [[pr(14), 'Dinh Thi Thu Thuy', 'Voltage limit']],
    }),
  },
  {
    number: 103, summary: 'SW Integration, tag change only', status: 'In Progress', priority: 'Medium', assignee: null,
    description: request({ note: 'Only the tag changes: no PRs and no F195.', tag: 'SAMPLE_BSW_1.1.0', base: 'main' }),
  },
  {
    number: 104, summary: 'SW Integration, free-form ticket', status: 'Open', priority: 'Medium', assignee: 'Phan Thanh An',
    description: `Hi team, please prepare a new build for s7ev.

* The tag name is *SAMPLE_BSW_1.2.0*, base branch = {{${BASE_BRANCH}}}
* F195 of s7ev changes to 77 88 99
* Please cherry pick [PR diagnostic|${pr(12)}] and ${pr(15)}, then revert ${pr(10)}.

For reference only: ${pr(14)}`,
  },
  {
    number: 105, summary: 'SW Integration with a missing related PR', status: 'Open', priority: 'High', assignee: 'Dinh Thi Thu Thuy',
    description: request({
      note: 'Sample ticket for the Check button: "Tune timer" builds on "Raise timer period", which this ticket does not mention.',
      tag: 'SAMPLE_BSW_1.3.0', cherryPick: [[pr(12), 'Phung Huu Dang', 'Diagnostics'], [pr(18), 'Dinh Thi Thu Thuy', 'Timer tuning']],
    }),
  },
  {
    number: 106, summary: 'SW Integration with merged and unmerged PRs', status: 'Open', priority: 'High', assignee: 'Phung Huu Dang',
    description: request({
      note: 'Every git syntax in one run. The change points say how each PR was merged.', tag: 'SAMPLE_BSW_1.4.0',
      cherryPick: [[pr(12), 'Phung Huu Dang', 'Merge commit'], [pr(13), 'Dinh Thi Thu Thuy', 'Squash'], [pr(15), 'Phan Thanh An', 'Rebase'], [pr(16), 'Phung Huu Dang', 'Not merged']],
      revert: [[pr(10), 'Dinh Thi Thu Thuy', 'Merged'], [pr(19), 'Phan Thanh An', 'Not merged']],
    }),
  },
  {
    number: 107, summary: 'SW Integration with merged and unmerged commits', status: 'Open', priority: 'Medium', assignee: 'Phan Thanh An',
    description: request({
      note: 'Links to commits instead of PRs.', tag: 'SAMPLE_BSW_1.5.0',
      cherryPick: [[commit(17), 'Phung Huu Dang', 'Merged'], [commit(19), 'Dinh Thi Thu Thuy', 'Not merged']],
      revert: [[commit(10), 'Phan Thanh An', 'Merged']],
    }),
  },
  {
    number: 108, summary: 'SW Integration with PRs from several branches', status: 'Open', priority: 'High', assignee: 'Phung Huu Dang',
    description: request({
      note: 'All PRs are in the same repo, but for different branches.', tag: 'SAMPLE_BSW_1.6.0',
      cherryPick: [[pr(12), 'Phung Huu Dang', 'Merged into main'], [pr(20), 'Dinh Thi Thu Thuy', 'Merged into develop'], [pr(22), 'Phan Thanh An', 'For develop, not merged']],
      revert: [[pr(21), 'Phung Huu Dang', 'Merged into release/2026.11, cherry-picked onto the base branch']],
    }),
  },
];
