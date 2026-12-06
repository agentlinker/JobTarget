"""Build and verify a local Apple Silicon release candidate from a Git revision."""
import argparse
import hashlib
import json
import os
import platform
import plistlib
import shlex
import shutil
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
APP = "JobTarget.app"


def run(*args, **kwargs):
    subprocess.run(args, check=True, **kwargs)


def output(*args):
    return subprocess.check_output(args, text=True).strip()


def require(condition, message):
    if not condition:
        raise ValueError(message)


def build_app(source, target, env, smoke=False):
    args = ["npm", "run", "tauri", "--", "build", "--bundles", "app"]
    if smoke:
        args.extend(["--features", "smoke"])
    run(*args, cwd=source, env={**env, "CARGO_TARGET_DIR": str(target)})
    app = target / "release/bundle/macos" / APP
    run("codesign", "--force", "--sign", "-", app)
    run("codesign", "--verify", "--deep", "--strict", app)
    return app


def verify_zip(archive, app, stage, markers, version):
    # Match the signed bundle exactly before allowing ditto to unpack the ZIP.
    members = [app, *app.rglob("*")]
    require(not any(p.is_symlink() for p in members), "Bundle contains an unexpected symlink")
    expected = {p.relative_to(app.parent).as_posix() + ("/" if p.is_dir() else ""): p
                for p in members}
    with zipfile.ZipFile(archive) as z:
        require(sorted(z.namelist()) == sorted(expected), "ZIP contents differ from bundle")
        for entry in z.infolist():
            if entry.is_dir():
                continue
            data = z.read(entry)  # Reading the complete member also verifies its CRC.
            require(data == expected[entry.filename].read_bytes(), f"Content mismatch: {entry.filename}")
            require(not any(m in data or m in os.fsencode(entry.filename) for m in markers),
                    f"Local path found in {entry.filename}")

    extracted = stage / "unpacked"
    run("ditto", "-x", "-k", archive, extracted)
    restored = extracted / APP
    run("diff", "-qr", app, restored)
    run("codesign", "--verify", "--deep", "--strict", restored)
    binary = restored / "Contents/MacOS/jobtarget"
    require(output("lipo", "-archs", binary) == "arm64", "Unexpected CPU architecture")
    info = plistlib.loads((restored / "Contents/Info.plist").read_bytes())
    require(info["CFBundleShortVersionString"] == version, "Bundle version mismatch")
    require(b"JT_PROTOCOL_STREAM_VISIBLE" not in binary.read_bytes(), "Smoke build in candidate ZIP")


def prepare(commit, stage):
    source = stage / "source"
    source.mkdir()
    tar = stage / "source.tar"
    run("git", "-C", ROOT, "archive", "--format=tar", f"--output={tar}", commit)
    run("tar", "-xf", tar, "-C", source)
    version = json.loads((source / "src-tauri/tauri.conf.json").read_text())["version"]
    manifest = json.loads((source / "package.json").read_text())
    require(version == manifest["version"] and "/" not in version, "Project versions do not match")
    run("npm", "ci", cwd=source)

    env = os.environ.copy()
    cargo = Path(env.get("CARGO_HOME", Path.home() / ".cargo")).resolve()
    mappings = [(Path.home(), "/build/home"), (cargo, "/build/cargo"), (stage, "/build/run")]
    rust = [f"--remap-path-prefix={path}={replacement}" for path, replacement in mappings]
    native = [f"-ffile-prefix-map={path}={replacement}" for path, replacement in mappings]
    env.update(CARGO_ENCODED_RUSTFLAGS="\x1f".join(rust), CC_SHELL_ESCAPED_FLAGS="1",
               CFLAGS=shlex.join(native), CXXFLAGS=shlex.join(native))
    markers = [os.fsencode(path) for path, _ in mappings]
    markers.extend([os.fsencode(ROOT), b"JobTarget-private/"])
    app = build_app(source, stage / "production", env)
    archive = stage / f"JobTarget-{version}-macos-arm64.zip"
    run("ditto", "-c", "-k", "--norsrc", "--noextattr", "--noacl", "--keepParent", app, archive)
    verify_zip(archive, app, stage, markers, version)
    digest = hashlib.sha256(archive.read_bytes()).hexdigest()
    print(f"Verified distribution ZIP: {digest}", flush=True)

    smoke = build_app(source, stage / "smoke", env, smoke=True)
    test_env = {**env, "JT_SMOKE_BINARY": str(smoke / "Contents/MacOS/jobtarget")}
    run("node", "scripts/protocol-smoke.mjs", cwd=source, env=test_env)
    run("npm", "run", "smoke", cwd=source, env=test_env)

    # Allocate a fresh destination only after both suites have passed.
    releases = ROOT / "release"
    releases.mkdir(exist_ok=True)
    dest = Path(tempfile.mkdtemp(dir=releases, prefix=f"v{version}-{commit[:8]}-"))
    try:
        copied = Path(shutil.copyfile(archive, dest / archive.name))
        require(hashlib.sha256(copied.read_bytes()).hexdigest() == digest, "Final ZIP checksum mismatch")
        (dest / "SHA256SUMS").write_text(f"{digest}  {copied.name}\n")
    except BaseException:
        shutil.rmtree(dest)
        raise
    return copied


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("revision", help="Local Git tag or commit to build (e.g. v0.1.0 or a commit SHA)")
    args = parser.parse_args()
    require((sys.platform, platform.machine()) == ("darwin", "arm64"), "An Apple Silicon Mac is required")
    commit = output("git", "-C", ROOT, "rev-parse", "--verify", "--end-of-options", args.revision + "^{commit}")
    print(f"Building local candidate from {commit}", flush=True)
    with tempfile.TemporaryDirectory(dir="/private/tmp", prefix="jobtarget-release-") as directory:
        archive = prepare(commit, Path(directory))
    print(f"Local release checks passed: {archive}")


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError, subprocess.CalledProcessError, zipfile.BadZipFile) as error:
        sys.exit(str(error))
