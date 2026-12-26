import { createSignal, flush } from "solid-js";
import { render } from "@solidjs/web";
import { decode, encode, loadMask, readInputFile } from "./codec.ts";

function Converter() {
  const [encoding, setEncoding] = createSignal(true);
  const [converted, setConverted] = createSignal("");
  const [status, setStatus] = createSignal({ text: "Ready", failed: false });
  let input!: HTMLTextAreaElement;
  let output!: HTMLTextAreaElement;
  let fileInput!: HTMLInputElement;
  let notice!: HTMLParagraphElement;
  let statusVersion = 0;
  // Textareas normalize CRLF and CR to LF. Keep the original text until an edit.
  let uneditedInput: string | undefined;

  function report(text: string, failed = false) {
    statusVersion++;
    setStatus({ text, failed });
  }

  function reportError(error: unknown) {
    const message = error && typeof error === "object" && "message" in error ? error.message : error;
    report(String(message), true);
  }

  function changeMode(isEncoding: boolean) {
    setEncoding(isEncoding);
    setConverted("");
    report("Ready");
  }

  function inputChanged(text?: string, message = "Ready") {
    uneditedInput = text;
    if (text !== undefined) input.value = text;
    // Invalidate pending file reads and all exports of the previous result.
    fileInput.value = "";
    setConverted("");
    if (status().text !== message) report(message);
  }

  function convert() {
    try {
      setConverted(encoding() ? encode(uneditedInput ?? input.value) : decode(input.value));
      report("Done");
    } catch (error) {
      setConverted("");
      reportError(error);
    }
  }

  function loadSample() {
    inputChanged("Příliš žluťoučký kůň\nByteNoise demo 🙂");
    setEncoding(true);
    flush();
    convert();
  }

  async function importFile() {
    const file = fileInput.files?.[0];
    if (!file) return;
    try {
      const text = await readInputFile(file);
      if (fileInput.files?.[0] === file) inputChanged(text, "File loaded");
    } catch (error) {
      if (fileInput.files?.[0] === file) {
        fileInput.value = "";
        reportError(error);
      }
    }
  }

  function currentOutput() {
    // An input event can invalidate an export in the same turn.
    flush();
    return converted();
  }

  async function copyOutput() {
    const text = currentOutput();
    if (!text) return report("Nothing to copy", true);
    report("Copying…");
    const version = statusVersion;
    const focused = document.activeElement;
    try {
      await navigator.clipboard.writeText(text);
      if (version === statusVersion) report("Copied");
    } catch {
      // Permission prompts can finish after a retry or a new conversion.
      if (version !== statusVersion) return;
      report("Copy failed. Copy manually or use Download.", true);
      if (document.activeElement === focused) {
        output.focus();
        output.select();
        notice.scrollIntoView({ block: "nearest" });
      }
    }
  }

  function downloadOutput() {
    const text = currentOutput();
    if (!text) return report("Nothing to download", true);
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    link.download = encoding() ? "bytenoise.txt" : "decoded.txt";
    link.click();
    URL.revokeObjectURL(link.href);
    report("Download requested");
  }

  function swapText() {
    const text = currentOutput();
    if (!text) return report("Nothing to swap", true);
    inputChanged(text, "Swapped");
  }

  return (
    <>
      <section class="editor-pane input-pane" aria-labelledby="input-label">
        <div class="pane-head">
          <h2 id="input-label">{encoding() ? "Plain text" : "ByteNoise"}</h2>
          <div class="mode" role="radiogroup" aria-label="Conversion mode">
            <label>
              <input checked={encoding()} onChange={() => changeMode(true)} name="mode" type="radio" value="encode" />
              <span>Encode</span>
            </label>
            <label>
              <input checked={!encoding()} onChange={() => changeMode(false)} name="mode" type="radio" value="decode" />
              <span>Decode</span>
            </label>
          </div>
        </div>
        <textarea
          id="input"
          ref={input}
          wrap={encoding() ? "soft" : "off"}
          onInput={() => inputChanged()}
          onKeyDown={event => {
            if ((event.ctrlKey || event.metaKey) && event.key === "Enter") convert();
          }}
          aria-labelledby="input-label"
          autocomplete="off"
          spellcheck="false"
          placeholder="Type or paste text"
        ></textarea>
        <div class="actions">
          <label class="button file-button">
            <input id="file" ref={fileInput} onChange={importFile} type="file" aria-label="Open file" />
            <svg aria-hidden="true" viewBox="0 0 24 24">
              <path d="M3 6.5h6l2 2h10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
            </svg>
            <span aria-hidden="true">Open file</span>
          </label>
          <button id="sample" onClick={loadSample} type="button">
            <svg aria-hidden="true" viewBox="0 0 24 24">
              <path d="M7 3h8l4 4v14H7zM15 3v5h4M10 13h6M10 17h6" />
            </svg>
            Sample
          </button>
          <button id="clear" onClick={() => inputChanged("")} type="button">
            <svg aria-hidden="true" viewBox="0 0 24 24">
              <path d="M4 7h16M9 7V4h6v3M7 7l1 14h8l1-14M10 11v6M14 11v6" />
            </svg>
            Clear
          </button>
        </div>
      </section>

      <section class="editor-pane output-pane" aria-labelledby="output-label">
        <div class="pane-head">
          <h2 id="output-label">{encoding() ? "ByteNoise" : "Plain text"}</h2>
          <p id="status" role="status" ref={notice} data-failed={String(status().failed)}>{status().text}</p>
        </div>
        <textarea
          id="output"
          ref={output}
          value={converted()}
          wrap={encoding() ? "off" : "soft"}
          aria-labelledby="output-label"
          readonly
          spellcheck="false"
          placeholder="Converted output appears here"
        ></textarea>
        <div class="actions">
          <button id="convert" onClick={convert} class="primary" type="button">
            <svg aria-hidden="true" viewBox="0 0 24 24">
              <path d="M4 7h13M14 4l3 3-3 3M20 17H7M10 14l-3 3 3 3" />
            </svg>
            Convert
          </button>
          <button id="swap" onClick={swapText} type="button">
            <svg aria-hidden="true" viewBox="0 0 24 24">
              <path d="M4 7h13M14 4l3 3-3 3M20 17H7M10 14l-3 3 3 3" />
            </svg>
            Swap
          </button>
          <button id="copy" onClick={copyOutput} type="button">
            <svg aria-hidden="true" viewBox="0 0 24 24">
              <rect x="8" y="8" width="11" height="12" rx="1" />
              <path d="M16 8V4H5v12h3" />
            </svg>
            Copy
          </button>
          <button id="download" onClick={downloadOutput} type="button">
            <svg aria-hidden="true" viewBox="0 0 24 24">
              <path d="M12 3v12M8 11l4 4 4-4M4 19v2h16v-2" />
            </svg>
            Download
          </button>
        </div>
      </section>
    </>
  );
}

void loadMask(new URL("assets/mask.wasm", document.baseURI));
render(() => <Converter />, document.querySelector<HTMLElement>(".workspace")!);
