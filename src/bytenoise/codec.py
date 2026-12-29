from __future__ import annotations

import re
from codecs import charmap_decode

FIRST = 0x0100
SIZE = 256
MAX_INPUT_CHARS = 1024 * 1024
MAX_TEXT_BYTES = MAX_INPUT_CHARS
MAX_FILE_BYTES = 2 * MAX_INPUT_CHARS


def check_input(text: str) -> None:
    if len(text) > MAX_INPUT_CHARS:
        raise ValueError("Input exceeds 1,048,576 characters.")


def mask(index: int) -> int:
    return (73 * index + 41) % SIZE


_MASK_CHUNK = bytes(mask(i) for i in range(SIZE)) * 256
_ALPHABET = "".join(chr(FIRST + i) for i in range(SIZE))
_INVALID = re.compile(r"[^\u0100-\u01ff]")
_BLANK_LINE = re.compile(r"\n\s*\n")


def _mask_chunk(data: bytes) -> bytes:
    pattern = int.from_bytes(_MASK_CHUNK[: len(data)], "little")
    return (int.from_bytes(data, "little") ^ pattern).to_bytes(len(data), "little")


def _apply_mask(data: bytes) -> bytes:
    # Bound temporary integers and start each chunk on a mask period.
    size = len(_MASK_CHUNK)
    if len(data) <= size:
        return _mask_chunk(data)
    return b"".join(_mask_chunk(data[i : i + size]) for i in range(0, len(data), size))


def encode(text: str) -> str:
    check_input(text)
    data = text.encode("utf-8")
    if len(data) > MAX_TEXT_BYTES:
        raise ValueError("Text exceeds 1 MiB of UTF-8 data.")
    data = _apply_mask(data)
    return charmap_decode(data, "strict", _ALPHABET)[0]


def _unwrapped(code: str) -> str | None:
    # Keep a trimmed copy only if it can serve as the complete block.
    code = code.strip()
    # Check common separators before scanning a long prefix letter by letter.
    if "\n" in code or " " in code:
        return None
    return code if code.isalpha() else None


def compact(code: str) -> str:
    check_input(code)
    if block := _unwrapped(code):
        return block
    # A spaced paste can otherwise allocate one short string per character.
    size = 32 * 1024
    return "".join(
        "".join(code[i : i + size].split()) for i in range(0, len(code), size)
    )


def code_blocks(code: str) -> list[str]:
    check_input(code)
    if block := _unwrapped(code):
        return [block]

    # Fold str.splitlines() boundaries, counting CRLF as a single line ending.
    code = code.replace("\r\n", "\n")
    for ending in "\r\v\f\x1c\x1d\x1e\x85\u2028\u2029":
        code = code.replace(ending, "\n")

    # Split only between blocks. A wrapped paste can have one line per glyph.
    blocks: list[str] = []
    start = 0
    for gap in _BLANK_LINE.finditer(code):
        if block := compact(code[start : gap.start()]):
            blocks.append(block)
        start = gap.end()
    if block := compact(code[start:]):
        blocks.append(block)
    return blocks


def decode_block(code: str) -> str:
    return _decode_compact(compact(code))


def _decode_compact(code: str) -> str:
    if invalid := _INVALID.search(code):
        raise ValueError(f"Invalid ByteNoise character: {invalid.group()!r}")
    # Each validated U+01xx character stores one byte in its low octet.
    values = code.encode("utf-16-le")[::2]

    try:
        return _apply_mask(values).decode("utf-8")
    except UnicodeDecodeError as masked_error:
        try:
            return values.decode("utf-8")
        except UnicodeDecodeError:
            raise masked_error from None


def decode(code: str) -> str:
    return "\n\n".join(_decode_compact(block) for block in code_blocks(code))
