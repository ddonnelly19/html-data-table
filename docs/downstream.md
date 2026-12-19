# Checking downstream tables

`.github/workflows/downstream.yml` rebuilds tables in other repositories with the html-data-table code under test, so a
change that breaks a real table shows up before it is released. It runs on every pull request, on every push to main
(which is also how releases land) and by hand (Actions → downstream → Run workflow).

For each table it:

1. checks out the table's repository and runs `npm ci` there;
2. builds the table once with the html-data-table version that repository pins (the baseline);
3. puts the code under test in place of the pinned copy in `node_modules/html-data-table`;
4. runs the table's tests and build commands;
5. runs the page self-test (`packages/table/selftest.js`) on each page in `pages`, and a load check (no script or
   console errors) on each page in `load`;
6. warns when a page has a different number of rows than the baseline.

The report goes to a comment on the pull request (one comment, updated on each run). On main or a manual run, a failure
opens an issue titled "Downstream tables fail on main"; later runs comment on it, and it closes when every table passes.

## Setup

Two repository settings (Settings → Secrets and variables → Actions). Without both, the workflow does nothing.

- **Variable `DOWNSTREAM_TABLES`**: the tables, as JSON (example: [`downstream.example.json`](downstream.example.json)).
  It is a variable, not a file, so the repository names stay out of this repository.
- **Secret `DOWNSTREAM_TOKEN`**: a token that can read those repositories. A fine-grained personal access token with
  *Repository access* set to only those repositories and *Contents: Read-only* is enough (Metadata: Read-only is added
  by GitHub). Pull requests from forks get no secrets, so they skip the check.

Workflow logs and the pull request comment show the downstream repositories' build and test output. In a public
repository anyone can read them, so leave out tables whose output must stay private.

## Table fields

| Field | Default | Meaning |
|---|---|---|
| `name` | | Short unique name, used in the report and as the job name |
| `repo` | | `owner/name` of the repository |
| `ref` | default branch | Branch, tag or commit to check out |
| `node` | `22` | Node.js version |
| `install` | `.` | Folder (from the repository root) where `npm ci` runs: the workspace root for an npm workspace |
| `dir` | `install` | Folder where the commands run and the page paths start |
| `test` | `[]` | Commands run first, such as `npm test`; a failure stops the table's check |
| `build` | `[]` | Commands that build the pages |
| `pages` | `[]` | Built table pages for the full page self-test and the row-count comparison |
| `load` | `[]` | Other built pages (such as a data management page) that must load without errors |

## Running it locally

```sh
git clone https://github.com/owner/repo /tmp/repo
node scripts/downstream.js tables.json my-table /tmp/repo --out /tmp/results
```

It changes `node_modules` and the build output in that clone, so use a throwaway clone. The results are
`/tmp/results/my-table.json` and `.md`; the exit status is 1 when a check fails.
