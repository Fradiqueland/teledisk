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
adb shell am instrument -w net.antoniofradique.teledisk.checks/net.antoniofradique.teledisk.DeviceChecks | tee "$tmp/result"
grep -q NATIVE_CHECKS_OK "$tmp/result"
