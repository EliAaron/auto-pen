"""Packs the extension into one zip file for the Chrome Web Store and for Firefox Add-ons.

    python tools/make_package.py

Writes dist/auto-pen-<version>.zip (dist/ is ignored by git). The same
file goes to both stores: the manifest carries the entries each browser needs.
Needs only Python. Do not zip the folder with Windows Explorer or PowerShell
instead: Mozilla rejects archives whose paths use backslashes.

This is not a build step. The zip holds the files of extension/ as they are.
"""
import json
import pathlib
import sys
import zipfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
EXT = ROOT / "extension"
SKIP = {".DS_Store", "Thumbs.db", "Desktop.ini"}


def main() -> int:
    manifest = json.loads((EXT / "manifest.json").read_text(encoding="utf-8"))
    files = sorted(f for f in EXT.rglob("*") if f.is_file() and f.name not in SKIP)
    # A backup file or a scan left in the folder by mistake must not be published.
    odd = [f for f in files if f.suffix.lower() not in {".js", ".html", ".css", ".json", ".png", ".svg"}
           or f.name.endswith(".signature.json")]
    if odd:
        print("These files do not belong in the package, move them away first:")
        for f in odd:
            print(" -", f.relative_to(ROOT))
        return 1
    out = ROOT / "dist" / f"auto-pen-{manifest['version']}.zip"
    out.parent.mkdir(exist_ok=True)
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for f in files:
            z.write(f, f.relative_to(EXT).as_posix())
    print(f"{out.relative_to(ROOT).as_posix()}: {manifest['name']} {manifest['version']}, {len(files)} files, {out.stat().st_size // 1024} KB")
    return 0


if __name__ == "__main__":
    sys.exit(main())
