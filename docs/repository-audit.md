# Repository audit

## 0.4.0 review

The public entry now exposes the named exports declared in `index.d.ts`. The package check exercises the default class, policy helpers and configuration in both module formats. The visual and source toolbars share a control module. The text model serves search and plain-text extraction. The development lockfile updates `parse5` and its `entities` dependency. No runtime dependency was added.

See [performance evidence](performance.md), [automated browser coverage](browser-support.md) and [accessibility coverage](accessibility.md).

## 0.3.3 review

FeatherText 0.3.3 keeps the textarea-backed API and zero runtime dependencies. The release includes the following changes.

| Area | Finding and resolution |
| --- | --- |
| Toolbar | Color reset controls overlapped their swatches. Each now has its own hit area, keyboard focus and translated name. Narrow hosts scroll the toolbar independently. |
| Formatting | A single span could wrap multiple paragraphs. Styling now targets individual text runs and preserves links and surrounding markup. |
| Source mode | The highlighter could reprocess its own markup. Tokenization now operates on the original buffer, with shared typography for the overlay, textarea and gutter. Hidden buffers skip rendering. |
| State | Fixed stale source insertion, cancelled form resets, restricted undo, reduced history limits and draft restoration across editing modes. |
| Dialogs | Pending image results respect cancellation. Table controls reject fractional values. Find and replace preserves focus and uses current text offsets. |
| Examples | Unified shared site styles, improved mobile navigation and provided feedback for storage errors, disabled operations and restored drafts. |
| Distribution | Refreshed the development lockfile, retained package size limits and expanded automated coverage. |

See the [browser matrix](browser-support.md), [accessibility scope](accessibility.md) and [release checklist](releasing.md) for validation details and remaining manual checks.

## Canonical root inventory

| Path | Purpose | Policy |
| --- | --- | --- |
| `.github/` | Workflows and community metadata | Keep only permanent reviewed workflows and templates |
| `.gitignore` | Generated/local-file policy | Keep dependencies, builds, reports, secrets, caches, and editor state ignored |
| `.release-please-manifest.json` | Release baseline | Must match package and lockfile version |
| `CHANGELOG.md` | Version history | Keep current patch sequence and release notes accurate |
| `README.md` | Package landing page | Keep install/CDN examples synchronized with the release version |
| `build.mjs` | Distribution build | Sole producer of package bundles under `dist/` |
| `docs/` | Maintainer and user documentation | Update with every public API, release, security, or workflow change |
| `examples/` | Maintained runnable examples | Keep one canonical example surface |
| `index.d.ts` | Public TypeScript contract | Keep synchronized with runtime configuration and methods |
| `package.json` | Package contract | Authoritative package name, version, exports, files, scripts, and publish settings |
| `package-lock.json` | Reproducible dependency graph | Root name/version must match `package.json` |
| `scripts/` | Project automation | Keep only maintained build/check/serve scripts |
| `site/` | GitHub Pages source | Build into ignored `_site/` |
| `src/` | Runtime source | Sole implementation source of truth |
| `test/` | Node/JSDOM tests | Fast unit and regression coverage |
| `tests/` | Browser/accessibility tests | Chromium, Firefox, WebKit, responsive, and axe coverage |

## Generated and local-only paths

The following are not source and must remain untracked:

- `node_modules/`;
- `dist/`;
- `_site/`;
- coverage and Playwright reports;
- benchmark results;
- caches and temporary files;
- logs, archives, checksums, environment files, and private keys;
- IDE, editor, and agent state.

`dist/` and `_site/` are reproducible outputs. Delete and regenerate them rather than committing them.

## Permanent workflow inventory

The release-ready workflow set is:

| Workflow | Purpose |
| --- | --- |
| `ci.yml` | Lint, unit, build, browser, accessibility, size, and package verification |
| `codeql.yml` | JavaScript/TypeScript security analysis |
| `dependency-review.yml` | Dependency-change review on pull requests |
| `pages.yml` | Build and deploy the generated documentation site |
| `publish.yml` | Verify and publish the exact public scoped package from a stable tag |
| `release-please.yml` | Manually prepare or create a reviewed stable release |

Release Please is manual by design. This prevents routine pushes from creating unwanted release branches and pull requests.

All temporary maintenance, diagnostic, cleanup, and one-off release workflows were deleted after use.

## Branch, issue, and pull-request hygiene

Release-ready policy:

- keep `main` as the only long-lived branch;
- close stale generated release pull requests;
- delete their remote branches after closure;
- close resolved diagnostic issues;
- do not delete historical closed issues or merged/closed pull-request records, because GitHub retains those records as project history;
- do not leave temporary workflow files in `.github/workflows/`.

## Package surface

The package exports:

- ESM: `dist/feathertext.esm.js`;
- CommonJS: `dist/feathertext.cjs`;
- browser global: `dist/feathertext.min.js`;
- CSS: `@misztersoul/feathertext/css` and the documented CSS subpaths;
- TypeScript declarations: `index.d.ts`.

The exact npm file allowlist contains generated distribution files plus `index.d.ts`, `README.md`, `CHANGELOG.md`, and `LICENSE`.

## Ongoing checks

Before every release:

```bash
npm ci
npm run check
npm run package:check
npm pack --dry-run
```

Also confirm that package, lockfile, manifest, README markers, changelog, tag, and intended npm version all agree. A failed or incorrect release must be corrected with a new verified patch version rather than by moving an already published version.
