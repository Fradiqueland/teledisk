# Android component revisions

A daily GitHub Actions job builds in a temporary checkout. It requires the released app and shared Web sources to match the Android release tag. The npm lock is refreshed with lifecycle scripts disabled. The job bundles the actual imports and compares the inventory inside the public APK, including fonts, WASM and WorkManager. The published Web app stays unchanged.

An unchanged inventory produces no APK. A change runs browser, release, emulator and native tests in a read-only job. A separate job attests the exact APK, source revision, dependency inputs and predecessor digest. The temporary branch `build/android-unsigned` is a signing input only. Users should always install the [signed stable APK](https://github.com/Fradiqueland/teledisk/releases/download/android-latest/TeleDisk.apk).

## Maintainer signing station

Keep a reviewed, private installation of `sign.ps1` and `verify.cjs` on the signing computer. Never run a script from the incoming build. The local verifier uses the pinned desktop Sigstore root and npm lock with lifecycle scripts disabled. It checks GitHub's identity, workflow, repository ID, branch, runner, source commit, reviewed trees and artifact hashes. Private key material stays under the signing account's Windows protection. The local Git working directory must be dedicated to the signer.

- Pin the reviewed build inputs in `baseline.txt` and the trusted publishing workflow commit in `publisher.txt`. Review changes to these pins and to the version and code bounds for each new base release.
- Run with `-VerifyOnly` to validate an input. Only an explicit `-BaseRelease` invocation can submit the first build for a new app version. A base release requires a draft on GitHub and manual publication after testing.
- Run without flags to submit a component revision. A scheduled invocation needs an online signing computer and the signing user's session. If the machine is offline the candidate waits. Confirm failures under **Actions** before retrying. Never replace the key to resolve a failure.

Revisions keep the same version name and increment the Android version code once per published update. Choose the next base code above the last public build. The signed branch triggers certificate verification and a real upgrade over the public APK on an emulator. It must preserve the first installation timestamp and open the login screen with the update control. Successful revisions are attached as `TeleDisk-X.Y.Z-rN.apk` to the existing release. The mirror verifies the new asset, stages it, and switches the permanent URL and checksum. The original base APK remains available.
