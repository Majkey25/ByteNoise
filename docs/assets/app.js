const FIRST = 0x0100;
const SIZE = 256;
const MAX_INPUT_CHARS = 1024 * 1024;
const MAX_TEXT_BYTES = MAX_INPUT_CHARS;
const MAX_FILE_BYTES = 2 * MAX_INPUT_CHARS;

const input = document.querySelector("#input");
const output = document.querySelector("#output");
const fileInput = document.querySelector("#file");
const status = document.querySelector("#status");
const inputLabel = document.querySelector("#input-label");
const outputLabel = document.querySelector("#output-label");

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
let statusVersion = 0;
// Textareas normalize CRLF and CR to LF. Keep the original text until an edit.
let uneditedInput;
let convertedText = "";

function mask(index) {
  return (73 * index + 41) % SIZE;
}

function mode() {
  return document.querySelector("input[name='mode']:checked").value;
}

function setStatus(text, failed = false) {
  statusVersion++;
  status.textContent = text;
  status.dataset.failed = String(failed);
}

function updateLabels() {
  const encoding = mode() === "encode";
  inputLabel.textContent = encoding ? "Plain text" : "ByteNoise";
  outputLabel.textContent = encoding ? "ByteNoise" : "Plain text";
  input.wrap = encoding ? "soft" : "off";
  output.wrap = encoding ? "off" : "soft";
}

function checkInput(text) {
  if (text.length > MAX_INPUT_CHARS) {
    throw new Error("Input exceeds 1,048,576 characters.");
  }
}

function encode(text) {
  checkInput(text);
  const bytes = encoder.encode(text);
  if (bytes.length > MAX_TEXT_BYTES) {
    throw new Error("Text exceeds 1 MiB of UTF-8 data.");
  }
  return Array.from(bytes, (byte, index) =>
    String.fromCharCode(FIRST + (byte ^ mask(index))),
  ).join("");
}

function decodeBytes(bytes) {
  return decoder.decode(Uint8Array.from(bytes));
}

function compact(code) {
  checkInput(code);
  return code.replace(/\s+/gu, "");
}

function codeBlocks(code) {
  checkInput(code);
  const blocks = [];
  let current = [];

  for (const line of code.split(/\r?\n/u)) {
    if (line.trim()) {
      current.push(line);
    } else if (current.length) {
      blocks.push(compact(current.join("")));
      current = [];
    }
  }

  if (current.length) {
    blocks.push(compact(current.join("")));
  }

  return blocks;
}

function decodeBlock(code) {
  const compactCode = compact(code);
  const values = Array.from(compactCode, (char) => {
    const value = char.codePointAt(0) - FIRST;
    if (value < 0 || value >= SIZE) {
      throw new Error(`Invalid ByteNoise character: ${JSON.stringify(char)}`);
    }
    return value;
  });

  try {
    return decodeBytes(values.map((value, index) => value ^ mask(index)));
  } catch (maskedError) {
    try {
      return decodeBytes(values);
    } catch {
      throw maskedError;
    }
  }
}

function decode(code) {
  const blocks = codeBlocks(code);
  if (blocks.length > 1) {
    return blocks.map(decodeBlock).join("\n\n");
  }
  return decodeBlock(code);
}

function setOutput(text) {
  convertedText = text;
  output.value = text;
}

function convert() {
  try {
    setOutput(mode() === "encode" ? encode(uneditedInput ?? input.value) : decode(input.value));
    setStatus("Done");
  } catch (error) {
    setOutput("");
    setStatus(error.message, true);
  }
}

async function copyOutput() {
  if (!convertedText) {
    setStatus("Nothing to copy", true);
    return;
  }
  setStatus("Copying…");
  const version = statusVersion;
  const focused = document.activeElement;
  let copied;
  try {
    await navigator.clipboard.writeText(convertedText);
    copied = true;
  } catch {
    copied = false;
  }

  // A retry or another action may have replaced this status while permission was pending.
  if (version !== statusVersion) {
    return;
  }
  if (copied) {
    setStatus("Copied");
    return;
  }
  setStatus("Copy failed. Copy manually or use Download.", true);
  if (document.activeElement === focused) {
    output.focus();
    output.select();
    status.scrollIntoView({ block: "nearest" });
  }
}

function downloadOutput() {
  if (!convertedText) {
    setStatus("Nothing to download", true);
    return;
  }
  const blob = new Blob([convertedText], { type: "text/plain;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = mode() === "encode" ? "bytenoise.txt" : "decoded.txt";
  link.click();
  URL.revokeObjectURL(link.href);
  setStatus("Download requested");
}

function inputChanged(text, message = "Ready") {
  uneditedInput = text;
  if (text !== undefined) {
    input.value = text;
  }
  // A pending file read must not replace a newer edit.
  fileInput.value = "";
  setOutput("");
  if (status.textContent !== message) {
    setStatus(message);
  }
}

function swapText() {
  if (!convertedText) {
    setStatus("Nothing to swap", true);
    return;
  }
  inputChanged(convertedText, "Swapped");
}

function loadSample() {
  inputChanged("Příliš žluťoučký kůň\nByteNoise demo 🙂");
  document.querySelector("input[value='encode']").checked = true;
  updateLabels();
  convert();
}

async function readInputFile(file) {
  if (file.size > MAX_FILE_BYTES) {
    throw new Error("File exceeds 2 MiB.");
  }
  const bytes = await file.arrayBuffer();
  try {
    // Strip the file BOM as File.text() did. The message decoder preserves it.
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new Error("Use a UTF-8 file.");
  }
}

document.querySelector("#convert").addEventListener("click", convert);
document.querySelector("#copy").addEventListener("click", copyOutput);
document.querySelector("#download").addEventListener("click", downloadOutput);
document.querySelector("#swap").addEventListener("click", swapText);
document.querySelector("#sample").addEventListener("click", loadSample);
document.querySelector("#clear").addEventListener("click", () => inputChanged(""));
fileInput.addEventListener("change", async (event) => {
  const [file] = event.target.files;
  if (!file) {
    return;
  }
  try {
    const text = await readInputFile(file);
    checkInput(text);
    if (event.target.files[0] === file) {
      inputChanged(text, "File loaded");
    }
  } catch (error) {
    // Let the user correct the file and select the same path again.
    if (event.target.files[0] === file) {
      event.target.value = "";
      setStatus(error.message, true);
    }
  }
});
document.querySelectorAll("input[name='mode']").forEach((control) => {
  control.addEventListener("change", () => {
    setOutput("");
    updateLabels();
    setStatus("Ready");
  });
});

input.addEventListener("input", () => inputChanged());
input.addEventListener("keydown", (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
    convert();
  }
});

updateLabels();
