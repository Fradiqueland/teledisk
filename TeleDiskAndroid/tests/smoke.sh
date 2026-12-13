#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
app=net.antoniofradique.teledisk
version=$(sed -n 's/.*android:versionName="\([^"]*\)".*/\1/p' AndroidManifest.xml)
adb install out/TeleDisk-$version.apk
adb shell am start -W -n "$app/.MainActivity"
dump() {
  for attempt in {1..5}; do
    adb shell rm -f /sdcard/teledisk.xml
    if adb shell uiautomator dump /sdcard/teledisk.xml >/dev/null &&
       adb exec-out cat /sdcard/teledisk.xml >out/next.xml &&
       grep -q '</hierarchy>' out/next.xml; then
      mv out/next.xml out/ui.xml
      return 0
    fi
    sleep 1
  done
  return 1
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
for attempt in {1..5}; do
  sleep 1
  dump
  if grep -q 'AntonioFradique.net' out/ui.xml; then break; fi
done
grep -q 'AntonioFradique.net' out/ui.xml
grep -q 'Instagram' out/ui.xml
grep -q 'Other versions' out/ui.xml
grep -q 'Check for updates' out/ui.xml
