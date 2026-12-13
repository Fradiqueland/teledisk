"""Build the Windows installer using the local .NET Framework C# compiler."""
from pathlib import Path
import hashlib
import os
import re
import stat
import subprocess
import tempfile
import zipfile


HERE = Path(__file__).resolve().parent
RESERVED = re.compile(r"^(?:con|prn|aux|nul|conin\$|conout\$|(?:com|lpt)[1-9¹²³]) *(?:\.|$)", re.I)


def digest(stream):
    sha = hashlib.sha256()
    for part in iter(lambda: stream.read(1024 * 1024), b""):
        sha.update(part)
    return sha.hexdigest()


def inventory(archive):
    """Never package user data or reserved installer files even in a dirty build."""
    entries = {}
    seen = set()
    folders = set()
    with zipfile.ZipFile(archive) as z:
        for item in z.infolist():
            name = item.orig_filename
            parts = name.split("/")
            lower = name.casefold()
            ancestors = {"/".join(parts[:i]).casefold() for i in range(1, len(parts))}
            if (any(not p or p in (".", "..") or p.endswith((" ", ".")) or
                    RESERVED.search(p) or re.search(r'[\\:\x00-\x1f<>"|?*]', p)
                    for p in parts) or lower in seen or lower in folders or ancestors.intersection(seen) or
                    parts[0].casefold() in {"uninstall.exe", ".teledisk-1"} or
                    any(p.casefold() in {"teledisk-data", "profiles.json", "chave-api.dat"}
                        for p in parts) or stat.S_ISLNK(item.external_attr >> 16)):
                raise ValueError("Entrada inválida no instalador: " + name)
            seen.add(lower)
            folders.update(ancestors)
            with z.open(item) as stream:
                entries[name] = digest(stream)
        if not {"TeleDisk.exe", "resources/app.asar", "resources/portable.flag"} <= entries.keys():
            raise ValueError("A distribuição portátil está incompleta.")
    return "".join(value + "  " + name + "\n" for name, value in sorted(entries.items()))


def make_installer(portable, output):
    """Use output's own volume for the final atomic replacement, never the source tree."""
    portable, output = Path(portable).resolve(), Path(output).resolve()
    compiler = Path(os.environ.get("SystemRoot", r"C:\Windows")) / "Microsoft.NET" / "Framework64" / "v4.0.30319" / "csc.exe"
    flags = [str(compiler), "/nologo", "/target:winexe", "/platform:x64", "/optimize+",
             "/codepage:65001", "/win32icon:" + str(HERE.parent / "assets" / "icon.ico"),
             "/r:System.IO.Compression.dll", "/r:System.IO.Compression.FileSystem.dll",
             "/r:System.Windows.Forms.dll", "/r:System.Drawing.dll", "/r:System.Runtime.Serialization.dll", "/r:Microsoft.CSharp.dll"]
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="td-build-", dir=output.parent) as td:
        tmp = Path(td)
        manifest = tmp / "files.sha256"
        manifest.write_bytes(inventory(portable).encode("utf-8"))
        helper, setup = tmp / "Uninstall.exe", tmp / "Setup.exe"
        common = flags + ["/resource:" + str(manifest) + ",files.sha256"]
        subprocess.run(common + ["/define:UNINSTALL", "/out:" + str(helper),
                                 str(HERE / "Setup.cs")], check=True)
        if helper.stat().st_size > 1024 * 1024:
            raise ValueError("O desinstalador excede 1 MiB.")
        helper_hash = tmp / "helper.sha256"
        helper_hash.write_bytes(hashlib.sha256(helper.read_bytes()).hexdigest().encode("ascii"))
        subprocess.run(common + ["/out:" + str(setup),
                                 "/resource:" + str(helper) + ",Uninstall.exe",
                                 "/resource:" + str(helper_hash) + ",helper.sha256",
                                 "/resource:" + str(HERE / "legacy-1.0.sha256") + ",legacy.sha256",
                                 "/resource:" + str(HERE / "legacy-1.1.sha256") + ",previous.sha256",
                                 "/resource:" + str(HERE / "legacy-1.2.sha256") + ",v120.sha256",
                                 "/resource:" + str(HERE / "legacy-1.2.1.sha256") + ",v121.sha256",
                                 "/resource:" + str(HERE / "legacy-1.2.2.sha256") + ",v122.sha256",
                                 "/resource:" + str(HERE / "legacy-1.3.0.sha256") + ",v130.sha256",
                                 "/resource:" + str(HERE / "legacy-1.3.1.sha256") + ",v131.sha256",
                                 "/resource:" + str(HERE / "legacy-1.3.2.sha256") + ",v132.sha256",
                                 "/resource:" + str(HERE / "legacy-1.3.3.sha256") + ",v133.sha256",
                                 "/resource:" + str(HERE / "legacy-1.3.4.sha256") + ",v134.sha256",
                                 "/resource:" + str(HERE / "legacy-1.4.0.sha256") + ",v140.sha256",
                                 "/resource:" + str(HERE / "legacy-1.4.1.sha256") + ",v141.sha256",
                                 "/resource:" + str(portable) + ",TeleDisk.zip",
                                 str(HERE / "InstallProgress.cs"), str(HERE / "Dependencies.cs"),
                                 str(HERE / "Setup.cs")], check=True)
        subprocess.run([str(setup), "--verify"], check=True, timeout=240)
        setup.replace(output)
        print("TeleDisk installer verified, uninstaller bytes:", helper.stat().st_size, flush=True)
