// Shared by the recorder and the player.

// Recorded in place of what the user types, and replaced again when the demo plays.
export const PLACEHOLDERS = {
  ticket: 'PLACEHOLDER-999', releaseBranch: 'int/PLACEHOLDER-BRANCH', tag: 'PLACEHOLDER_TAG', bswPath: '/PLACEHOLDER/BSW', user: 'PLACEHOLDER_USER',
};

// What must match a recording: everything that changes which git commands run.
export const inputKey = ({ baseBranch, f195, cherryPick, revert }) => JSON.stringify([
  baseBranch, f195.map((f) => `${f.model}=${f.bytes}`), cherryPick.map((c) => c.sha ?? c.pull), revert.map((c) => c.sha ?? c.pull),
]);

export const choiceKey = ({ files = [] }) =>
  files.map((f) => f.side ?? f.choices.map((c) => c.choice).join('+')).join('|') || 'confirm';
