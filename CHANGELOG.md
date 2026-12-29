# Changelog

## 0.1.5

- Reduce peak memory when the desktop app decodes text wrapped across many lines.
  Blank lines still separate encoded blocks, including text with mixed line endings.

## 0.1.4

- Reduce peak memory when decoding pasted text with spaces between characters.
  Preserve the size limit and the boundaries between independently encoded blocks.

## 0.1.3

- Speed up text conversion on the desktop and in the browser. The format,
  size limits and support for older files stay the same.
- The Solid 2 and TypeScript converter works without fetching a WebAssembly
  module. Tests compare it with the Blood reference implementation.

## 0.1.2

- Keep desktop edits and line endings intact when saving conversions.
- Prevent copying or downloading stale browser output after an edit or a file import.

## 0.1.1

- Bound desktop and browser text conversions and file reads without truncating input.
- Preserve existing text when a selected file is oversized or unreadable.
- Pin Pages actions and Python build tools; restrict deployment permissions to the deploy job.

## 0.1.0

- Initial ByteNoise desktop app.
- Added static GitHub Pages web app.
- Added compatibility decoding for older direct-offset ByteNoise text.
- Added GitHub Actions for linting, unit tests, package builds, and Pages deploys.
