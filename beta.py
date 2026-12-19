"""Run the internal-beta gateway against a local static build and example archive."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import secrets
import sys
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parent
SAMPLE = ROOT / "samples" / "archive"


def local_access(state):
    # Publish the settings together. Concurrent first starts use the same identity.
    state.parent.mkdir(parents=True, exist_ok=True)
    if not state.exists():
        with TemporaryDirectory(dir=state.parent) as temp:
            staged = Path(temp) / "review"
            staged.mkdir(mode=0o700)
            access = {"group": secrets.token_urlsafe(24), "owner": secrets.token_urlsafe(32)}
            for kind, name in (("group", "panel-invite.sha256"), ("owner", "link.sha256")):
                digest = hashlib.sha256(access[kind].encode()).hexdigest()
                (staged / name).write_text(digest, encoding="ascii")
            (staged / "panel-code.key").write_bytes(secrets.token_bytes(32))
            (staged / "local-access.json").write_text(json.dumps(access), encoding="ascii")
            try:
                staged.rename(state)
            except OSError:
                if not state.is_dir():
                    raise


def main():
    parser = argparse.ArgumentParser(description="运行本地内测站或查看本实例的入口")
    parser.add_argument("command", choices=["serve", "links", "admin-password"], nargs="?", default="serve")
    args = parser.parse_args()
    os.umask(0o077)
    state = Path(os.environ.get("REVIEW_STATE", ROOT / ".beta-state" / "review")).resolve()
    port = int(os.environ.get("REVIEW_PORT", "18961"))
    origin = os.environ.get("REVIEW_ORIGIN", f"http://localhost:{port}").rstrip("/")
    local_access(state)
    if args.command == "admin-password":
        sys.path.insert(0, str(ROOT / "gateway"))
        from admin_access import generate, install_verifier
        password, verifier = generate()
        install_verifier(state, verifier)
        print(f"站务后台  {origin}/review/dashboard/\n管理员密码  {password}")
        return
    if args.command == "links":
        access = json.loads((state / "local-access.json").read_bytes())
        print(f"组内入口  {origin}/#{access['group']}")
        print(f"站务后台  {origin}/review/dashboard/open/#{access['owner']}")
        return

    web = Path(os.environ.get("REVIEW_WEB", ROOT / "site" / "dist")).resolve()
    if not (web / "library" / "index.html").is_file():
        parser.exit(1, "请先运行 npm --prefix site ci 和 npm --prefix site run build。\n")
    archive = Path(os.environ.get("REVIEW_ARCHIVE", SAMPLE)).resolve()
    expected = os.environ.get("REVIEW_MANIFEST")
    if not expected:
        if archive != SAMPLE.resolve():
            parser.exit(1, "自有文章包需要通过 REVIEW_MANIFEST 提供 manifest.json 的 SHA-256。\n")
        expected = (SAMPLE / "manifest.sha256").read_text("ascii").strip()
    os.environ.update(REVIEW_WEB=str(web), REVIEW_STATE=str(state), REVIEW_ORIGIN=origin,
                      REVIEW_ARCHIVE=str(archive), REVIEW_MANIFEST=expected)
    os.environ.setdefault("REVIEW_GLOSSARY", str(ROOT / "glossary"))
    sys.path.insert(0, str(ROOT / "gateway"))
    with TemporaryDirectory(prefix="rat-beta-podcast-") as tmp:
        generate = "REVIEW_PUBLIC_PODCAST" not in os.environ
        if generate:
            os.environ["REVIEW_PUBLIC_PODCAST"] = tmp
        if generate and "REVIEW_PODCAST_SHOW" not in os.environ and "REVIEW_PODCAST_EPISODE" not in os.environ:
            os.environ.update(REVIEW_PODCAST_SHOW="dwarkesh", REVIEW_PODCAST_EPISODE="superintelligence-2029")
        import server
        if os.environ.get("REVIEW_COMIC_DEMO", "1") == "1":
            from comic_demo import mount
            mount(server, state, origin)
        if generate:
            from public_episode import render
            render(ROOT / "content" / "podcasts", web, server.PODCAST_SHOW,
                   server.PODCAST_EPISODE, Path(tmp))
        print(f"正在启动 {origin}。在另一终端运行 python beta.py links 可查看本实例入口。", flush=True)
        server.main()


if __name__ == "__main__":
    main()
