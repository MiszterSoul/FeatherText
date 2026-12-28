# Changelog

All notable changes are documented here. Versions follow Semantic Versioning.

## [0.4.0](https://github.com/MiszterSoul/FeatherText/compare/v0.3.3...v0.4.0) - 2026-12-29

### Editing

- Add optional superscript, subscript and find controls without changing the default toolbar. Alt+F10 moves focus to the toolbar and Escape returns to the selection. New shortcuts cover both script formats and numbered and bulleted lists.
- Insert tables with a plain-text caption and scoped row or column headers. Tab and Shift+Tab move between cells. At the final cell, Tab adds an undoable row within the configured limits.
- Enable `linkOnPaste` to link a selection by pasting a single HTTP or HTTPS address. This is off by default.
- Use `selectAll()` and `getSelectedText()` in visual and source modes. Try the new Field notes example in the English or Hungarian demo.

### Performance and reliability

- Reuse search results until the document changes and batch replacements within each text node. Large source edits reuse unchanged highlighted content.
- Reduce work during startup, typing, theme changes and draft saves. Share toolbar and text handling, consolidate theme styles and shrink the browser, ESM and CommonJS builds. Runtime dependencies remain at zero.
- Keep selections and commands inside their own editor, preserve undo history around edits and prevent stale asynchronous results from overwriting newer work.
- Preserve escaped text when applying source edits and sanitized HTML. Source mode remains intended for trusted authors.
- Add repeatable Playwright benchmarks, browser and accessibility coverage, updated TypeScript declarations and a refreshed development dependency lockfile.

## [0.3.3](https://github.com/MiszterSoul/FeatherText/compare/v0.3.2...v0.3.3) - 2026-12-14

### Editing and accessibility

- Aligned toolbar controls and separated the text and highlight swatches from their clear actions. Narrow editors now scroll within their host, including on desktop.
- Improved selection handling across paragraphs, keyboard navigation, focus feedback, source-mode controls and theme contrast.
- Aligned source highlighting, the caret and line numbers. Highlighting preserves the exact text of attributes, strings and comments.
- Added image drop support alongside the image picker and paste flow. Pending uploads keep their own insertion points and cancelled dialogs discard late results.

### Reliability and performance

- Preserved recent typing during source insertion, cancelled form resets, undo history when limits change, and raw HTML when restoring source drafts.
- Fixed stale find results and Unicode replacement offsets. Replace All now reuses the document model.
- Avoided rendering hidden source buffers and rebuilding line numbers on every keystroke.
- Updated the live demo and examples with consistent styles, responsive controls, and clearer save and error feedback. Refreshed development dependencies without adding runtime dependencies.

## [0.3.2](https://github.com/MiszterSoul/FeatherText/compare/v0.3.1...v0.3.2) - 2026-07-28

### Added

- Hungarian interface language selectable with `language: "hu"` and `setLanguage("hu")`.
- English and Hungarian labels for toolbar controls, source controls, dialogs, find/replace, autosave state, counters, and footer links.

### Fixed

- Prevented tooltip mouseout handling from dereferencing a null target.
- Changed footer attribution links to icon-only controls with accessible labels and hover tooltips.
- Restored the correct patch-version sequence after `0.3.1`.
- Kept README release references synchronized through Release Please markers.

### Security

- Retained the conservative untrusted-HTML path and the previously applied CodeQL remediations.

## [0.3.1](https://github.com/MiszterSoul/FeatherText/compare/v0.3.0...v0.3.1) (2026-07-28)

### Bug Fixes

- **ci:** advance Release Please baseline to v0.3.0 ([3cbdf68](https://github.com/MiszterSoul/FeatherText/commit/3cbdf6851132a67a7ae86da06e9964034fcc6d22))
- **ci:** pass dependency review for release metadata PRs ([9ea30af](https://github.com/MiszterSoul/FeatherText/commit/9ea30afd0612f1b414a6ea2fffbaa66229086566))
- **ci:** retire Release Please bootstrap boundary ([06b897f](https://github.com/MiszterSoul/FeatherText/commit/06b897f147f367390e1cb3317377bff85611e329))

## [0.3.0](https://github.com/MiszterSoul/FeatherText/compare/v0.2.0...v0.3.0) (2026-07-27)

### Features

- Modernize editor and release pipeline ([5d1b311](https://github.com/MiszterSoul/FeatherText/commit/5d1b311489d1c7a0c5eaf1c6b723e9e7f12c3cb5))

### Bug Fixes

- **ci:** Bootstrap Release Please from v0.2.0 baseline ([054e896](https://github.com/MiszterSoul/FeatherText/commit/054e896064ecdd3d4b9767c1c39556959ca53522))
- **ci:** Skip dependency review for release metadata PRs ([e90967a](https://github.com/MiszterSoul/FeatherText/commit/e90967a04d0b454e2c1620ab400cf1731f89f6ec))


## [0.2.0] - 2026-07-23

### Added

- Public `fancy` configuration option with a default value of `false`.
- Runtime `setFancy(enabled)` API.
- Reduced-motion handling for fancy mode.
- Regression coverage for default-off effects, runtime toggling, configuration rebuilds, and source rendering.
- Standardized GitHub Pages documentation site with a live playground, theme selector, settings reference, examples, and release history.
- Standardized examples overview, quick-start, basic toolbar, API controls, Ocean theme, and configuration generator pages.

### Changed

- Decorative shadows, backdrop filters, transitions, press transforms, tooltip animation, and source-pane gradients are now opt-in.
- ESM, CommonJS, and global builds use the performance-first public entry point.
- Existing tests now exercise the public package entry rather than the internal core class.
- GitHub build, Pages, and release workflows run tests before building.
- The legacy `/demo/` URL redirects to the maintained playground.
- README structure, installation guidance, configuration reference, examples, and release instructions were rewritten.

### Fixed

- Encoded HTML tags now render correctly when returning from source mode.
- `setConfig()` preserves or explicitly updates fancy mode after rebuilding the editor.
- Removed the broken standalone demo implementation that initialized FeatherText against an unsupported element structure.
- Updated the test environment for Node 24's getter-only global `navigator`.

## [0.1.0] - 2026-06-18

### Added

- Initial FeatherText package and browser builds.
- Theme system, configurable toolbar, source mode, paste handling, history, counters, callbacks, and runtime API.
- Initial examples, build workflow, release workflow, and GitHub Pages deployment.
