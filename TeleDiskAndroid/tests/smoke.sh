#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
app=net.antoniofradique.teledisk
adb install out/TeleDisk-0.1.0.apk
adb shell am start -W -n "$app/.MainActivity"
dump() {
  adb shell uiautomator dump /sdcard/teledisk.xml >/dev/null
  adb exec-out cat /sdcard/teledisk.xml >out/ui.xml
}
trap 'cat out/ui.xml || true; adb logcat -d -s AndroidRuntime:E chromium:E' ERR
for i in {1..10}; do
  dump
  if grep -q 'API ID' out/ui.xml; then break; fi
  sleep 2
done
grep -q 'API ID' out/ui.xml
python3 - <<'PY'
import re, subprocess, xml.etree.ElementTree as ET
for n in ET.parse("out/ui.xml").iter("node"):
    if "About & links" in (n.get("text","")+n.get("content-desc","")) and n.get("clickable")=="true":
        x,y,u,v=map(int,re.findall(r'\d+',n.get("bounds")))
        subprocess.run(["adb","shell","input","tap",str((x+u)//2),str((y+v)//2)],check=True)
        break
else: raise RuntimeError("Author button missing")
PY
sleep 1
dump
grep -q 'AntonioFradique.net' out/ui.xml
grep -q 'Instagram' out/ui.xml
grep -q 'Other versions' out/ui.xml
