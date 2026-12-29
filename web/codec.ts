const FIRST = 0x0100;
const SIZE = 256;
const MAX_INPUT_CHARS = 1024 * 1024;
const MAX_TEXT_BYTES = MAX_INPUT_CHARS;
const MAX_FILE_BYTES = 2 * MAX_INPUT_CHARS;

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

const alphabetDecoder = new TextDecoder("utf-16le");

function mask(index: number) {
  return (73 * index + 41) % SIZE;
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
  // Every output character is U+01xx. Write the two octets explicitly
  // so the host byte order cannot change the string.
  const units = new Uint8Array(2 * bytes.length);
  for (let i = 0; i < bytes.length; i++) {
    units[2 * i] = bytes[i] ^ mask(i);
    units[2 * i + 1] = FIRST >>> 8;
  }
  return alphabetDecoder.decode(units);
}

function decodeBlock(code: string) {
  const bytes = new Uint8Array(code.length);
  for (let i = 0; i < code.length; i++) {
    const value = code.charCodeAt(i) - FIRST;
    if (value < 0 || value >= SIZE) {
      const char = String.fromCodePoint(code.codePointAt(i)!);
      throw new Error("Invalid ByteNoise character: " + JSON.stringify(char));
    }
    bytes[i] = value ^ mask(i);
  }
  try {
    return decoder.decode(bytes);
  } catch (maskedError) {
    // Older versions used a direct offset without the mask.
    try {
      for (let i = 0; i < bytes.length; i++) bytes[i] ^= mask(i);
      return decoder.decode(bytes);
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
