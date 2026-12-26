# Browser mask

The web codec can use a small WebAssembly module built with Blood 0.0.23.
Only byte positions cross the module boundary. No text, files or host
functions are passed to it. This mask is reversible obfuscation.

To rebuild from this directory, install Blood 0.0.23, Clang with the wasm32
target and wasm-ld. Set BLOOD_CC and BLOOD_WASM_LD if the compiler cannot
find these tools. Run the following commands.

```sh
blood build --emit cdylib --target wasm32 --release -o ../docs/assets/mask.wasm
node --test mask.test.mjs
```

The small compiled asset is checked in so Pages builds do not need a
pre-alpha compiler. Update the source, artifact and tests together.
