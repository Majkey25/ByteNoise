from __future__ import annotations

import os
import sys
import tkinter as tk
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from bytenoise.app import main
from bytenoise.codec import encode


@unittest.skipIf(sys.platform == "linux" and not os.getenv("DISPLAY"), "Tk needs X")
class DesktopTest(unittest.TestCase):
    def setUp(self) -> None:
        self.root = tk.Tk()
        self.root.withdraw()
        self.addCleanup(self.root.destroy)
        with (
            patch("tkinter.Tk", return_value=self.root),
            patch.object(self.root, "mainloop"),
        ):
            main()

        children = self.root.winfo_children()
        self.source, self.result = [w for w in children if isinstance(w, tk.Text)]
        toolbar = next(w for w in children if isinstance(w, tk.Frame))
        self.buttons = {
            w.cget("text"): w
            for w in toolbar.winfo_children()
            if isinstance(w, (tk.Button, tk.Radiobutton))
        }
        directory = Path(self.enterContext(TemporaryDirectory()))
        self.input_path = directory / "input.txt"
        self.destination = directory / "saved.txt"
        self.destination.write_bytes(b"previous")
        self.dialog = self.enterContext(patch("bytenoise.app.filedialog"))
        self.dialog.askopenfilename.return_value = str(self.input_path)
        self.dialog.asksaveasfilename.return_value = str(self.destination)
        self.error = self.enterContext(patch("tkinter.messagebox.showerror"))
        self.source.insert("1.0", "first")
        self.buttons["Convert"].invoke()
        self.root.update()
        self.assertEqual(self.result.get("1.0", "end-1c"), encode("first"))

    def test_edit_before_save_and_reconvert_before_pending_events(self) -> None:
        self.source.insert("end", " edit")
        self.buttons["Save result"].invoke()
        self.assertEqual(self.destination.read_bytes(), b"previous")
        self.dialog.asksaveasfilename.assert_not_called()
        self.error.assert_called_once()
        self.source.insert("end", "!")
        self.buttons["Convert"].invoke()
        self.root.update()
        self.buttons["Save result"].invoke()
        self.assertEqual(self.destination.read_text("utf-8"), encode("first edit!"))
        self.source.delete("1.0", "end")
        self.root.update()
        self.assertEqual(self.result.get("1.0", "end-1c"), "")

    def test_only_successful_open_invalidates_generated_output(self) -> None:
        self.input_path.write_bytes(b"\xff")
        self.buttons["Open file"].invoke()
        self.root.update()
        self.error.assert_called_once()
        self.assertEqual(self.source.get("1.0", "end-1c"), "first")
        self.assertEqual(self.result.get("1.0", "end-1c"), encode("first"))
        self.input_path.write_bytes(b"second")
        self.buttons["Open file"].invoke()
        self.root.update()
        self.assertEqual(self.source.get("1.0", "end-1c"), "second")
        self.assertEqual(self.result.get("1.0", "end-1c"), "")
        self.buttons["Save result"].invoke()
        self.assertEqual(self.destination.read_bytes(), b"previous")

    def test_mode_change_invalidates_generated_output(self) -> None:
        self.buttons["Text to ByteNoise"].invoke()
        self.assertEqual(self.result.get("1.0", "end-1c"), encode("first"))
        self.buttons["ByteNoise to text"].invoke()
        self.buttons["Convert"].invoke()
        self.error.assert_called_once()
        self.assertEqual(self.result.get("1.0", "end-1c"), "")

    def test_manual_edit_survives_new_input_and_failed_conversion(self) -> None:
        self.result.replace("1.0", "end", "my text")
        self.input_path.write_bytes(b"second")
        self.buttons["Open file"].invoke()
        self.result.insert("end", " 🙂")
        self.root.update()
        self.buttons["ByteNoise to text"].invoke()
        self.buttons["Convert"].invoke()
        self.error.assert_called_once()
        self.buttons["Save result"].invoke()
        self.assertEqual(self.destination.read_text("utf-8"), "my text 🙂")
        self.buttons["Clear"].invoke()
        self.buttons["Save result"].invoke()
        self.dialog.asksaveasfilename.assert_called_once()
        self.assertEqual(self.destination.read_text("utf-8"), "my text 🙂")
