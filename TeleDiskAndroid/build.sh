#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
: "${ANDROID_HOME:?Set ANDROID_HOME to your Android SDK}"
export PATH="$ANDROID_HOME/build-tools/36.0.0:$PATH"
jar="$ANDROID_HOME/platforms/android-36/android.jar"
mkdir -p out
temp=$(mktemp -d out/tmp.XXXXXXXX)
trap 'rm -rf "$temp"' EXIT
node bundle.mjs "$temp/assets"
mkdir "$temp/classes" "$temp/dex"
javac --release 11 -cp "$jar" -d "$temp/classes" src/*.java
d8 --lib "$jar" --min-api 29 --output "$temp/dex" $(find "$temp/classes" -name '*.class')
aapt2 compile --dir res -o "$temp/res.zip"
aapt2 link -I "$jar" --manifest AndroidManifest.xml -A "$temp/assets" -o "$temp/base.apk" "$temp/res.zip"
(cd "$temp/dex" && zip -q ../base.apk classes.dex)
zipalign -f -p 4 "$temp/base.apk" "$temp/aligned.apk"
version=$(sed -n 's/.*android:versionName="\([^"]*\)".*/\1/p' AndroidManifest.xml)
apk=out/TeleDisk-$version.apk
if [[ -n "${TD_ANDROID_KEYSTORE:-}" ]]; then
  : "${TD_ANDROID_PASSWORD_FILE:?Supply the path to the signing password file}"
  key="$TD_ANDROID_KEYSTORE"
  pass="file:$TD_ANDROID_PASSWORD_FILE"
else
  key=out/development.jks
  pass=pass:android
  if [[ ! -f "$key" ]]; then
    umask 077
    keytool -genkeypair -keystore "$key" -storepass android -keypass android -alias development \
      -keyalg RSA -keysize 3072 -validity 3650 -dname "CN=TeleDisk Android Development"
  fi
fi
apksigner sign --ks "$key" --ks-pass "$pass" --out "$apk" "$temp/aligned.apk"
apksigner verify --verbose "$apk"
sha256sum "$apk"
