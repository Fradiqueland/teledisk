set -eu
pkg=net.antoniofradique.teledisk
adb install packages/TeleDisk-0.6.0.apk
adb shell am start -W -n "$pkg/.MainActivity"
adb shell dumpsys package "$pkg" > /tmp/old-install-info
grep -F 'versionName=0.6.0' /tmp/old-install-info
adb install -r packages/TeleDisk-0.7.0.apk
adb shell dumpsys package "$pkg" > /tmp/new-install-info
grep -F 'versionName=0.7.0' /tmp/new-install-info
grep -F 'versionCode=11 ' /tmp/new-install-info
diff <(grep 'firstInstallTime=' /tmp/old-install-info) <(grep 'firstInstallTime=' /tmp/new-install-info)
adb shell am start -W -n "$pkg/.MainActivity"
for attempt in {1..12}; do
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
