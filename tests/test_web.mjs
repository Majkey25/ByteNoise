import assert from "node:assert/strict";
import { resolveObjectURL } from "node:buffer";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { setImmediate as settle } from "node:timers/promises";
import { JSDOM } from "jsdom";
import { decode, encode } from "../web/codec.ts";

const html = await readFile(new URL("../docs/index.html", import.meta.url), "utf8");
const script = await readFile(new URL("../docs/assets/app.js", import.meta.url), "utf8");

async function app(t, { clipboard, fetch, wasm = WebAssembly } = {}) {
  const { window } = new JSDOM(html, {
    url: "https://example.test/ByteNoise/",
    runScripts: "outside-only",
    pretendToBeVisual: true,
  });
  t.after(() => window.close());
  const downloads = [];
  Object.assign(window, { TextDecoder, TextEncoder, URL, Blob, fetch, WebAssembly: wasm });
  window.navigator.clipboard = clipboard;
  window.HTMLElement.prototype.scrollIntoView = () => {};
  window.HTMLAnchorElement.prototype.click = function () {
    downloads.push(new File([resolveObjectURL(this.href)], this.download));
  };
  window.eval(script);
  await settle();
  const document = window.document;
  const get = id => document.getElementById(id);
  const input = get("input");
  const output = get("output");
  const status = get("status");
  const picker = get("file");
  let files = [];
  Object.defineProperties(picker, {
    files: { get: () => files },
    value: {
      get: () => files[0]?.name ?? "",
      set: value => { if (!value) files = []; },
    },
  });
  const click = async id => { get(id).click(); await settle(); };
  const setMode = async mode => {
    document.querySelector('input[value="' + mode + '"]').click();
    await settle();
  };
  const edit = text => {
    input.value = text;
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
  };
  const open = async file => {
    files = [file];
    picker.dispatchEvent(new window.Event("change", { bubbles: true }));
    await settle();
  };
  const showDecoded = async text => {
    await setMode("decode");
    edit(encode(text));
    await click("convert");
  };
  return { document, get, downloads, setMode, edit, open, click, showDecoded, input, output, status, picker };
}

test("maximum ASCII and UTF-8 output can be loaded and decoded", async t => {
  const { open, input, status } = await app(t);
  for (const text of ["a".repeat(1024 * 1024), "🙂".repeat(256 * 1024)]) {
    const file = new File([encode(text)], "encoded.txt");
    assert.equal(file.size, 2 * 1024 * 1024);
    await open(file);
    assert.equal(status.textContent, "File loaded");
    assert.equal(decode(input.value), text);
  }
});

test("raw input and UTF-8 byte limits reject oversized conversion", () => {
  assert.throws(() => encode("a".repeat(1024 * 1024 + 1)), /characters/);
  assert.throws(() => encode("🙂".repeat(256 * 1024 + 1)), /UTF-8/);
  assert.throws(() => decode(" ".repeat(1024 * 1024 + 1)), /characters/);
  const text = "Příliš žluťoučký kůň 🙂";
  assert.equal(decode("\n" + encode(text) + "\n\n" + encode("second") + "\n"), text + "\n\nsecond");
  assert.equal(decode("ŉĠţšŮ"), "I can");
  assert.throws(() => decode("🙂"), /Invalid ByteNoise character: "🙂"/);
});

test("a UTF-8 file with mixed line endings round trips through both downloads", async t => {
  const { downloads, setMode, click, open } = await app(t);
  const text = "Žluťoučký\r\n漢字\r日本語\n🙂\0\uFFFD\r\n";
  const file = new File([text], "input.txt");
  await open(file);
  await click("convert");
  await click("download");
  assert.equal(downloads[0].name, "bytenoise.txt");
  assert.equal(decode(await downloads[0].text()), text);
  await setMode("decode");
  await click("download");
  assert.equal(downloads.length, 1);
  await open(downloads[0]);
  await click("convert");
  await click("download");
  assert.equal(downloads[1].name, "decoded.txt");
  assert.deepEqual(await downloads[1].arrayBuffer(), await file.arrayBuffer());
});

