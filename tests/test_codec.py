from __future__ import annotations

import tracemalloc
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from bytenoise.app import read_input_file, write_output_file
from bytenoise.codec import (
    MAX_FILE_BYTES,
    MAX_INPUT_CHARS,
    MAX_TEXT_BYTES,
    decode,
    encode,
)

LEGACY_DIRECT = (
    "ŉĠţšŮŮůŴĠŤťţůŤťĠŴŨũųĠũŮŴůĠŲťšŤšŢŬťĠŕŔņĭĸĮĠŃůŮŶťŲŴũŮŧĠ"
    "ťšţŨĠţŨšŲšţŴťŲĠŴůĠŢŹŴťĠĽĠţůŤťŰůũŮŴĠĭĠĲĵĶĠŰŲůŤŵţťųĠ"
    "ũŮŶšŬũŤĠŕŔņĭĸĬĠųůĠŉĠŮťťŤĠŴŨťĠťŸšţŴĠţůŮŶťŲųũůŮįūťŹĮ"
)


class CodecTest(unittest.TestCase):
    def test_encode_matches_format_across_mask_wrap(self) -> None:
        # Split a UTF-8 character across the 64 KiB processing boundary.
        text = "\x00" * 65535 + "ž🙂A"
        expected = "".join(
            chr(0x0100 + (byte ^ ((73 * index + 41) % 256)))
            for index, byte in enumerate(text.encode("utf-8"))
        )
        self.assertEqual(encode(text), expected)
        self.assertEqual(decode(expected), text)

    @unittest.skipIf(tracemalloc.is_tracing(), "Requires a fresh allocation trace")
    def test_encode_peak_memory(self) -> None:
        text = "a" * MAX_TEXT_BYTES
        tracemalloc.start()
        self.addCleanup(tracemalloc.stop)
        encode(text)
        _, peak = tracemalloc.get_traced_memory()
        # Allow room for buffers and interpreter overhead, but no per-byte strings.
        self.assertLess(peak, 8 * MAX_TEXT_BYTES)

    @unittest.skipIf(tracemalloc.is_tracing(), "Requires a fresh allocation trace")
    def test_paste_bounds_temporary_allocations(self) -> None:
        text = "A" * (MAX_INPUT_CHARS // 4)
        for separator in (" ", "\n"):
            with self.subTest(separator=separator):
                code = separator.join(encode(text))
                tracemalloc.start()
                try:
                    self.assertEqual(decode(code), text)
                    _, peak = tracemalloc.get_traced_memory()
                finally:
                    tracemalloc.stop()
                self.assertLess(peak, 8 * MAX_INPUT_CHARS)

    @unittest.skipIf(tracemalloc.is_tracing(), "Requires a fresh allocation trace")
    def test_compact_blocks_avoid_extra_copies(self) -> None:
        first = "A" * (MAX_INPUT_CHARS - 5)
        code = encode(first) + "\r\n\r\n" + encode("B")
        expected = first + "\n\nB"
        tracemalloc.start()
        self.addCleanup(tracemalloc.stop)
        self.assertEqual(decode(code), expected)
        _, peak = tracemalloc.get_traced_memory()
        self.assertLess(peak, 7 * MAX_INPUT_CHARS)

    @unittest.skipIf(tracemalloc.is_tracing(), "Requires a fresh allocation trace")
    def test_many_blocks_avoid_normalizing_the_whole_paste(self) -> None:
        text = "abc " * 128
        code = "\r\n\r\n".join([encode(text)] * 1024)
        expected = "\n\n".join([text] * 1024)
        tracemalloc.start()
        self.addCleanup(tracemalloc.stop)
        self.assertEqual(decode(code), expected)
        _, peak = tracemalloc.get_traced_memory()
        self.assertLess(peak, 2 * MAX_INPUT_CHARS)

    def test_zero_bytes_and_invalid_alphabet_boundaries(self) -> None:
        for text in ("", ")", "\0" * 256 + ")", ")\0"):
            self.assertEqual(decode(encode(text)), text)
        self.assertEqual(encode(")"), "\u0100")
        for char in ("\u00ff", "\u0200", "🙂", "\ud800"):
            with self.assertRaises(ValueError) as error:
                decode(encode("A") + char + "!")
            self.assertEqual(
                str(error.exception), f"Invalid ByteNoise character: {char!r}"
            )

    def test_round_trip_ascii(self) -> None:
        self.assertEqual(decode(encode("hello")), "hello")

    def test_round_trip_utf8(self) -> None:
        text = "Příliš žluťoučký kůň\nByteNoise demo 🙂"
        self.assertEqual(decode(encode(text)), text)

    def test_decode_ignores_pasted_whitespace(self) -> None:
        code = encode("hello")
        self.assertEqual(decode(f"\n\t{code}\n\n"), "hello")

    def test_decode_multiple_pasted_blocks(self) -> None:
        code = f"{encode('first block')}\n\n{encode('second block')}"
        self.assertEqual(decode(code), "first block\n\nsecond block")

    def test_wrapped_blocks_and_whitespace_only_lines(self) -> None:
        for end in ("\r\n", *"\n\r\v\f\x1c\x1d\x1e\x85\u2028\u2029"):
            with self.subTest(end=end):
                first = end.join(encode("ž🙂"))
                code = f"{end}{first}{end}\t\u00a0{end}{encode('B')}{end}"
                self.assertEqual(decode(code), "ž🙂\n\nB")

    def test_crlf_stays_one_break_among_mixed_endings(self) -> None:
        first = "\r\n".join(encode("AB"))
        for gap in ("\r\u2029", "\u2029\n"):
            self.assertEqual(decode(first + gap + encode("C")), "AB\n\nC")

    def test_decode_legacy_direct_offset(self) -> None:
        self.assertTrue(
            decode(f"{LEGACY_DIRECT}\n\n").startswith(
                "I cannot decode this into readable UTF-8."
            )
        )

    def test_decode_rejects_plain_text(self) -> None:
        with self.assertRaises(ValueError):
            decode("plain text")

    def test_maximum_outputs_can_be_loaded_and_decoded(self) -> None:
        with TemporaryDirectory() as directory:
            path = Path(directory) / "encoded.txt"
            for text in ("a" * MAX_TEXT_BYTES, "🙂" * (MAX_TEXT_BYTES // 4)):
                with self.subTest(first_character=text[0]):
                    code = encode(text)
                    write_output_file(path, code)
                    self.assertEqual(path.stat().st_size, MAX_FILE_BYTES)
                    self.assertEqual(decode(read_input_file(path)), text)

    def test_save_preserves_decoded_line_endings(self) -> None:
        text = "\ufeffŽluťoučký\r\n漢字\r🙂\n"
        with TemporaryDirectory() as directory:
            path = Path(directory) / "result.txt"
            write_output_file(path, encode(text))
            decoded = decode(read_input_file(path))
            write_output_file(path, decoded)
            self.assertEqual(path.read_bytes(), text.encode("utf-8"))
            self.assertEqual(read_input_file(path), "\ufeffŽluťoučký\n漢字\n🙂\n")

    def test_failed_save_preserves_previous_file(self) -> None:
        with TemporaryDirectory() as directory:
            path = Path(directory) / "result.txt"
            path.write_bytes(b"previous result")
            with self.assertRaises(UnicodeEncodeError):
                write_output_file(path, "invalid UTF-8: \ud800")
            self.assertEqual(path.read_bytes(), b"previous result")
            self.assertEqual(list(path.parent.iterdir()), [path])

    def test_failed_replacement_preserves_previous_file(self) -> None:
        with TemporaryDirectory() as directory:
            path = Path(directory) / "result.txt"
            path.write_bytes(b"previous result")
            with (
                patch("os.replace", side_effect=PermissionError),
                self.assertRaises(PermissionError),
            ):
                write_output_file(path, "new result")
            self.assertEqual(path.read_bytes(), b"previous result")
            self.assertEqual(list(path.parent.iterdir()), [path])

    def test_oversized_input_is_rejected_before_whitespace_removal(self) -> None:
        with self.assertRaisesRegex(ValueError, "characters"):
            decode(" " * (MAX_INPUT_CHARS + 1))
        with self.assertRaisesRegex(ValueError, "characters"):
            encode("a" * (MAX_INPUT_CHARS + 1))
        with self.assertRaisesRegex(ValueError, "UTF-8"):
            encode("🙂" * (MAX_TEXT_BYTES // 4 + 1))

    def test_file_limits_and_utf8_newlines(self) -> None:
        with TemporaryDirectory() as directory:
            path = Path(directory) / "input.txt"
            path.write_bytes(b"x" * (MAX_FILE_BYTES + 1))
            with self.assertRaisesRegex(ValueError, "2 MiB"):
                read_input_file(path)
            path.write_bytes(b" " * (MAX_INPUT_CHARS + 1))
            with self.assertRaisesRegex(ValueError, "characters"):
                read_input_file(path)
            path.write_bytes("Příliš\r\nžluťoučký\rkůň".encode())
            self.assertEqual(read_input_file(path), "Příliš\nžluťoučký\nkůň")
            path.write_bytes(b"\xff")
            with self.assertRaises(UnicodeDecodeError):
                read_input_file(path)


if __name__ == "__main__":
    unittest.main()
