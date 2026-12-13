#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
: "${ANDROID_HOME:?Set ANDROID_HOME to your Android SDK}"
export PATH="$ANDROID_HOME/build-tools/36.0.0:$PATH"
mkdir -p out
node bundle.mjs out/bundled
if ! command -v gradle >/dev/null || ! gradle -v | grep -q '^Gradle 8[.]11[.]1$'; then
  dist=out/gradle-8.11.1
  if [[ ! -x "$dist/bin/gradle" ]];then
    curl -fsSL --retry 3 https://services.gradle.org/distributions/gradle-8.11.1-bin.zip -o out/gradle.zip
    echo 'f397b287023acdba1e9f6fc5ea72d22dd63669d59ed4a289a29b1a76eee151c6  out/gradle.zip' | sha256sum -c
    unzip -qo out/gradle.zip -d out
  fi
  export PATH="$PWD/$dist/bin:$PATH"
fi
gradle assembleRelease
unsigned=build/outputs/apk/release/TeleDiskAndroid-release-unsigned.apk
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
apksigner sign --ks "$key" --ks-pass "$pass" --out "$apk" "$unsigned"
apksigner verify --verbose "$apk"
sha256sum "$apk"
