"""Offline regression tests for the release workflow's required step summary."""
import importlib
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

verify_release = importlib.import_module("verify-release")

TAG = "v1.2.3"
COMMIT = "0123456789abcdef" * 2 + "01234567"
SHA256 = "abcdef0123456789" * 4
REPO = "https://github.com/agentlinker/JobTarget"
PAGE = f"{REPO}/releases/tag/{TAG}"
ASSET = "JobTarget-1.2.3-macos-arm64.zip"
DOWNLOAD = f"{REPO}/releases/download/{TAG}/{ASSET}"

SUMMARY = f"""### {TAG} 发布后核对

| 已通过的核对项 | 结果 |
| --- | --- |
| README 下载入口 | [{ASSET}]({DOWNLOAD}) · [首次打开说明]({PAGE}) |
| 标签对应的提交 | [{TAG}]({PAGE}) → [`{COMMIT}`]({REPO}/commit/{COMMIT}) |
| Latest 跳转 | [Latest]({REPO}/releases/latest) → [{TAG}]({PAGE})（HTTP 200） |
| ZIP SHA-256 | `{SHA256}`（123 字节） |
"""


class RequiredSummaryTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.path = Path(directory.name) / "summary.md"
        args = ["verify-release.py", "--require-summary", TAG, "--commit", COMMIT, "--sha256", SHA256]
        argv = patch.object(sys, "argv", args)
        argv.start()
        self.addCleanup(argv.stop)
        env = patch.dict(os.environ, {"GITHUB_STEP_SUMMARY": str(self.path)})
        env.start()
        self.addCleanup(env.stop)
        # Only replace the live GitHub checks. main() still reads the real file.
        network = patch.object(verify_release, "check_release")
        self.check_release = network.start()
        self.addCleanup(network.stop)

    def test_complete_summary_passes(self):
        self.path.write_text(SUMMARY, encoding="utf-8")
        verify_release.main()
        self.check_release.assert_called_once_with(TAG, COMMIT, SHA256)

    def test_each_missing_row_fails(self):
        for label in ("README 下载入口", "标签对应的提交", "Latest 跳转", "ZIP SHA-256"):
            with self.subTest(missing=label):
                lines = [line for line in SUMMARY.splitlines() if not line.startswith(f"| {label} |")]
                self.path.write_text("\n".join(lines), encoding="utf-8")
                with self.assertRaisesRegex(ValueError, f"「{label}」"):
                    verify_release.main()

    def test_wrong_download_link_fails(self):
        self.path.write_text(SUMMARY.replace(DOWNLOAD, f"{PAGE}/{ASSET}"), encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "「README 下载入口」"):
            verify_release.main()

    def test_truncated_sha256_fails(self):
        self.path.write_text(SUMMARY.replace(SHA256, SHA256[:-1]), encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "「ZIP SHA-256」"):
            verify_release.main()

    def test_missing_summary_environment_fails_before_release_check(self):
        del os.environ["GITHUB_STEP_SUMMARY"]
        with self.assertRaisesRegex(ValueError, "缺少 GITHUB_STEP_SUMMARY"):
            verify_release.main()
        self.check_release.assert_not_called()


if __name__ == "__main__":
    unittest.main()
