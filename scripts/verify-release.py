"""Check JobTarget's public download links and verify the published Mac ZIP."""
import argparse
import hashlib
from html.parser import HTMLParser
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile

REPO = "agentlinker/JobTarget"
API = f"https://api.github.com/repos/{REPO}"
WEB = f"https://github.com/{REPO}/releases"


def require(ok, message):
    if not ok:
        raise ValueError(message)


def append_summary(markdown):
    path = os.environ.get("GITHUB_STEP_SUMMARY")
    if path:
        with open(path, "a", encoding="utf-8") as summary:
            print(markdown, file=summary)


def get(url, *options):
    # Disable curlrc so the public readback uses no configured credentials or uploads.
    return subprocess.check_output([
        "curl", "--disable", "--fail", "--silent", "--show-error", "--location",
        "--proto", "=https", "--proto-redir", "=https", "--max-time", "120",
        *options, "--", url,
    ])


def api(path):
    return json.loads(get(API + path))


class GettingStartedLinks(HTMLParser):
    """Collect clickable links in the README's getting-started section."""

    def __init__(self):
        super().__init__()
        self.heading = None
        self.active = False
        self.links = []

    def handle_starttag(self, tag, attrs):
        if tag in ("h1", "h2"):
            self.heading = []
            self.active = False
        elif self.active and tag == "a":
            self.links.append(dict(attrs).get("href", ""))

    def handle_data(self, data):
        if self.heading is not None:
            self.heading.append(data)

    def handle_endtag(self, tag):
        if tag in ("h1", "h2") and self.heading is not None:
            self.active = "".join(self.heading).strip() == "第一次怎么用"
            self.heading = None


def check_release(tag, commit, sha):
    asset_name = f"JobTarget-{tag[1:]}-macos-arm64.zip"
    page = f"{WEB}/tag/{tag}"
    expected_url = f"{WEB}/download/{tag}/{asset_name}"

    append_summary(f"### {tag} 发布后核对\n\n| 已通过的核对项 | 结果 |\n| --- | --- |")
    readme = GettingStartedLinks()
    readme.feed(get(API + "/readme?ref=main", "-H", "Accept: application/vnd.github.html+json").decode())
    readme.close()
    require(page in readme.links, "README 首次打开说明未链接到指定 Release")
    zip_url = next((link for link in readme.links if link == expected_url), None)
    require(zip_url, "README 缺少该版本的 Apple Silicon ZIP 直链")
    append_summary(f"| README 下载入口 | [{asset_name}]({zip_url}) · [首次打开说明]({page}) |")
    print("README 下载与版本说明入口通过", flush=True)

    obj = api("/git/ref/tags/" + tag)["object"]
    while obj["type"] == "tag":  # Annotated tags point to a tag object first.
        obj = api("/git/tags/" + obj["sha"])["object"]
    require(obj["type"] == "commit" and obj["sha"] == commit, "标签目标与指定源码 SHA 不符")
    release = api("/releases/tags/" + tag)
    require(release["tag_name"] == tag and release["html_url"] == page
            and not release["draft"] and not release["prerelease"], "未找到对应的正式公开 Release")
    matches = [a for a in release["assets"] if a["name"] == asset_name]
    require(len(matches) == 1, "Release 附件列表中缺少唯一的目标 ZIP")
    asset = matches[0]
    require(asset["state"] == "uploaded" and asset["browser_download_url"] == zip_url,
            "Release 附件状态或下载链接不符")
    require(asset.get("digest") == "sha256:" + sha, "GitHub 附件摘要与指定的发布 SHA-256 不符")
    append_summary(f"| 标签对应的提交 | [{tag}]({page}) → [`{commit}`](https://github.com/{REPO}/commit/{commit}) |")
    print(f"Release {tag} → {commit}，附件 {asset['id']} 通过", flush=True)

    homepage = api("")["homepage"]
    require(homepage == WEB + "/latest", "About Website 未指向固定的 Latest 入口")
    landing = get(homepage, "-o", os.devnull, "-w", "%{http_code} %{url_effective}").decode()
    require(landing == "200 " + page, f"Latest 未落到指定 Release：{landing}")
    append_summary(f"| Latest 跳转 | [Latest]({homepage}) → [{tag}]({page})（HTTP 200） |")
    print("About Latest → " + page + " (200)", flush=True)

    with tempfile.TemporaryDirectory(prefix="jobtarget-download-") as directory:
        local = Path(directory) / asset_name
        get(zip_url, "-o", str(local))
        require(local.stat().st_size == asset["size"] > 0, "下载大小与附件记录不符")
        digest = hashlib.sha256()
        with local.open("rb") as f:
            for block in iter(lambda: f.read(1024 * 1024), b""):
                digest.update(block)
        actual_sha = digest.hexdigest()
        require(actual_sha == sha, "实际下载的 ZIP 与指定的发布 SHA-256 不符")
    append_summary(f"| ZIP SHA-256 | `{actual_sha}`（{asset['size']:,} 字节） |")
    print(f"{asset_name} · {asset['size']} bytes · SHA-256 {sha}")


def verify_summary(path, tag, commit, sha):
    lines = Path(path).read_text(encoding="utf-8").splitlines()
    page = f"{WEB}/tag/{tag}"
    asset = f"JobTarget-{tag[1:]}-macos-arm64.zip"
    expected = {
        "README 下载入口": [f"[{asset}]({WEB}/download/{tag}/{asset})", f"[首次打开说明]({page})"],
        "标签对应的提交": [f"[{tag}]({page})", f"[`{commit}`](https://github.com/{REPO}/commit/{commit})"],
        "Latest 跳转": [f"[Latest]({WEB}/latest)", f"[{tag}]({page})", "HTTP 200"],
        "ZIP SHA-256": [f"`{sha}`"],
    }
    for label, values in expected.items():
        rows = [line for line in lines if line.startswith(f"| {label} |") and line.endswith("|")]
        require(len(rows) == 1 and all(value in rows[0] for value in values),
                f"运行摘要缺少或写错了「{label}」")
    print("已回读本步骤的运行摘要文件，四项结果完整。")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("tag", help="expected latest release, e.g. v0.1.0")
    parser.add_argument("--commit", required=True, help="full Git SHA of the source used for release")
    parser.add_argument("--sha256", required=True, help="SHA-256 of the exact ZIP chosen for upload")
    parser.add_argument("--require-summary", action="store_true", help="require and verify the GitHub step summary")
    args = parser.parse_args()
    require(re.fullmatch(r"v[0-9]+\.[0-9]+\.[0-9]+", args.tag), "请指定正式版本号，例如 v0.1.0")
    require(re.fullmatch(r"[0-9a-fA-F]{40}", args.commit), "请提供完整的 40 位源码提交 SHA")
    require(re.fullmatch(r"[0-9a-fA-F]{64}", args.sha256), "请提供 64 位发布 ZIP SHA-256")
    summary_path = os.environ.get("GITHUB_STEP_SUMMARY")
    if args.require_summary:
        require(summary_path, "缺少 GITHUB_STEP_SUMMARY，无法发布运行摘要")
    commit, sha = args.commit.lower(), args.sha256.lower()
    check_release(args.tag, commit, sha)
    if args.require_summary:
        verify_summary(summary_path, args.tag, commit, sha)


if __name__ == "__main__":
    try:
        main()
    except (ValueError, KeyError, OSError, subprocess.CalledProcessError) as error:
        sys.exit(f"发布入口验收失败：{error}")
