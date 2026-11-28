# Inventory form restoration evidence

[Checkpoint](../../checkpoints/inventory-form-restoration.md) · [Investigation and limitations](../../../investigations/inventory-form-restoration-2026-11-28.md) · [Scoped patch](implementation.patch.gz) · [Source/build identity](source-hashes.json)

The original sheet layout and everyday controls are restored. All counts/history in these screenshots and reports are synthetic; the two `original-sheet-*` screenshots use the app's unchanged built-in item catalog.

Original verification browser base: `http://127.0.0.1:3049`, served from `/tmp/cr-inventory-review/out`. Build environment: `NEXT_PUBLIC_SCHEDULE_API=http://127.0.0.1:8787 NEXT_PUBLIC_AGENT_API= NEXT_PUBLIC_GA_ID= NEXT_PUBLIC_BASE_PATH=`. Build command: `npm run build`.

Browser runner: `LD_LIBRARY_PATH=/tmp/cr-inventory-browser-libs/root/usr/lib/x86_64-linux-gnu /tmp/cr-inventory-venv/bin/python`. Run inventory counting/views directly with that base URL. Run recovery/session through `scripts/overhaul-baseline/run-existing.py`; shell accepts `--artifacts`. `capture-original-sheet.py` reproduces the built-in catalog captures and report. All API traffic is synthetic and local; the browser suites block external requests.

- `screens/`: four widths in four view/hash states, three focused reports, original-catalog desktop/phone and seven-page report, view results.
- `counting/`: legacy state/recovery/count scenarios, layout captures and full report.
- `checks/`: actual command results; shared-build failure is separated from the passing isolated build.
- `rea/`: final static summary/run and passive Count/History observations. Complete raw runs remain under the project `.rea/runs/`.

Physical devices, staff acceptance, live saving and deployed behavior are not established by these artifacts.

The independent PR is based on main; [PR hashes](pr-source-hashes.json), `checks/pr-*.txt` and `rea/pr-history-*` retain its follow-up verification at loopback port 3050. The checkpoint distinguishes this from the earlier artifact evidence.

Terminal logs normalize carriage returns and trailing whitespace. `implementation.patch.gz` preserves the exact original scoped patch bytes in gzip format.
