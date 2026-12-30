#!/usr/bin/env bash
set -euo pipefail
pkg=net.antoniofradique.teledisk
adb install previous.apk
adb shell am start -W -n "$pkg/.MainActivity"
adb shell dumpsys package "$pkg" > /tmp/old-install-info
adb install -r signed/TeleDisk.apk
adb shell dumpsys package "$pkg" > /tmp/new-install-info
grep -F "versionName=$(jq -r .version build.json)" /tmp/new-install-info
grep -F "versionCode=$(jq -r .code build.json) " /tmp/new-install-info
grep -q 'firstInstallTime=' /tmp/old-install-info
diff <(grep 'firstInstallTime=' /tmp/old-install-info) <(grep 'firstInstallTime=' /tmp/new-install-info)
adb shell am start -W -n "$pkg/.MainActivity"
for attempt in {1..15}; do
  sleep 2
  adb shell uiautomator dump /sdcard/upgrade.xml || continue
  adb exec-out cat /sdcard/upgrade.xml > /tmp/ui.xml
  if grep -Fq 'Check for updates' /tmp/ui.xml && grep -Fq 'API ID' /tmp/ui.xml; then
    echo 'Verified upgrade in place, the login view and update control'
    exit 0
  fi
done
cat /tmp/ui.xml
exit 1
