# Changelog

All notable changes to Prompt Tags are documented here.

## Unreleased

### Added

- Effective-profile and preset-save status in the settings overview.
- Explicit inherited, overridden, and preset-only prompt states.
- Preset prompt search, overridden-only filtering, and atomic bulk disabling.
- Inline import rejection details and reversible conflict-format replacements.
- Chromium settings-drawer coverage, lightweight syntax linting, and CI.

### Changed

- Profile scopes now appear in runtime precedence order.
- Secondary profile operations now live in a compact overflow menu.
- Preset writes are retained, serialized, reported, and retried across host lifecycle changes.
- Runtime hooks become inert immediately on extension deactivation, including captured wrappers.

### Fixed

- Disabled inherited prompts can now be represented by explicit preset overrides.
- Invalid recovery records are removed instead of triggering repeated settings saves.
- Partial slash-command registration resumes without duplicating successful commands.
- Rule synchronization preserves active input and textarea selections.
