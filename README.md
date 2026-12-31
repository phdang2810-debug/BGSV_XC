# Tool Radas (sample)

An internal web page with widgets for the SW integration flow. This repo only holds fictional data:
**never commit company code, names, URLs, tickets or tokens.**

## Try it

Needs Node.js 20.12 or later and git. There are no packages to install.

```
npm run dev    # the tool with mock GitHub, Jenkins and Jira, at http://127.0.0.1:3000
npm test
```

`npm run dev` always uses the sample config and reads no tokens, so it never touches real systems.
To start over, stop the tool and delete the `data/` folder.

Sample tickets:

| Ticket | What it shows |
|---|---|
| TNR-101 | The full flow: cherry-pick 2 PRs, revert 1 PR, change F195 |
| TNR-102 | A cherry-pick conflict |
| TNR-103 | Tag change only, no cherry-pick or revert |
| TNR-104 | A free-form ticket without a release branch |
| TNR-105 | A conflict caused by a missing related PR, for the Check button |
| TNR-106 | Every git syntax: merge commit, squash, rebase and unmerged PRs, for cherry-pick and revert |
| TNR-107 | Links to merged and unmerged commits instead of PRs |
| TNR-108 | PRs merged into, or meant for, different branches of the same repo |

A BSW path containing `fail` makes the mock GitHub Actions run fail. A destination path that is not absolute makes the
mock Jenkins build fail.

## The flow

The home page has four blocks: **RADAR** (empty for now), **MPC4** (the chain below and the TnR tickets), **Machines** and
**INT Team**. The button at the top switches between light and dark. Everything opens in its own window. The three steps form one chain, but each can be run on its own,
so a failed step can be retried without starting over. The ticket is shared: entering it in one widget fills in the others.

"Continue automatically" starts the next step when the current one passes: 1 → 2, 1 → 2 → 3, or 2 → 3. It runs on the
server, so the page can be closed. The chain ends when a step fails, when the branch gets newer commits before the copy,
when the build log does not hold exactly one output link, or when someone selects "Stop after this step".

1. **Trigger Integration** creates the release branch, cherry-picks, reverts, edits the files, commits, then pushes the
   branch and tag together. Every git command that changes the repo is shown in the console. If anything fails before the
   push, nothing changes on GitHub.
   - **Check** is a dry run that pushes nothing. It reports which links conflict and suggests PRs that may be missing.
     The report is marked out of date as soon as the form changes.
   - Conflicts are resolved block by block on the page. The tool never picks a side by itself.
   - After resolving a conflict you must review and confirm before the push. Without conflicts it pushes automatically.
   - The resolver's name and the files are recorded in the cherry-pick/revert commit. Each run is logged in `data/logs/`.
   - If the form holds details from another ticket, Check and Run stay disabled until you reload or clear them.
   - **Stop** ends a run until the push starts.
2. **GitHub Actions**: ticket → commits linked to it in Jira → branch. It only starts when the latest commit has a tag. KmsOn runs `byd.yaml`, KmsOff runs `OTA.yaml`.
   It asks before starting a second run of the same target on the same branch.
3. **Jenkins Copy**: ticket → branch → latest run of each target on the branch's current commit. For runs that passed, the
   tool finds the Azure link in the log and starts the pipeline with that link and the destination path.

"Load details from ticket" reads the tables of an integration request, like the sample tickets:

| In the ticket | Goes to |
|---|---|
| Table with `Branch` and `Tag` | Base branch and tag name. Without a tag there, the `Internal SW version` |
| Table with a row `F195` and one column per model | F195. A cell may hold the bytes twice, `0x66,0x77` and `102 119`: the decimal ones are used, and a difference is reported |
| Table with a column `PR`, below a line that says "cherrypick" or "revert" | Cherry-pick or revert links. Entries that are not links are reported |
| `KMSOn` or `KMSOff` | The target for "Continue automatically" |

The release branch and the BSW path are entered by hand. `Label: value` lines (`Base branch: ...`, `Tag name: ...`, `F195: s6hc = 102 119 136`,
`Cherry-pick: <link>; <link>`) and free-form tickets, in English or Vietnamese, work too. The tool makes a best guess, lists what it
could not find, and shows the ticket text for comparison.

### INT Team

