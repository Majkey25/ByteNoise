from __future__ import annotations

import os
import tkinter as tk
from pathlib import Path
from tempfile import mkstemp
from tkinter import filedialog, messagebox

from bytenoise.codec import MAX_FILE_BYTES, MAX_INPUT_CHARS, check_input, decode, encode


def read_input_file(path: Path) -> str:
    with path.open("rb") as stream:
        data = stream.read(MAX_FILE_BYTES + 1)
    if len(data) > MAX_FILE_BYTES:
        raise ValueError("File exceeds 2 MiB.")
    text = data.decode("utf-8").replace("\r\n", "\n").replace("\r", "\n")
    check_input(text)
    return text


def write_output_file(path: Path, text: str) -> None:
    path = path.resolve()
    # Replacing a directory entry can otherwise bypass a read-only file.
    if path.exists() and (not path.is_file() or not os.access(path, os.W_OK)):
        raise PermissionError("Choose a writable file.")

    descriptor, name = mkstemp(dir=path.parent)
    temporary = Path(name)
    try:
        with os.fdopen(descriptor, "w", encoding="utf-8", newline="") as output:
            output.write(text)
        temporary.replace(path)
    except BaseException:
        temporary.unlink(missing_ok=True)
        raise


def main() -> None:
    root = tk.Tk()
    root.title("ByteNoise")
    root.geometry("760x520")

    mode = tk.StringVar(value="encode")
    source = tk.Text(root, height=11, wrap="word")
    result = tk.Text(root, height=11, wrap="word")
    result_mode = mode.get()

    def source_text() -> str:
        if source.compare("end-1c", ">", f"1.0 + {MAX_INPUT_CHARS} chars"):
            raise ValueError("Input exceeds 1,048,576 characters.")
        return source.get("1.0", "end-1c")

    def show(text: str) -> None:
        nonlocal result_mode
        result.delete("1.0", "end")
        result.insert("1.0", text)
        result_mode = mode.get()
        source.edit_modified(False)
        result.edit_modified(False)

    def discard_stale_result(_event: tk.Event | None = None) -> None:
        # Tk queues <<Modified>>. A newer conversion or manual edit takes priority.
        if not result.edit_modified() and (
            source.edit_modified() or mode.get() != result_mode
        ):
            result.delete("1.0", "end")

    def convert() -> None:
        try:
            text = source_text()
            show(encode(text) if mode.get() == "encode" else decode(text))
        except (UnicodeError, ValueError) as exc:
            messagebox.showerror("Error", str(exc))

    def open_file() -> None:
        path = filedialog.askopenfilename(title="Open text file")
        if path:
            try:
                text = read_input_file(Path(path))
                source.delete("1.0", "end")
                source.insert("1.0", text)
            except (OSError, ValueError) as exc:
                messagebox.showerror("Read error", str(exc))

    def save_file() -> None:
        discard_stale_result()
        try:
            text = result.get("1.0", "end-1c")
            if not text:
                messagebox.showerror("Save result", "Convert or type in Output first.")
                return
            path = filedialog.asksaveasfilename(
                defaultextension=".txt", title="Save result"
            )
            if path:
                write_output_file(Path(path), text)
        except (OSError, UnicodeError, RuntimeError) as exc:
            messagebox.showerror("Write error", str(exc))

    def clear() -> None:
        source.delete("1.0", "end")
        show("")

    source.bind("<<Modified>>", discard_stale_result)
    toolbar = tk.Frame(root)
    for label, value in (
        ("Text to ByteNoise", "encode"),
        ("ByteNoise to text", "decode"),
    ):
        tk.Radiobutton(
            toolbar,
            text=label,
            variable=mode,
            value=value,
            command=discard_stale_result,
        ).pack(side="left")
    tk.Button(toolbar, text="Open file", command=open_file).pack(side="left", padx=8)
    tk.Button(toolbar, text="Convert", command=convert).pack(side="left")
    tk.Button(toolbar, text="Save result", command=save_file).pack(side="left", padx=8)
    tk.Button(toolbar, text="Clear", command=clear).pack(side="left")
    toolbar.pack(fill="x", padx=8, pady=8)

    tk.Label(root, text="Input").pack(anchor="w", padx=8)
    source.pack(fill="both", expand=True, padx=8)
    tk.Label(root, text="Output").pack(anchor="w", padx=8, pady=(8, 0))
    result.pack(fill="both", expand=True, padx=8, pady=(0, 8))
    root.mainloop()
