# Container releases

Images are versioned independently with Google Release Please:

| Component | Release Please path | Docker Hub image |
| --- | --- | --- |
| Auth service | `auth-service/` | `DOCKERHUB_USERNAME/dss-auth-service` |
| Keycloak | `infra/keycloak/` | `DOCKERHUB_USERNAME/dss-keycloak` |
| OLAP service | `olap-service/` | `DOCKERHUB_USERNAME/dss-olap-service` |
| Apache Hop | `etl-layer/apache-hop/` | `DOCKERHUB_USERNAME/dss-apache-hop` |
| DW migrator | `infra/dw-schema/` | `DOCKERHUB_USERNAME/dss-dw-migrator` |

Pull requests run CI without Docker Hub credentials. Merging code to `main` reruns all four verification workflows and lets Release Please open or update a release PR for each component with releasable Conventional Commits. Merging a release PR creates the component's GitHub Release and starts the corresponding image publish job. A component is published only when its release is created.

Images receive the full semantic version, the major and major.minor tags, `latest`, and an immutable short SHA tag. The release tag uses the component name, for example `apache-hop-v1.2.0`; Docker Hub uses `1.2.0`.

## Repository setup

Add these Actions secrets before merging the release workflow:

- `RELEASE_PLEASE_TOKEN`: a fine-grained GitHub token or GitHub App token with repository contents, pull requests, and issues read/write permissions. Release Please uses this token so its release PRs trigger the normal CI checks.
- `DOCKERHUB_USERNAME` and `DOCKERHUB_TOKEN`: credentials for pushing the five images.
- `GH_PACKAGES_TOKEN`: read access to the private Maven packages required by the OLAP build.

The initial release baseline is the commit recorded as `bootstrap-sha` in `.github/release-please-config.json`; this avoids interpreting the repository's older history as new component releases. The DW migrator starts at `0.0.0`, so its first `feat` release becomes `0.1.0` and its first `fix` release becomes `0.0.1`.

Use Conventional Commit messages with component scopes, for example `feat(apache-hop): add publication workflow` or `fix(auth-service): handle missing role`. A `BREAKING CHANGE:` footer or `!` marker requests a major version. Keep changes to a component under its configured path so Release Please can attribute them correctly.

Pull requests are squash merged, so the PR title becomes the commit on `main` and is the only message Release Please reads. The "PR title" check (`.github/workflows/pr-title.yml`) fails when the title does not match `<type>(<scope>)!: <description>`, for example `feat(design-system): tamaño de página libre (TBL-109)`. Allowed types are `feat`, `fix`, `perf`, `revert`, `docs`, `style`, `chore`, `refactor`, `test`, `build`, `ci` and `deps`; only `feat`, `fix`, `perf`, `revert`, `deps` or a breaking change open a release PR. The scope is optional; when present it is a single lowercase component (`[a-z0-9._/-]`), for example `bff` or `design-system`, not a list like `bff, keycloak`. The check reports the problem but does not block the merge unless it is marked as required in the `main` branch protection. Fix a failing title by editing it in the PR.

The Keycloak provider JAR is checked into `infra/keycloak/providers/` for local image builds. When changing `keycloak-webhook/`, rebuild and commit that JAR with the source change so Release Please sees a change under `infra/keycloak/`. CI runs the provider's Maven tests, builds the image using the JAR produced by that build, and publishes that tested artifact.

For OLAP CI, the launcher JAR produced by `mvn verify` is uploaded as a short-lived workflow artifact and reused by the image publishing job. Apache Hop's PostgreSQL JDBC driver is downloaded at a fixed version and checked against its SHA-256 before image builds.

## Library changes and frontend apps

Release Please assigns commits to a component by path, so a change under `dss-monorepo/libs/**` would not release any app. Release Please 17.3.0 has no `additional-paths` option, so the `release-please` job mirrors those commits before it runs (CD-006):

