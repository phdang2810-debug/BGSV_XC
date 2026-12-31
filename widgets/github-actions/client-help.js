export default {
  steps: [
    'Enter the ticket. The tool finds its branch.',
    'Select KmsOn or KmsOff.',
    'Select "Run GitHub Actions" and wait for Passed or Failed.',
  ],
  topics: [
    ['No branch was found', 'Finish Trigger Integration first. After a push, Jira can take a few minutes to link the commit. The tool keeps looking.'],
    ['It says there is no tag', 'Only a tagged commit is built. Trigger Integration pushes the tag together with the branch, so this happens when someone added a commit or pushed the branch by hand. Push a tag on the latest commit, then wait up to half a minute.'],
    ['The build failed', 'Select the run number to open its log on GitHub.'],
    ['Do I need to keep this open?', 'No. You can close this window. The MPC4 page shows the status.'],
  ],
};
