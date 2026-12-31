export default {
  steps: [
    'Enter the ticket and select "Load details from ticket".',
    'Compare the form with the original ticket text, correct it if needed, and enter the BSW path.',
    'Select "Check". It is a trial run and pushes nothing.',
    'When there are no problems, select "Run and push". To start the next steps by themselves, tick "Continue automatically" first.',
  ],
  topics: [
    ['What does "Continue automatically" do?', 'When this step passes, the tool starts GitHub Actions, and then Jenkins Copy if you ticked it too. It goes on when you close the page. If a step fails, nothing after it starts, and you can retry from that step. To end it early, use "Stop after this step" on the MPC4 page.'],
    ['What happens when I run it?', 'The tool creates the release branch, applies the cherry-picks, then the reverts, updates the tag name, F195 and BSW path, commits, and pushes the branch and tag together. GitHub only changes at that last step.'],
    ['Which git command is used for a PR?', 'It depends on how the PR was merged, and the console shows it before running. Merge commit: git cherry-pick -x -m 1 <merge commit>. Squash: git cherry-pick -x <squash commit>. Rebase: git cherry-pick -x for each commit. Not merged: the PR is fetched first, then git cherry-pick -x for each of its commits. Reverts use git revert --no-edit in the same way, newest commit first. An unmerged PR can only be reverted if its commits are already on the base branch.'],
    ['Check found a conflict', 'Look at the suggested PRs under the conflict. If one is missing from the ticket, select "Add to the list" and check again. If not, run it anyway and resolve the conflict on this page.'],
    ['How do I resolve a conflict?', 'For each block, keep the release version, use the PR version, use both, or edit the result. If you are not sure, use "Copy details to ask someone". The run keeps waiting. You review the result once more before it is pushed.'],
    ['It says the branch or tag is already on GitHub', 'That name was pushed before. Use another name, or delete the old branch and tag on GitHub first.'],
    ['A command takes too long', 'Select "Stop". It works until the push starts, and nothing is pushed.'],
  ],
};
