// Only the simulated Jenkins, for using the tool with a real GitHub and Jira before there is access to a real Jenkins.
//   npm run mock-jenkins
import { createMockJenkins } from './jenkins.js';

createMockJenkins().listen(4002, '127.0.0.1', () => console.log('Simulated Jenkins: http://127.0.0.1:4002/job/sample-folder/job/copy-output/'));