1. On `push` to `main` only (never on pull requests or `workflow_dispatch`), the job checks out with `persist-credentials: false`, fetches `origin/main` and checks it out as `main`, so mirrors are created on top of the current `main` and not on `github.sha`. Then it generates the Nx project graph and runs `dss-monorepo/tools/release/mirror-lib-commits.mjs`.
2. The tool does not use the range of the event. It processes a window of `origin/main` (first parent): from the commit that added the tool to `origin/main`, limited to the last `--max-commits` commits (200 by default). The lookup of the commit that added the tool also uses `--first-parent`, so it works when the PR lands as a merge commit. Because the window is fixed, a commit missed by a run that was skipped (a failed `verify-*` job) or cancelled by the concurrency group is recovered by the next run.
3. For every `feat`, `fix`, `perf` or breaking commit with a conventional title that touches a library, it finds the apps in `.github/release-please-config.json` that depend on that library, directly or transitively, according to the Nx graph. Apps the commit already touched are skipped, since Release Please sees the original commit for them. A merge commit is never evaluated itself: like Release Please, the tool evaluates the commits it brought (`git rev-list --no-merges <merge>^1..<merge>`), each with its own files and message, and the `Mirrors:` trailer carries the sha of the branch commit. Squash, rebase and merge commits therefore behave the same. Dependencies are never listed by hand. Commits whose title is not conventional are ignored, as Release Please ignores them (CD-005 requires conventional titles).
4. It creates mirror commits `<type>(<lib>)[!]: <description>` with a `Mirrors: <sha>` trailer that append `<sha> <type>(<lib>)` to `dss-monorepo/apps/<app>/.release-deps`. The scope of each app is the first library (alphabetical) among the touched ones that actually reaches that app, and the apps are grouped by scope: one mirror commit per group. For a commit touching academic-analytics and design-system, landing and docs-portal get `feat(design-system): …` and decano and olap get `feat(academic-analytics): …`.
5. A separate step pushes the mirrors to `main` with `RELEASE_PLEASE_TOKEN` (one `git pull --rebase` and retry if `main` moved). The token goes through `env` and is used only in `git fetch`/`push`/`pull` through an auth header, with git hooks disabled (`-c core.hooksPath=/dev/null`, `push --no-verify`); it is masked in the log, absent from `.git/config` and not present in the steps that run `bun install` and `nx graph`.
6. Release Please then runs and attributes the mirror commits to the apps, so their changelogs list the library change.

Mirror commits and `chore(main): release` commits are never mirrored again, and a commit whose sha already appears in a `Mirrors:` trailer on `origin/main` is skipped, so re-running the workflow does not duplicate them. Mirror commits touch only `.release-deps` files and trigger the app verification jobs again.

Run the unit tests with `node --test dss-monorepo/tools/release/lib-dependents.spec.mjs`. To preview a commit, generate a graph with `bunx nx graph --file=graph.json` from `dss-monorepo/` and run `node dss-monorepo/tools/release/mirror-lib-commits.mjs --graph graph.json --range <sha>~1..<sha> --dry-run`. Without `--range`, `--dry-run` shows the plan for the default window.

## Local Apache Hop regression

Install the repository's optional pre-push hook with `git config core.hooksPath .githooks`. Pushes that change Apache Hop or the DW integration/schema files then run the vertical workflow regression locally. To run it directly, execute `infra/dw-integration/run-local-vertical.sh` from Git Bash. The script uses disposable containers, temporary volumes, and host ports 55432/55433 by default; it prints the PostgreSQL fixture logs if a service exits early and removes the test containers and volumes afterward. Override `DW_INTEGRATION_SOURCE_PORT` or `DW_INTEGRATION_TARGET_PORT` if those ports are already in use.

## Deployment

Set `DOCKERHUB_USERNAME` and the desired image versions in the deployment `.env`. Use the version tags from the corresponding GitHub Releases, then run `docker compose pull` and `docker compose up -d --no-build`. Keep production database credentials and the Hop production environment file in the deployment secret store; do not add them to the image or `.env.example`.

The DW migrations and runner are packaged in the versioned `dss-dw-migrator` image. Run that image as an explicit one-shot deployment step against the private DW network; publishing the image does not execute migrations. The deployment checkout still supplies the Keycloak database bootstrap SQL and OLAP home initialization files, so keep it aligned with their image release until those assets are moved into dedicated immutable artifacts.
