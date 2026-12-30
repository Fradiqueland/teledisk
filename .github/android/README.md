# Android component revisions

[Download the stable APK](https://github.com/Fradiqueland/teledisk/releases/download/android-latest/TeleDisk.apk) · [Check the current revision and checksum](https://github.com/Fradiqueland/teledisk/releases/tag/android-latest)

## Daily release process

GitHub Actions handles the full dependency update process on hosted runners. The signing computer can stay offline. Android asks each user to confirm installation.

1. [Android component revisions](../workflows/android-components.yml) starts at 05:41 UTC daily. It checks the released Android and shared Web sources, resolves compatible dependencies in a temporary checkout and compares them with the public APK. An unchanged inventory skips signing. A changed inventory must pass browser, build, emulator, storage and reboot checks.
2. A separate job attests the unsigned APK, source revision, dependency inputs and predecessor digest. The staging branch `build/android-unsigned` carries these public files. It contains no signing credentials.
3. [Android cloud signing](../workflows/android-cloud.yml) runs after the upstream workflow succeeds on main. A read-only job verifies the GitHub identity, repository ID, workflow, exact run and attempt, source trees, file hashes, preceding public APK and sequential build numbers. A new component revision must keep the existing version name and increment both the revision and the Android version code by one.
4. An isolated job in the `android-signing` environment uses the original PKCS#12 key. This job has no repository write permission or source checkout. Only the signing step receives the two environment secrets, `TD_ANDROID_P12_B64` and `TD_ANDROID_PASS_B64`. It deletes temporary files on exit. The job checks the certificate fingerprint and compares every APK entry with the tested input. The private key stays out of Git, logs and artifacts.
5. [Verify and publish signed Android builds](../workflows/android-publish.yml) installs the public APK on an emulator and upgrades it in place. The installation timestamp, login view and update control must survive. After a final predecessor check, a separate publishing job attaches `TeleDisk-X.Y.Z-rN.apk` to the existing release. [The stable mirror](../workflows/android-latest.yml) stages and verifies the replacement before changing the permanent download. The original base APK remains available.

## Operations and recovery

- Run **Android component revisions** on main to check for updates immediately. This can publish a genuine revision. Check the subsequent **Android cloud signing** run for the upgrade and release results. On a failure, inspect **Actions** before retrying. Re-run the complete workflow to regenerate artifacts for the new attempt.
- Run **Android cloud signing** manually for a non-publishing rehearsal. It signs only the pinned public test input from `build/android-0.8.0-rehearsal` and checks installation over 0.7.0. Manual runs cannot publish. Run `python3 .github/android/test_prepare.py` for the offline policy tests.
- Restrict the signing environment to the branch `main`. Review changes to workflows, the verifier and the pinned dependency lock carefully. Anyone able to change trusted workflows on main may affect signing. Keep the original encrypted signing backup available for disaster recovery. The legacy Windows task should remain disabled during cloud operation.
- To pause automated signing, disable **Android cloud signing** and check for in-flight jobs. Avoid concurrent local signing. The legacy station requires a reviewed local copy of the verifier, a compatible publisher commit and the original key. Never generate a replacement key to fix an upgrade failure.
- The automatic path accepts only dependency revisions of the approved Android base. For a new base release, review the signing policy and the reviewed source commit, choose a version code above the last public build, and test the original signing identity and upgrade path again.
- GitHub may delay scheduled jobs. On public repositories GitHub automatically disables scheduled workflows after 60 days without repository activity. Check **Actions** if scheduled runs stop.
