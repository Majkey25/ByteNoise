# Contributing

Keep changes small and direct.

Before opening a pull request, run:

```powershell
python -m compileall -q ByteNoise.pyw src/bytenoise
ruff check .
uvx --from ty==1.0.0 ty check src tests ByteNoise.pyw
python -m unittest discover -s tests -v
```

For web changes, also open `docs/index.html` through a local server and verify
desktop and mobile widths.
