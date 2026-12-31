export default {
  steps: [
    'Enter the ticket. The tool finds the outputs of its passed builds.',
    'Select the output to copy.',
    'Enter the destination path and select "Run copy".',
  ],
  topics: [
    ['The output list is empty', 'GitHub Actions must have passed on the latest commit of the branch, and its log must contain the Azure link.'],
    ['The copy failed', 'Select the build number to open its log in Jenkins. Check that the destination path is absolute and that Jenkins can write to it.'],
  ],
};