Shows who is on leave, working from home or in the office today, and a calendar of two weeks. Select your name once, then
click a day in your own row or plan a longer period. Everyone counts as in the office unless a day says otherwise. The home
page shows everyone with today's status, one seat per person: absences are coloured, so free seats
stand out. It uses the last two words of a name ("Huu Dang"), or more when
two people would look the same. The green dot means that person has the tool open. It is not
connected to Teams or Outlook. For a team, the tool has to run in one shared place, so that everyone sees the same list.

### Git syntax for merged and unmerged changes

Before applying anything, the tool checks out the base branch, pulls the latest commit, looks up every link and shows the
syntax in the console. Exactly those commands then run on the release branch.

| Link | Cherry-pick | Revert |
|---|---|---|
| PR merged with a merge commit | `git cherry-pick -x -m 1 <merge commit>` | `git revert --no-edit -m 1 <merge commit>` |
| PR merged by squash | `git cherry-pick -x <squash commit>` | `git revert --no-edit <squash commit>` |
| PR merged by rebase | `git cherry-pick -x <commit>` for each, oldest first | `git revert --no-edit <commit>` for each, newest first |
| PR not merged | `git fetch origin refs/pull/<number>/head`, then `git cherry-pick -x <commit>` for each | Only if its commits are on the base branch: `git revert --no-edit <commit on the base branch>` |
| Commit, merged or not | `git cherry-pick -x <commit>` | `git revert --no-edit <commit>` |

A link to a merge commit also gets `-m 1`.

The tool does not have to be inside the BSW repo. It works on its own clone in `data/workspaces/`. PRs and commits may belong
to any branch of that repo. For a revert, the tool first looks for the change on the base branch: the commit itself, or the
copy made by `git cherry-pick -x`, which it then reverts. If it finds neither, it warns for a merged PR and stops for an
unmerged one.

## Structure

```
config/          sample config
server/          the server, holds tokens and calls APIs
web/             the page and shared UI code
widgets/<id>/    one folder per widget: server.js + client.js + client-help.js
sample-repo/     content of the sample BSW repo, including byd.yaml and OTA.yaml
jenkins/         sample Jenkinsfile, and a real Jenkins to run locally
setup/           scripts that fill real systems with sample data and check the connections
mock/            mock GitHub, Jenkins and Jira
demo/            the static demo for GitHub Pages
```

To add a widget, create a folder `widgets/<id>/` and add `<id>` to `widgets` in the config:

- `server.js`: default export is a function that takes `{ config, env, github, jira, chain }` and returns
  `{ title, description, routes }`. `step` puts it in the chain, and
  `page: 'mpc4'` puts it on the MPC4 page instead of the home page.
- `client.js`: default export is `render(el, api)`. `api.setStatus(text, kind)` updates its block or card, and
  `api.setTile(node)` puts live content in a home page block. Icons are in `web/icons.js`. Name extra
  files `client-*.js`.
- `client-help.js` (optional): default export is `{ steps, topics }`, shown by the Help button of the window.

## Demo on GitHub Pages

https://dinhthithuthuyduphong-bot.github.io/Tool_Radas/

GitHub Pages only serves files, so it cannot run git or keep tokens. The demo runs the real pages and widgets in the browser
with simulated GitHub Actions, Jenkins and Jira. Step 1 replays git runs that were recorded on the real sample repo, so it only
accepts the base branch, F195 and links of the sample tickets. Nothing is pushed or started, and each visitor's changes stay
in their own browser.

Turn it on once under Settings > Pages > Source: GitHub Actions. After that, `.github/workflows/pages.yaml` publishes every push.
After changing step 1 or the sample tickets, record again: `GITHUB_TOKEN=... node demo/record.js <owner>/sample-bsw`.

## Trying it with real systems

This uses a real GitHub repo, Jenkins and Jira, but only fictional content.

1. **GitHub**: create an empty private repo, for example `sample-bsw`. Then run
   `GITHUB_TOKEN=... node setup/github.js <owner>/sample-bsw`. It pushes the sample base SW and creates real PRs: merged with
   a merge commit, by squash and by rebase, and not merged, for several branches. It stops if the repo has other content.
2. **Jira**: create a free Jira Cloud site and a project with the key `TNR`. Install the free app "GitHub for Atlassian" and
   connect the repo, because the tool finds the branch through the commits Jira links to the ticket.
