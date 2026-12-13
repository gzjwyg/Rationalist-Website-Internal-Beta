"""Local, verified daily snapshots of the review DB. Never export site secrets."""
from contextlib import closing
from datetime import datetime, timezone
import os
from pathlib import Path
import re
import sqlite3
import sys
from tempfile import TemporaryDirectory


def snapshot(database, folder, now):
    folder.mkdir(mode=0o700, parents=True, exist_ok=True)
    if folder.is_symlink() or folder.stat().st_mode & 0o077:
        raise PermissionError("Snapshots require a private directory")
    target = folder / f"screening-{now:%Y-%m-%d}.sqlite3"
    with TemporaryDirectory(dir=folder) as work:
        temp = Path(work) / "screening.sqlite3"
        with closing(sqlite3.connect(database.resolve().as_uri() + "?mode=ro", uri=True)) as src, \
                closing(sqlite3.connect(temp)) as dest:
            src.backup(dest, pages=256)
            if dest.execute("PRAGMA quick_check").fetchall() != [("ok",)]:
                raise ValueError("Snapshot did not pass quick_check")
            dest.execute("SELECT 1 FROM panel_sessions LIMIT 1")
        temp.chmod(0o600)
        temp.replace(target)
    files = sorted(p for p in folder.iterdir() if re.fullmatch(r"screening-\d{4}-\d\d-\d\d\.sqlite3", p.name)
                   and p.is_file() and not p.is_symlink())
    for obsolete in files[:-14]:
        obsolete.unlink()
    print("Verified", target.name, target.stat().st_size, "bytes")


if __name__ == "__main__":
    os.umask(0o077)
    snapshot(Path(sys.argv[1]), Path(sys.argv[2]), datetime.now(timezone.utc))