test("download and swap use the exact decoded message, including a leading BOM", async t => {
  const { downloads, setMode, showDecoded, output, click } = await app(t);
  const text = "\uFEFFمرحبا\r\n世界\r🙂\n";
  await showDecoded(text);
  await click("download");
  assert.deepEqual(await downloads[0].arrayBuffer(), new TextEncoder().encode(text).buffer);
  await click("swap");
  await setMode("encode");
  await click("convert");
  assert.equal(output.value, encode(text));
});

test("copy offers manual recovery when the clipboard is unavailable or denied", async t => {
  for (const clipboard of [undefined, { async writeText() { throw new Error("denied"); } }]) {
    const { document, showDecoded, output, status, click } = await app(t, { clipboard });
    const text = "Příliš žluťoučký kůň\n🙂";
    await showDecoded(text);
    await click("copy");
    assert.equal(status.dataset.failed, "true");
    assert.match(status.textContent, /manual|download/i);
    assert.equal(document.activeElement, output);
    assert.equal(output.value, text);
    assert.equal(output.selectionStart, 0);
    assert.equal(output.selectionEnd, text.length);
  }
});

test("a late copy cannot override a retry or a cleared result", async t => {
  const pending = [];
  const clipboard = {
    writeText(text) {
      return new Promise((resolve, reject) => pending.push({ text, resolve, reject }));
    },
  };
  const { document, showDecoded, output, status, click } = await app(t, { clipboard });
  await click("copy");
  assert.equal(pending.length, 0);
  assert.equal(status.dataset.failed, "true");
  const text = "line one\r\n🙂";
  await showDecoded(text);
  await click("copy");
  await click("copy");
  assert.equal(pending[1].text, text);
  pending[1].resolve();
  await settle();
  assert.equal(status.textContent, "Copied");
  pending[0].reject(new Error("denied"));
  await settle();
  assert.equal(status.textContent, "Copied");
  assert.notEqual(document.activeElement, output);
  await click("copy");
  assert.notEqual(status.textContent, "Copied");
  await click("clear");
  pending[2].resolve();
  await settle();
  assert.equal(status.textContent, "Ready");
});

test("file import rejects malformed UTF-8 but accepts a literal U+FFFD", async t => {
  const { input, output, status, open, click, picker } = await app(t);
  input.value = "keep this text";
  await click("convert");
  const previous = output.value;
  for (const file of [
    new File([Uint8Array.of(0x00, 0xff)], "binary.bin"),
    new File(["text", Uint8Array.of(0xe2, 0x82)], "truncated.txt", { type: "text/plain" }),
  ]) {
    await open(file);
    assert.equal(input.value, "keep this text");
    assert.equal(output.value, previous);
    assert.equal(picker.value, "");
    assert.equal(status.dataset.failed, "true");
    assert.match(status.textContent, /UTF-8/);
  }
  const text = "Příliš žluťoučký kůň \uFFFD 🙂";
  await open(new File(["\uFEFF", text], "valid.txt"));
  assert.equal(input.value, text);
  assert.equal(output.value, "");
  assert.equal(status.dataset.failed, "false");
});

test("editing invalidates the original file and its result before download or swap", async t => {
  const { downloads, click, edit, open, output, input } = await app(t);
  await open(new File(["original\r\n"], "input.txt"));
  await click("convert");
  edit("edited");
  await click("download");
  assert.equal(output.value, "");
  assert.equal(downloads.length, 0);
  await click("swap");
  assert.equal(input.value, "edited");
  await click("convert");
  assert.equal(decode(output.value), "edited");
});