3. **`npm run setup`** asks for the repo, the Jira site and the tokens, creates random Jenkins credentials, and writes `.env` and
   `config/config.local.json`. Tokens needed: a fine-grained GitHub token for the BSW repo only, with Actions (read and write),
   Contents (read) and Pull requests (read), and a Jira API token.
4. **`npm run jenkins`** starts a real Jenkins in Docker at http://127.0.0.1:8080, with the pipeline `sample-folder/copy-output`.
   Use a destination such as `/mnt/share/ota`: the files appear in `data/share/ota`. If the repo is private, first add
   `OUTPUT_TOKEN` to `.env`, a token that can read Contents, so that Jenkins can download the output.
5. `node setup/jira.js TNR` creates the sample tickets with links to the real PRs.
6. `npm run check` tests every connection without starting or changing anything. Then `npm start`.

### On a server, with nothing to install

A GitHub Codespace runs the tool and Jenkins on GitHub's servers. Do steps 1 and 2 above, then:

1. Create a codespace from this repo (Code > Codespaces). Approve the access to the BSW repo, and fill in the secrets
   `JIRA_SITE`, `JIRA_USER` and `JIRA_TOKEN`.
2. It starts everything, creates the sample tickets and checks the connections. The first start takes a few minutes.
3. Open the ports "Tool" and "Jenkins" from the Ports tab. They are private: only your GitHub account can open them.
4. `npm run try-copy` in its terminal lets the Jenkins pipeline copy one real file and compares the result. The workflow
   "Real Jenkins and Jira" does the same on GitHub Actions after every change to that part.

### A Jenkins with its own link

The Dockerfile in `jenkins/` runs on any container host, for example Railway. For sample content only.

1. On the host, create a service from this GitHub repo with **Root Directory** `/jenkins`.
2. Add the variable `JENKINS_PASSWORD`, at least 12 characters. Without it Jenkins stops, because it would be open to everyone.
3. Generate a public domain with target port 8080. Log in there as `tool` with that password. On a host other than Railway, also
   set `JENKINS_PUBLIC_URL` to that address.
4. In this repo, under Settings > Secrets and variables > Actions, add the variable `JENKINS_URL` (the address) and the secret
   `JENKINS_PASSWORD` (the same password). The workflow "Real Jenkins and Jira" then uses that Jenkins instead of a temporary one.

Without a volume, a restart deletes the build history and copied files. The user and the pipeline are created again.

If your network blocks Codespaces, add the three `JIRA_...` values under Settings > Secrets and variables > Actions and run that
workflow instead. It creates the sample tickets and checks every connection, but the tool cannot be opened in a browser.

A codespace stops after 30 minutes without activity and starts everything again when it is opened. That is fine for a trial.
For a team that needs it all day, use a server that is always on, with a login in front of the tool.
To use another BSW repo, change both places in `.devcontainer/devcontainer.json`.

Without an Azure account the sample workflows upload their output to a release of the repo and print that link. Set the
secret `AZURE_STORAGE_KEY` and the variable `AZURE_STORAGE_ACCOUNT` in the repo to use Azure Blob instead.

## Using the company's systems

The plan, phase by phase, is in [MIGRATION.md](MIGRATION.md) (in Vietnamese).
See [ADAPTING.md](ADAPTING.md) (in Vietnamese): what to ask first, the config, where code may have to change, a safe order for
the first runs, and common errors.

## Current limits

- **There is no login.** Anyone who can open the page can push code and start jobs with the server's access, so it only
  listens on `127.0.0.1` by default. Add authentication before opening it to more people.
- Finding commits from a ticket uses an internal Jira API (`dev-status`). It works on Jira Cloud, but is not tested on Jira Server yet.
- Azure links with a SAS signature (`sig=...`) grant download access, and they are visible in the Jenkins build
  parameters. If GitHub masks the link as `***` in the log, the tool cannot read it.
- Automatic chains are kept in memory. Restarting the tool ends them, and the next step must be started by hand.
- Closing or reloading the page keeps the run, but a half-finished conflict resolution is lost. Stopping the tool while it waits for a
  conflict means starting the run again.
- Names of people resolving conflicts are typed in by the user.
- No conflicts does not mean the code is right. It still needs a build and a review by someone who knows the change.
- `data/logs/` contains code diffs and is never cleaned up automatically.
- The ticket and the form are kept when the page is reloaded. A new tab starts empty.
- The machine list is entered by hand and stored in `data/machines.json`, the team and its days in `data/team.json`. Without a
  login, anyone can select any name.
