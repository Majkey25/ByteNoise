# ByteNoise

[![CI](https://github.com/Majkey25/ByteNoise/actions/workflows/ci.yml/badge.svg)](https://github.com/Majkey25/ByteNoise/actions/workflows/ci.yml)
[![Pages](https://github.com/Majkey25/ByteNoise/actions/workflows/pages.yml/badge.svg)](https://github.com/Majkey25/ByteNoise/actions/workflows/pages.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-0f7a5f.svg)](LICENSE)
[![Python 3.11+](https://img.shields.io/badge/python-3.11%2B-3776ab.svg)](pyproject.toml)

ByteNoise is a tiny reversible text obfuscator with a simple desktop UI.

It is not secure encryption. It converts UTF-8 bytes with a fixed XOR mask and
stores the result as Unicode characters. Use it when you want text to stop
looking like plain text, not for secrets.

## Web App

GitHub Pages version:

```text
https://majkey25.github.io/ByteNoise/
```

The converter uses [Solid 2 and TypeScript](web/). Vite builds a local script
for [GitHub Pages](docs/). The [Blood module](blood/) supplies four mask bytes
at a time through WebAssembly. TypeScript handles the same operation while it
loads and if the browser blocks it. Text and files stay on the device.

## Run

Double-click:

```text
ByteNoise.pyw
```

Or run from a terminal:

```powershell
python ByteNoise.pyw
```

Or as a package:

```powershell
python -m pip install -e .
python -m bytenoise
```

## Features

- Desktop app with a minimal Tkinter UI.
- Browser app for GitHub Pages.
- Encode typed text to ByteNoise.
- Decode ByteNoise back to plain text.
- Decode older direct-offset ByteNoise text.
- Ignore pasted spaces and line breaks while decoding.
- Open a UTF-8 text file through a file picker.
- Save or copy converted output.
- The desktop app uses only the Python standard library.

Both apps encode up to 1 MiB of UTF-8 text and decode up to 1,048,576 input
characters, including whitespace. Files are limited to 2 MiB so saved ByteNoise
output can be opened again. Oversized or unreadable files leave existing input intact.

## How It Works

Try encoding `A`. Its UTF-8 byte is 65. At position zero the mask is 41, so the masked byte is 104 and the output is `Ũ` (U+0168).

```mermaid
flowchart LR
    A["A"] -->|UTF-8| B["65"]
    B -->|XOR 41| C["104"]
    C -->|Add 256| D["Ũ"]
```

Reverse the steps to recover `A`. For a character such as `č`, UTF-8 produces two bytes, so you get two output characters. The [codec](src/bytenoise/codec.py) restarts the mask for each blank-line-separated block. Keep that separator when pasting two independently encoded messages.

ByteNoise encodes text as UTF-8 bytes, XORs each byte with a deterministic mask,
then stores each result as a Unicode character starting at `0x0100`.

```text
encoded_char = chr(0x0100 + (byte ^ ((73 * index + 41) % 256)))
```

Decoding validates the characters, reverses the XOR mask, and decodes the bytes
as UTF-8. If masked decoding fails, ByteNoise tries the older direct-offset
format for backward compatibility.

## Repository Layout

```text
.
├── ByteNoise.pyw              # Windows double-click launcher
├── docs/                      # GitHub Pages web app
├── web/                       # Solid converter and TypeScript codec
├── blood/                     # WebAssembly mask source and verification
├── src/bytenoise/             # Desktop app package
├── .github/workflows/         # CI and Pages deployment
├── README.md
├── LICENSE
└── pyproject.toml
```

## GitHub Pages

This repository includes a Pages workflow at
[`.github/workflows/pages.yml`](.github/workflows/pages.yml). After pushing to
`main`, enable Pages in the repository settings with **Source: GitHub Actions**.

Recommended repository metadata:

- Description: `Tiny reversible text obfuscator for desktop and browser.`
- Website: `https://majkey25.github.io/ByteNoise/`
- Topics: `python`, `tkinter`, `javascript`, `github-pages`,
  `text-obfuscation`

## Development

```powershell
python -m compileall -q ByteNoise.pyw src/bytenoise
python -m pip install ruff
ruff check .
python -m unittest discover -s tests -v
python -m pip install --require-hashes --only-binary=:all: -r requirements-build.txt
python -m build --no-isolation
```

Use Node.js 24.15+ LTS or 26+ to build and test the web app. The build writes
`docs/assets/app.js`. Pages builds the same file before publishing.

```powershell
npm ci
npm test
python -m http.server 8765 --directory docs
```

## Contributing

Anyone can contribute. See [Contributing](CONTRIBUTING.md) for the fork-and-PR process and how to check your change.

## License

MIT. See [LICENSE](LICENSE).
