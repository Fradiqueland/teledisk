#!/usr/bin/env bash
# Requires the development build installed by smoke.sh on an emulator.
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="$ANDROID_HOME/build-tools/36.0.0:$PATH"
jar="$ANDROID_HOME/platforms/android-36/android.jar"
tmp=$(mktemp -d out/checks.XXXXXXXX)
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/target" "$tmp/checks" "$tmp/dex"
cat > "$tmp/AndroidManifest.xml" <<'XML'
<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="net.antoniofradique.teledisk.checks">
    <uses-sdk android:minSdkVersion="29" android:targetSdkVersion="36"/>
    <application/>
    <instrumentation android:name="net.antoniofradique.teledisk.DeviceChecks"
        android:targetPackage="net.antoniofradique.teledisk"/>
</manifest>
XML
cp -R build/intermediates/javac/release/compileReleaseJavaWithJavac/classes/. "$tmp/target/"
javac --release 11 -cp "$jar:$tmp/target" -d "$tmp/checks" tests/DeviceChecks.java
d8 --lib "$jar" --classpath "$tmp/target" --min-api 29 --output "$tmp/dex" $(find "$tmp/checks" -name '*.class')
aapt2 link -I "$jar" --manifest "$tmp/AndroidManifest.xml" -o "$tmp/base.apk"
(cd "$tmp/dex" && zip -q ../base.apk classes.dex)
zipalign -f -p 4 "$tmp/base.apk" "$tmp/checks.apk"
apksigner sign --ks out/development.jks --ks-pass pass:android "$tmp/checks.apk"
if [[ "${1:-}" == --compile-only ]];then exit 0;fi
# Replace only the Telegram transport in a development-only fixture, never the release.
node tests/device.mjs "$tmp"
cp build/outputs/apk/release/TeleDiskAndroid-release-unsigned.apk "$tmp/fixture.apk"
(cd "$tmp" && zip -q fixture.apk assets/client.js)
zipalign -f -p 4 "$tmp/fixture.apk" "$tmp/offline.apk"
apksigner sign --ks out/development.jks --ks-pass pass:android "$tmp/offline.apk"
adb install -r "$tmp/offline.apk"
adb shell pm grant net.antoniofradique.teledisk android.permission.POST_NOTIFICATIONS
adb install -r "$tmp/checks.apk"
checkClass=net.antoniofradique.teledisk.checks/net.antoniofradique.teledisk.DeviceChecks
phase=none
if [[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_ENVIRONMENT:-}" == github-hosted && "$(adb shell getprop ro.kernel.qemu | tr -d '\r')" == 1 ]]; then
  phase=prepare
fi
adb shell am instrument -w -e bootTest "$phase" "$checkClass" | tee "$tmp/result"
grep -q NATIVE_CHECKS_OK "$tmp/result" || { adb logcat -d -s WM-SystemJobScheduler WM-WorkerWrapper AndroidRuntime:E; exit 1; }
if [[ "$phase" == prepare ]]; then
  # Ending instrumentation force-stops its target. Reopen normally once
  # before reboot so Android can deliver the real BOOT_COMPLETED broadcast.
  app=net.antoniofradique.teledisk
  adb shell am start -W -n "$app/.MainActivity"
  adb shell input keyevent KEYCODE_HOME
  job="$app/androidx.work.impl.background.systemjob.SystemJobService"
  for i in {1..30}; do
    adb shell dumpsys jobscheduler > "$tmp/before"
    if grep -F "$job" "$tmp/before"; then break; fi
    sleep 1
  done
  adb shell dumpsys package "$app" | grep -E 'stopped=|enabledComponents|RescheduleReceiver|User 0:' || true
  grep -i teledisk "$tmp/before" | head -15 || true
  grep -qF "$job" "$tmp/before"
  # PackageManager batches writes of enabled components. Rebooting immediately
  # after instrumentation can lose WorkManager's receiver on a slow emulator.
  sleep 15
  adb shell sync
  before=$(adb shell settings get global boot_count)
  echo "Rebooting disposable emulator"
  adb reboot
  timeout 120 adb wait-for-device
  for i in {1..120}; do
    if [[ "$(adb shell getprop sys.boot_completed | tr -d '\r')" == 1 && "$(adb shell settings get global boot_count)" != "$before" ]]; then break; fi
    sleep 1
  done
  test "$(adb shell settings get global boot_count)" != "$before"
  adb shell wm dismiss-keyguard
  adb shell dumpsys package "$app" | grep -E 'stopped=|enabledComponents|RescheduleReceiver|User 0:' || true
  # Verify that WorkManager rescheduled the job before instrumentation starts.
  for i in {1..100}; do
    adb shell dumpsys jobscheduler > "$tmp/jobs"
    if grep -F "$job" "$tmp/jobs"; then break; fi
    sleep 1
  done
  grep -qF "$job" "$tmp/jobs" || {
    grep -i teledisk "$tmp/jobs" || true
    adb logcat -d -b all | grep -i teledisk | tail -50 || true
    adb shell dumpsys activity broadcasts | grep -i teledisk | head -25 || true
  }
  adb shell am instrument -w -e bootTest restore "$checkClass" | tee "$tmp/boot"
  grep -q BOOT_KEYS_OK "$tmp/boot"
  grep -qF "$job" "$tmp/jobs"
fi
