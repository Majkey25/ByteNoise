import { readFile } from 'node:fs/promises';
import { encode } from '../web/codec.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';

test('Blood matches the original mask for every byte position and lane', async () => {
  const wasm = await readFile(new URL('./mask.wasm', import.meta.url));
  const { instance } = await WebAssembly.instantiate(wasm, {});
  const { mask4 } = instance.exports;
  const encoded = encode('\0'.repeat(256));
  // The sequence repeats every 256 bytes. Also exercise the end of a large file.
  for (const base of [0, 0xFFFF00]) {
    for (let i = base; i < base + 256; i++) {
      const packed = mask4(i);
      assert.equal(packed & 255, encoded.charCodeAt(i % 256) - 0x100);
      for (let lane = 0; lane < 4; lane++) {
        assert.equal((packed >>> (8 * lane)) & 255, (73 * (i + lane) + 41) % 256);
      }
    }
  }
});
