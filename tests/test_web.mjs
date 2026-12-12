import assert from "node:assert/strict";
import { resolveObjectURL } from "node:buffer";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const script = await readFile(new URL("../docs/assets/app.js", import.meta.url), "utf8");

function app(clipboard) {
  const elements = new Map();
  const downloads = [];
  const document = {
    querySelector(selector) {
      if (!elements.has(selector)) {
        let value = selector.includes(":checked") ? "encode" : "";
        elements.set(selector, {
          get value() { return value; },
          set value(text) {
            value = selector === "#input" || selector === "#output"
              ? text.replace(/\r\n?/g, "\n") : text;
          },
          dataset: {},
          handlers: {},
          addEventListener(event, callback) { this.handlers[event] = callback; },
          focus() { document.activeElement = this; },
          select() { this.selectionStart = 0; this.selectionEnd = this.value.length; },
          scrollIntoView() {},
        });
      }
      return elements.get(selector);
    },
    querySelectorAll() { return [mode]; },
    createElement(tag) {
      assert.equal(tag, "a");
      return {
        click() { downloads.push(new File([resolveObjectURL(this.href)], this.download)); },
      };
    },
  };
  const mode = document.querySelector("input[name='mode']:checked");
  function setMode(value) {
    mode.value = value;
    mode.handlers.change();
  }
  const context = vm.createContext({
    document, navigator: { clipboard }, TextEncoder, TextDecoder, URL, Blob,
  });
  vm.runInContext(script, context);
  const { encode, decode, convert } = vm.runInContext("({ encode, decode, convert })", context);
  function showDecoded(text) {
    setMode("decode");
    document.querySelector("#input").value = encode(text);
    convert();
  }
  return { document, downloads, setMode, showDecoded, encode, decode, convert };
}

test("maximum ASCII and UTF-8 output can be loaded and decoded", async () => {
  const { document, encode, decode } = app();
  for (const text of ["a".repeat(1024 * 1024), "🙂".repeat(256 * 1024)]) {
    const encoded = encode(text);
    const file = new File([encoded], "encoded.txt");
    assert.equal(file.size, 2 * 1024 * 1024);
    await document.querySelector("#file").handlers.change({ target: { files: [file] } });
    assert.equal(decode(document.querySelector("#input").value), text);
  }
});

test("raw input and UTF-8 byte limits reject oversized conversion", () => {
  const { encode, decode } = app();
  assert.throws(() => encode("a".repeat(1024 * 1024 + 1)), /characters/);
  assert.throws(() => encode("🙂".repeat(256 * 1024 + 1)), /UTF-8/);
  assert.throws(() => decode(" ".repeat(1024 * 1024 + 1)), /characters/);
  const text = "Příliš žluťoučký kůň 🙂";
  assert.equal(decode(`\n${encode(text)}\n\n${encode("second")}\n`), `${text}\n\nsecond`);
});

test("a UTF-8 file with mixed line endings round trips through both downloads", async () => {
  const { document, downloads, setMode, convert, decode } = app();
  const target = document.querySelector("#file");
  const download = document.querySelector("#download").handlers.click;
  const text = "Žluťoučký\r\n漢字\r日本語\n🙂\0\uFFFD\r\n";
  const file = new File([text], "input.txt");
  target.files = [file];
  await target.handlers.change({ target });
  convert();
  download();
  assert.equal(downloads[0].name, "bytenoise.txt");
  assert.equal(decode(await downloads[0].text()), text);

  setMode("decode");
  download();
  assert.equal(downloads.length, 1);
  target.files = [downloads[0]];
  await target.handlers.change({ target });
  convert();
  download();
  assert.equal(downloads[1].name, "decoded.txt");
  assert.deepEqual(await downloads[1].arrayBuffer(), await file.arrayBuffer());
});

test("download and swap use the exact decoded message, including a leading BOM", async () => {
  const { document, downloads, setMode, showDecoded, convert, encode } = app();
  const text = "\uFEFFمرحبا\r\n世界\r🙂\n";
  showDecoded(text);
  document.querySelector("#download").handlers.click();
  assert.deepEqual(await downloads[0].arrayBuffer(), new TextEncoder().encode(text).buffer);
  document.querySelector("#swap").handlers.click();
  setMode("encode");
  convert();
  assert.equal(document.querySelector("#output").value, encode(text));
});

test("copy offers manual recovery when the clipboard is unavailable or denied", async () => {
  for (const clipboard of [undefined, { async writeText() { throw new Error("denied"); } }]) {
    const { document, showDecoded } = app(clipboard);
    const output = document.querySelector("#output");
    const status = document.querySelector("#status");
    const text = "Příliš žluťoučký kůň\n🙂";
    showDecoded(text);
    await document.querySelector("#copy").handlers.click();
    assert.equal(status.dataset.failed, "true");
    assert.match(status.textContent, /manual|download/i);
    assert.equal(document.activeElement, output);
    assert.equal(output.value, text);
    assert.equal(output.selectionStart, 0);
    assert.equal(output.selectionEnd, text.length);
  }
});

