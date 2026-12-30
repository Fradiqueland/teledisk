# Desktop component maintenance

The daily **Desktop component revisions** workflow runs at 06:17 UTC. It can also be started manually on main. A revision never creates an application release or moves a Git tag. A newly installed copy can update from the original ZIPs using the same in-app button.

1. The build job checks that the application tree matches the published tag. It resolves stable Electron, rclone, WinFsp and direct npm releases, then refreshes indirect production packages within their parents' supported ranges. It compares with the last signed component inventory, skips identical candidates and stops on a downgrade.
2. On change, an isolated Windows runner checks package integrity, tests the candidate including the Windows update handover, and builds the runtime for all five editions. The Windows rclone patch requires a matching upstream source file. A change to that file needs review. The previous working revision stays available if any check fails.
3. A separate job constructs the component index and attests its digest with GitHub Actions and Sigstore. The application checks the embedded public trust root, certificate identity, issuer, repository, branch, signed subject, target, application version and revision before accepting the package. The offline release key remains on the maintainer's computer.
4. The workflow uploads versioned assets to the existing desktop-latest download area and verifies their digests before switching the signed index. Installed copies can skip revisions. Prior inventories travel in the signed history. Two previous bundles are retained for downloads in progress.

The installed app checks at startup and every 24 hours while running if enabled. A newer app release takes precedence. Selecting **Update** downloads a complete runtime bundle. Transfer shutdown, staged replacement and rollback on exchange failure use the same path as application updates. The Windows driver has a separate permission prompt. System FUSE packages remain under OS management.

## Maintenance boundaries

Check failing runs before changing version or integrity constraints. Review major dependency or native ABI changes, Windows driver publisher changes and trust-root rotations. When preparing a new application release, import the latest verified component history alongside the base release inventories, and reset the revision to zero. The signed channel is scoped to the released app version.
