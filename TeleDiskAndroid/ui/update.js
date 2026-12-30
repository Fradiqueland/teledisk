const releases = 'https://github.com/Fradiqueland/teledisk/releases'
export const apkUrl = releases + '/download/android-latest/TeleDisk.apk'

// Only report the version that the permanent APK link actually serves.
// The mirror workflow publishes the version and checksum after replacing the file.
export function stableVersion(release) {
  const match = /\[([0-9]+\.[0-9]+\.[0-9]+)\]\(https:\/\/github\.com\/Fradiqueland\/teledisk\/releases\/tag\/android-v\1\)/.exec(release?.body)
  const apk = release?.assets?.find(a => a.name === 'TeleDisk.apk')
  if (!match || release.tag_name !== 'android-latest' || release.draft !== false ||
      release.prerelease !== false || apk?.state !== 'uploaded' || apk.browser_download_url !== apkUrl ||
      !/^sha256:[a-f0-9]{64}$/.test(apk.digest) || !release.body.includes(apk.digest.slice(7))) {
    throw Error('update')
  }
  return match[1]
}

export function newer(latest, installed) {
  const parts = v => {
    if (!/^\d{1,9}\.\d{1,9}\.\d{1,9}$/.test(v)) throw Error('update')
    return v.split('.').map(Number)
  }
  const a = parts(latest), b = parts(installed)
  for (let i=0; i<3; i++) if (a[i] !== b[i]) return a[i] > b[i]
  return false
}

// Older mirrors lack a build marker. They cannot offer an in-place revision.
export function readChannel(release) {
  const version=stableVersion(release)
  const digest=release.assets.find(a=>a.name==='TeleDisk.apk').digest.slice(7)
  const markers=release.body.split('<!-- teledisk-android')
  if(markers.length===1)return {version,digest}
  const m=/^ code=([1-9]\d{0,9}) revision=(0|[1-9]\d{0,9}) -->/.exec(markers[1])
  if(markers.length!==2||!m||+m[1]>2100000000||+m[2]>=+m[1])throw Error('update')
  return {version,digest,code:+m[1],revision:+m[2]}
}

export function isUpgrade(next,own) {
  if(!next.code||next.code<=own.code)return false
  if(newer(next.version,own.version))return true
  return next.version===own.version && next.revision>own.revision &&
    next.code-next.revision===own.code-own.revision
}
