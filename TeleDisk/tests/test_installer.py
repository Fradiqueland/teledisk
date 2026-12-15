"""Run with python -B tests/test_installer.py on Windows. No installation or registry writes."""
from pathlib import Path
import hashlib
import os
import subprocess
import sys
import tempfile
import unittest
import zipfile

BASE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BASE / "build"))
from installer import inventory, make_installer, legacy_resources


class InstallerTests(unittest.TestCase):
    def setUp(self):
        work = tempfile.TemporaryDirectory(prefix="td-setup-test-")
        self.addCleanup(work.cleanup)
        self.tmp = Path(work.name)
        self.zip = self.tmp / "portable.zip"

    def fixture(self, extra=None):
        with zipfile.ZipFile(self.zip, "w", zipfile.ZIP_DEFLATED) as z:
            z.writestr("TeleDisk.exe", b"simulation-only")
            z.writestr("resources/app.asar", b"archive")
            z.writestr("resources/portable.flag", b"portable")
            z.writestr("resources/languages/portugues.txt", b"mock")
            z.writestr("resources/app.asar.unpacked/node_modules/utf-8-validate/prebuilds/darwin-x64+arm64/node.napi.node", b"deep")
            if extra:
                z.writestr(extra, b"invalid")
        if extra == "folder\\data":
            # Windows ZipFile converts backslashes to forward slashes when authoring.
            self.zip.write_bytes(self.zip.read_bytes().replace(b"folder/data", b"folder\\data"))

    def test_previous_release_has_an_embedded_inventory(self):
        import json
        version = json.loads((BASE / "package.json").read_text(encoding="utf-8"))["version"]
        major, minor, patch = map(int, version.split("."))
        if patch:
            expected = f"legacy-{major}.{minor}.{patch - 1}.sha256"
            self.assertIn(expected, [arg.split(",")[-1] for arg in legacy_resources()])

    def test_paths_personal_and_reserved(self):
        for name in ("../other", "resources/../other", "C:/data", "folder\\data", "x:ads", "aux",
                     "aux .txt", "LPT².txt", "conout$", "CONIN$.sys", "TeleDisk.exe/data", "resources",
                     "Uninstall.exe/child", ".teledisk-1/hidden",
                     "NUL.err", "x ", ".teledisk-1", "Uninstall.exe", "TeleDisk-data/doc",
                     "dir/profiles.json", "src/chave-api.dat", "teledisk.exe"):
            with self.subTest(name=name):
                self.fixture(name)
                with self.assertRaises(ValueError):
                    inventory(self.zip)

    def test_missing_files(self):
        with zipfile.ZipFile(self.zip, "w") as z:
            z.writestr("other", b"not an app")
        with self.assertRaises(ValueError):
            inventory(self.zip)

    @unittest.skipUnless(os.name == "nt", "Windows .NET Framework required")
    def test_validate_and_extract_without_installation(self):
        self.fixture()
        setup = self.tmp / "Setup.exe"
        make_installer(self.zip, setup)
        env = dict(os.environ, TMP=str(self.tmp), TEMP=str(self.tmp))
        before = set(self.tmp.iterdir())
        subprocess.run([str(setup), "--verify-extract"], timeout=40, env=env, check=True)
        self.assertEqual(before, set(self.tmp.iterdir()))
        data = setup.read_bytes()
        checksum = hashlib.sha256(b"simulation-only").hexdigest().encode("ascii")
        self.assertIn(checksum,data)
        broken = self.tmp / "invalid.exe"
        broken.write_bytes(data.replace(checksum, b"0" * 64))
        self.assertEqual(subprocess.run([str(broken), "--verify-extract"], timeout=40, env=env).returncode,1)
        self.assertFalse(any(self.tmp.glob(".td-*")))

    @unittest.skipUnless(os.name == "nt", "Windows .NET Framework required")
    def test_atomic_exchange_and_cleanup(self):
        csc = Path(os.environ.get("SystemRoot", r"C:\Windows")) / "Microsoft.NET" / "Framework64" / "v4.0.30319" / "csc.exe"
        harness = self.tmp / "checks.exe"
        subprocess.run([str(csc), "/nologo", "/codepage:65001", "/target:exe", "/main:SetupChecks", *legacy_resources(),
                        "/r:System.IO.Compression.dll", "/r:System.Windows.Forms.dll", "/r:System.Drawing.dll", "/r:System.Runtime.Serialization.dll",
                        "/out:" + str(harness), str(BASE / "build" / "InstallProgress.cs"), str(BASE / "build" / "Dependencies.cs"), str(BASE / "build" / "Setup.cs"),
                        str(BASE / "tests" / "SetupChecks.cs")], timeout=40, check=True)
        subprocess.run([str(harness)], timeout=30, check=True)


if __name__ == "__main__":
    unittest.main()
