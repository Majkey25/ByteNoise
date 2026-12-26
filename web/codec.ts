const FIRST = 0x0100;
const SIZE = 256;
const MAX_INPUT_CHARS = 1024 * 1024;
const MAX_TEXT_BYTES = MAX_INPUT_CHARS;
const MAX_FILE_BYTES = 2 * MAX_INPUT_CHARS;

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

type Mask4 = (start: number) => number;

function mask(index: number) {
  return (73 * index + 41) % SIZE;
}

function fallbackMask4(start: number) {
  return mask(start) | (mask(start + 1) << 8) | (mask(start + 2) << 16) | (mask(start + 3) << 24);
}

let mask4: Mask4 = fallbackMask4;

export async function loadMask(url: URL) {
  try {
    const response = await fetch(url);
    if (!response.ok) return;
    const { instance } = await WebAssembly.instantiate(await response.arrayBuffer());
    const packed = instance.exports.mask4;
    if (typeof packed !== "function") return;
    // Validate one entire mask period before using the module for user data.
    for (let i = 0; i < SIZE; i += 4) {
      if (packed(i) !== fallbackMask4(i)) return;
    }
    mask4 = packed as Mask4;
  } catch {
    // Conversions still work offline or when the browser blocks WebAssembly.
  }
}

function applyMask(bytes: Uint8Array) {
  for (let i = 0; i < bytes.length; i += 4) {
    const word = mask4(i % SIZE);
    for (let j = 0; j < 4 && i + j < bytes.length; j++) {
      bytes[i + j] ^= word >>> (8 * j);
    }
  }
}

function checkInput(text: string) {
  if (text.length > MAX_INPUT_CHARS) {
    throw new Error("Input exceeds 1,048,576 characters.");
  }
}

export function encode(text: string) {
  checkInput(text);
  const bytes = encoder.encode(text);
  if (bytes.length > MAX_TEXT_BYTES) {
    throw new Error("Text exceeds 1 MiB of UTF-8 data.");
  }
  applyMask(bytes);
  return Array.from(bytes, byte => String.fromCharCode(FIRST + byte)).join("");
}

function decodeBlock(code: string) {
  const values = Uint8Array.from(code, char => {
    const value = char.charCodeAt(0) - FIRST;
    if (value < 0 || value >= SIZE) {
      throw new Error(`Invalid ByteNoise character: ${JSON.stringify(char)}`);
    }
    return value;
  });
  const masked = values.slice();
  applyMask(masked);
  try {
    return decoder.decode(masked);
  } catch (maskedError) {
    // Older versions used a direct offset without the mask.
    try {
      return decoder.decode(values);
    } catch {
      throw maskedError;
    }
  }
}

export function decode(code: string) {
  checkInput(code);
  const blocks: string[] = [];
  let current: string[] = [];
  for (const line of code.split(/\r?\n/u)) {
    if (line.trim()) {
      current.push(line);
    } else if (current.length) {
      blocks.push(current.join(""));
      current = [];
    }
  }
  if (current.length) blocks.push(current.join(""));
  return blocks.map(block => decodeBlock(block.replace(/\s+/gu, ""))).join("\n\n");
}

export async function readInputFile(file: File) {
  if (file.size > MAX_FILE_BYTES) {
    throw new Error("File exceeds 2 MiB.");
  }
  const bytes = await file.arrayBuffer();
  let text: string;
  try {
    // Strip the file BOM. The message decoder preserves an encoded BOM.
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new Error("Use a UTF-8 file.");
  }
  checkInput(text);
  return text;
}
