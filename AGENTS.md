<div align="center">
<h1 align="center">🤖 Agent Rules 🤖</h1>

<h3 align="center">Binding rules for every AI agent in this repo: what it holds, how a change reaches develop, and what never changes without the Owner.</h3>

<p align="center">
    <img src="https://img.shields.io/badge/BINDING-dc2626?style=for-the-badge&labelColor=353535" alt="Binding" />
    <img src="https://img.shields.io/badge/PULL_REQUESTS_ONLY-2563eb?style=for-the-badge&labelColor=353535" alt="Pull requests only" />
</p>
</div>

<br />

> [!NOTE]
> **Scope.** This repository is the GitHub profile of `sgx4u`. GitHub shows its root `README.md` on the profile page. It holds no package, no build and no dependencies, so every change is to the README, its images, or the repository setup under `.github`.

<br />

<h2 id="table-of-contents">📑 Table of contents</h2>

- [What is in the repository](#what-is-in-the-repository)
- [Working a change](#working-a-change)
- [Protected files](#protected-files)
- [Git and pull requests](#git-and-pull-requests)
- [Public-safe content](#public-safe-content)
- [When you are unsure](#when-you-are-unsure)
- [Checks](#checks)

<br />

<h2 id="what-is-in-the-repository">🧭 What is in the repository</h2>

| Path                                         | What it is                                                                               |
| -------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `README.md`                                  | The profile page GitHub shows on the account                                             |
| `logo.svg`                                   | The profile logo                                                                         |
| `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`        | These rules. `CLAUDE.md` and `GEMINI.md` only point here                                 |
| `.editorconfig`                              | UTF-8, LF line endings, 4-space indent, final newline                                    |
| `.gitattributes`                             | Git stores and checks out every text file with LF line endings                           |
| `.github/CODEOWNERS`                         | `sgx4u` owns every path                                                                  |
| `.github/PULL_REQUEST_TEMPLATE.md`           | The template every pull request fills in                                                 |
| `.github/protected-files.txt`                | The protected paths and the exempt authors                                               |
| `.github/scripts/protected-files.mjs`        | The matcher that `check-protected-files` runs                                            |
| `.github/workflows/protected-files.yml`      | The `check-protected-files` check                                                        |
| `.github/workflows/require-pull-request.yml` | The `require-pull-request` check, which makes a pull request the only way into `develop` |
| `.githooks/pre-push`                         | Refuses a `git push` that would create, update or delete `develop`                       |
| `.claude/settings.json`, `.claude/hooks/`    | A Claude Code hook that blocks an agent's shell command that pushes to `develop`         |

<br />

<h2 id="working-a-change">🎯 Working a change</h2>

1. **Set up the clone.** If `git config core.hooksPath` does not print `.githooks`, run `git config core.hooksPath .githooks` once. Git never runs hooks from a cloned repository on its own. The Claude Code hook needs `node` on the `PATH`, and it loads after the folder is opened in Claude Code once and its project settings are accepted.
2. **Check what is in flight.** Run `git fetch`, then `gh pr list --state open`. Do not start work an open pull request already covers.
3. **Branch** from `develop` with a short name that says what changes, such as `docs/update-tech-stack` or `ci/pin-checkout`.
4. **Change only what was asked.** Keep the README's existing structure: the centred header, the `###` sections with their icons, and `<br />` between sections.
5. **Check the README renders.** Every badge and link still resolves, and a new image is referenced by a relative path and committed with the change.
6. **Hand back.** Open a ready-for-review pull request into `develop`, then stop and report the pull request link and whether the checks passed.

<br />

<h2 id="protected-files">🛡️ Protected files</h2>

The paths listed in [`.github/protected-files.txt`](.github/protected-files.txt) change only with the Owner's approval. `check-protected-files` fails any pull request from an author outside the `[exempt-authors]` list that touches them.

- Never weaken the protection to get a change through: do not remove a path from the list, add an exempt author, or edit the workflow or the matcher, unless the Owner asks for exactly that.
- The check reads the list and the matcher from `develop`, never from the pull request. A change to the list takes effect only after it merges.
- Renaming a job in `.github/workflows` changes its check name and blocks every pull request until the `protect-develop` ruleset is updated. Do not rename `require-pull-request` or `check-protected-files` without the Owner.

<br />

<h2 id="git-and-pull-requests">🌿 Git and pull requests</h2>

- **Never push to `develop`.** Everything arrives through a pull request. Three guards refuse a push, so a mistake in one is caught by the next:
    - The Claude Code hook in `.claude/settings.json` blocks any agent command that pushes to `develop`, before it runs.
    - `.githooks/pre-push` refuses the push locally, once the clone is set up as step 1 of [Working a change](#working-a-change) describes.
    - The `protect-develop` ruleset rejects the push on GitHub.
- **Never get around a guard.** Do not pass `--no-verify`, set `ALLOW_DEVELOP_PUSH`, unset `core.hooksPath`, or edit `.githooks` or `.claude`, unless the Owner asks for exactly that change. `ALLOW_DEVELOP_PUSH=1` is the Owner's own override of the local hook for one push from their terminal; the ruleset still applies.
- **Never force-push**, never rewrite pushed history, and never merge your own pull request.
- Open pull requests **ready for review, never as drafts**, and fill in `.github/PULL_REQUEST_TEMPLATE.md`.
- Commit messages: an imperative Conventional Commit subject, such as `docs:` or `ci:`, then a short prose body with the constraint, the mechanism and the rejected alternative.
- The pull request body explains the change in prose and lists the commands that ran with their results.
- **The Owner is the only author.** Never add a `Co-Authored-By:` trailer or any other co-author, including an AI agent or a bot, and never add a "Generated with" or similar attribution line, to a commit, a pull request or a merge commit.
- Never commit secrets, env files, real keys or connection strings.

<br />

<h2 id="public-safe-content">🔒 Public-safe content</h2>

This repository is public, and the README is shown on the profile page. Before every commit, check the changed lines for:

- API keys, tokens, passwords and connection strings
- private URLs, internal hostnames and personal local paths
- email addresses or phone numbers that are not already public on the profile
- private business figures and anyone else's personal data

<br />

<h2 id="when-you-are-unsure">❓ When you are unsure</h2>

- Do not decide what the profile says about the Owner. Ask before you add, remove or reword a claim, a project, a link or a social account.
- If the change cannot be finished without an answer, push the branch, open no pull request, and report the question.

<br />

<h2 id="checks">⌨️ Checks</h2>

The `protect-develop` ruleset requires both checks to pass before a pull request merges into `develop`.

| Check                   | Workflow                                     | Fails when                                                                |
| ----------------------- | -------------------------------------------- | ------------------------------------------------------------------------- |
| `require-pull-request`  | `.github/workflows/require-pull-request.yml` | The change does not arrive through a pull request into `develop`          |
| `check-protected-files` | `.github/workflows/protected-files.yml`      | An author outside `[exempt-authors]` changes a path in the protected list |

The repository has no `package.json`, so there is no local lint or build command. After a change under `.claude/hooks`, run `node --test .claude/hooks`; it feeds the hook commands that must be blocked and commands that must pass, such as a push to `develop` quoted inside a pull request body. Before you open a pull request, preview `README.md` in a Markdown renderer and confirm that every badge, link and image loads.