test("a late copy cannot override a retry or a cleared result", async () => {
  const pending = [];
  const { document, showDecoded } = app({
    writeText(text) {
      return new Promise((resolve, reject) => pending.push({ text, resolve, reject }));
    },
  });
  const copy = document.querySelector("#copy").handlers.click;
  const output = document.querySelector("#output");
  const status = document.querySelector("#status");
  await copy();
  assert.equal(pending.length, 0);
  assert.equal(status.dataset.failed, "true");

  const text = "line one\r\n🙂";
  showDecoded(text);
  const first = copy();
  const retry = copy();
  assert.equal(pending[1].text, text);
  pending[1].resolve();
  await retry;
  assert.equal(status.textContent, "Copied");
  pending[0].reject(new Error("denied"));
  await first;
  assert.equal(status.textContent, "Copied");
  assert.notEqual(document.activeElement, output);

  const last = copy();
  assert.notEqual(status.textContent, "Copied");
  document.querySelector("#clear").handlers.click();
  pending[2].resolve();
  await last;
  assert.equal(status.textContent, "Ready");
});

test("file import rejects malformed UTF-8 but accepts a literal U+FFFD", async () => {
  const { document, convert } = app();
  const input = document.querySelector("#input");
  const output = document.querySelector("#output");
  const status = document.querySelector("#status");
  const load = document.querySelector("#file").handlers.change;
  input.value = "keep this text";
  convert();
  const previous = output.value;

  for (const file of [
    new File([Uint8Array.of(0x00, 0xff)], "binary.bin"),
    new File(["text", Uint8Array.of(0xe2, 0x82)], "truncated.txt", { type: "text/plain" }),
  ]) {
    const target = { files: [file], value: file.name };
    await load({ target });
    assert.equal(input.value, "keep this text");
    assert.equal(output.value, previous);
    assert.equal(target.value, "");
    assert.equal(status.dataset.failed, "true");
    assert.match(status.textContent, /UTF-8/);
  }

  const text = "Příliš žluťoučký kůň \uFFFD 🙂";
  const file = new File(["\uFEFF", text], "valid.txt");
  await load({ target: { files: [file] } });
  assert.equal(input.value, text);
  assert.equal(output.value, "");
  assert.equal(status.dataset.failed, "false");
});

test("editing invalidates the original file and its result before download or swap", async () => {
  const { document, downloads, convert, decode } = app();
  const input = document.querySelector("#input");
  const output = document.querySelector("#output");
  const target = document.querySelector("#file");
  target.files = [new File(["original\r\n"], "input.txt")];
  await target.handlers.change({ target });
  convert();
  input.value = "edited";
  input.handlers.input();
  assert.equal(output.value, "");
  document.querySelector("#download").handlers.click();
  assert.equal(downloads.length, 0);
  document.querySelector("#swap").handlers.click();
  assert.equal(input.value, "edited");
  convert();
  assert.equal(decode(output.value), "edited");
});

test("a superseded file read cannot replace a newer conversion or its status", async () => {
  const { document, convert, decode } = app();
  const input = document.querySelector("#input");
  const output = document.querySelector("#output");
  const status = document.querySelector("#status");
  const target = document.querySelector("#file");
  for (const bytes of [Uint8Array.of(65), Uint8Array.of(0xff)]) {
    let finish;
    const pending = new Promise(resolve => { finish = resolve; });
    target.files = [{ size: 1, arrayBuffer: () => pending }];
    const first = target.handlers.change({ target });
    target.files = [new File(["newer"], "next.txt")];
    await target.handlers.change({ target });
    convert();
    finish(bytes.buffer);
    await first;
    assert.equal(input.value, "newer");
    assert.equal(decode(output.value), "newer");
    assert.equal(status.textContent, "Done");
  }
});

test("oversized and unreadable files preserve input; oversized files are not read", async () => {
  const { document, convert } = app();
  const input = document.querySelector("#input");
  const output = document.querySelector("#output");
  input.value = "keep this text";
  convert();
  const previous = output.value;
  const load = document.querySelector("#file").handlers.change;
  let reads = 0;
  await load({ target: { files: [{
    size: 2 * 1024 * 1024 + 1,
    arrayBuffer() { reads++; throw new Error("must not read"); },
  }] } });
  assert.equal(reads, 0);
  assert.match(document.querySelector("#status").textContent, /2 MiB/);
  const unreadable = { size: 1, async arrayBuffer() { throw new Error("read failed"); } };
  await load({ target: { files: [unreadable] } });
  assert.equal(document.querySelector("#status").textContent, "read failed");
  await load({ target: { files: [new File([" ".repeat(1024 * 1024 + 1)], "large.txt")] } });
  assert.match(document.querySelector("#status").textContent, /characters/);
  assert.equal(input.value, "keep this text");
  assert.equal(output.value, previous);
});