test("a superseded file read cannot replace a newer conversion or its status", async t => {
  const { open, click, input, output, status } = await app(t);
  for (const bytes of [Uint8Array.of(65), Uint8Array.of(0xff)]) {
    const { promise, resolve } = Promise.withResolvers();
    await open({ size: 1, arrayBuffer: () => promise });
    await open(new File(["newer"], "next.txt"));
    await click("convert");
    resolve(bytes.buffer);
    await settle();
    assert.equal(input.value, "newer");
    assert.equal(decode(output.value), "newer");
    assert.equal(status.textContent, "Done");
  }
});

test("oversized and unreadable files preserve input; oversized files are not read", async t => {
  const { open, click, input, output, status } = await app(t);
  input.value = "keep this text";
  await click("convert");
  const previous = output.value;
  let reads = 0;
  await open({
    size: 2 * 1024 * 1024 + 1,
    arrayBuffer() { reads++; throw new Error("must not read"); },
  });
  assert.equal(reads, 0);
  assert.match(status.textContent, /2 MiB/);
  await open({ size: 1, async arrayBuffer() { throw new Error("read failed"); } });
  assert.equal(status.textContent, "read failed");
  await open(new File([" ".repeat(1024 * 1024 + 1)], "large.txt"));
  assert.match(status.textContent, /characters/);
  assert.equal(input.value, "keep this text");
  assert.equal(output.value, previous);
});

test("Sample switches from Decode to Encode and shortcuts convert the latest edit", async t => {
  const { get, setMode, click, edit, input, output, status, document } = await app(t);
  await setMode("decode");
  assert.equal(get("input-label").textContent, "ByteNoise");
  assert.equal(input.wrap, "off");
  await click("sample");
  assert.equal(document.querySelector('input[name="mode"]:checked').value, "encode");
  assert.equal(input.wrap, "soft");
  assert.equal(output.wrap, "off");
  assert.equal(status.textContent, "Done");
  assert.equal(output.value, encode("Příliš žluťoučký kůň\nByteNoise demo 🙂"));
  for (const modifier of ["ctrlKey", "metaKey"]) {
    edit(modifier);
    input.dispatchEvent(new document.defaultView.KeyboardEvent("keydown", {
      key: "Enter", [modifier]: true, bubbles: true,
    }));
    await settle();
    assert.equal(output.value, encode(modifier));
  }
  await setMode("decode");
  await click("convert");
  assert.match(status.textContent, /Invalid ByteNoise/);
  assert.equal(output.value, "");
});

test("the built app uses the deployed Blood mask after loading, including short tails", async t => {
  const bytes = await readFile(new URL("../docs/assets/mask.wasm", import.meta.url));
  const pending = Promise.withResolvers();
  let url, calls = 0;
  const { click, setMode, edit, output } = await app(t, {
    fetch(request) { url = request.href; return pending.promise; },
    wasm: {
      instantiate(buffer) {
        const { mask4 } = new WebAssembly.Instance(new WebAssembly.Module(buffer)).exports;
        const exports = { mask4(start) { calls++; return mask4(start); } };
        return { instance: { exports } };
      },
    },
  });
  assert.equal(url, "https://example.test/ByteNoise/assets/mask.wasm");
  edit("A");
  await click("convert");
  assert.equal(output.value, "Ũ");
  assert.equal(calls, 0);
  pending.resolve(new Response(bytes));
  await settle();
  for (let tail = 0; tail < 4; tail++) {
    const text = "🙂".repeat(65) + "a".repeat(tail);
    const code = encode(text);
    const expected = Math.ceil(code.length / 4);
    await setMode("encode");
    edit(text);
    calls = 0;
    await click("convert");
    assert.equal(output.value, code);
    assert.equal(calls, expected);
    await setMode("decode");
    edit(code);
    await click("convert");
    assert.equal(output.value, text);
    assert.equal(calls, 2 * expected);
  }
});

test("an incompatible module cannot corrupt the output", async t => {
  const { edit, click, output } = await app(t, {
    fetch: async () => new Response(new Uint8Array()),
    wasm: { instantiate: () => ({ instance: { exports: { mask4: () => 0 } } }) },
  });
  edit("A");
  await click("convert");
  assert.equal(output.value, "Ũ");
});
