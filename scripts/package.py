"""Build a source + offline runtime release from the project root after npm run build."""
import argparse
import json
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

parser = argparse.ArgumentParser()
parser.add_argument("output", type=Path)
archive = parser.parse_args().output.resolve()
root = Path(__file__).resolve().parents[1]
files = set()
for name in ("client", "server", "shared", "db", "deploy", "docs", "scripts", "tests", "dist"):
    files.update(p for p in (root / name).rglob("*") if p.is_file() and "__pycache__" not in p.parts)
for name in ("README.md", "START-FLEET.cmd", "Dockerfile", "compose.yaml", ".env.example",
             ".dockerignore", ".gitignore", "package.json", "package-lock.json", "tsconfig.json"):
    files.add(root / name)

# Copy installed production packages from the lockfile. Nested packages are selected separately.
packages = json.loads((root / "package-lock.json").read_text(encoding="utf-8"))["packages"]
for name, config in packages.items():
    if not name or config.get("dev"):
        continue
    directory = root / name
    if not directory.is_dir():
        if config.get("optional"):
            continue
        raise RuntimeError(f"Missing runtime dependency: {name}")
    files.update(p for p in directory.rglob("*") if p.is_file()
                 and "node_modules" not in p.relative_to(directory).parts)

assert (root / "dist/server.js") in files
assert (root / "dist/public/app.js") in files
archive.parent.mkdir(exist_ok=True, parents=True)
temporary = archive.with_name(archive.name + ".partial")
with ZipFile(temporary, "w", compression=ZIP_DEFLATED, compresslevel=6) as z:
    for source in sorted(files):
        z.write(source, "Fleet-Control/" + source.relative_to(root).as_posix())
with ZipFile(temporary) as z:
    failed = z.testzip()
    if failed:
        raise RuntimeError(f"CRC failure: {failed}")
temporary.replace(archive)
print(f"Created {archive.name}: {len(files)} files, {archive.stat().st_size:,} bytes")
