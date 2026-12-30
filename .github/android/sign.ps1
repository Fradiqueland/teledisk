# Install a reviewed copy alongside verify.cjs, baseline.txt and publisher.txt.
# No private keys, decryption passwords or credentials are sent to Actions.
param([switch]$BaseRelease,[switch]$VerifyOnly)
$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
$env:GIT_TERMINAL_PROMPT='0'
$env:GCM_INTERACTIVE='never'
$repo='https://github.com/Fradiqueland/teledisk.git'
function RunGit {
    & git -c credential.helper= -c credential.helper=manager -c credential.interactive=false @args
    if($LASTEXITCODE){throw 'Git operation failed'}
}
function BuildInfo($path){
    $zip=[IO.Compression.ZipFile]::OpenRead((Resolve-Path $path))
    try {
        $entry=$zip.GetEntry('assets/build.json')
        if(!$entry -or $entry.Length -gt 1024){throw 'Missing build metadata'}
        $reader=[IO.StreamReader]::new($entry.Open())
        try {return ($reader.ReadToEnd() | ConvertFrom-Json)} finally {$reader.Dispose()}
    } finally {$zip.Dispose()}
}
Add-Type -AssemblyName System.IO.Compression.FileSystem
RunGit fetch -q --no-tags $repo '+refs/heads/build/android-unsigned:refs/remotes/origin/input' '+refs/heads/main:refs/remotes/origin/main'
$inputHash=RunGit rev-parse refs/remotes/origin/input
if(!$VerifyOnly -and (Test-Path done.txt) -and (Get-Content done.txt) -eq $inputHash){'Already submitted';exit 0}
& node verify.cjs
if($LASTEXITCODE){throw 'Invalid provenance'}
$publisher=(Get-Content publisher.txt).Trim()
if($publisher -notmatch '^[a-f0-9]{40}$'){throw 'Invalid publisher revision'}
$next=BuildInfo 'unsigned.apk'
if($next.version -ne '0.8.0' -or $next.revision -lt 0 -or $next.code -ne (12+$next.revision)){throw 'Invalid Android build'}
if($BaseRelease){
    if($next.revision -ne 0 -or (Get-Content previous.txt) -ne '9651b626d143cdd369eb7be641702458ff01d8e96841e50a1c9337726b7484d5'){throw 'Unexpected base'}
} elseif($next.revision -eq 0){'Base release requires manual review';exit 0}
& curl.exe -fsSL --proto '=https' --retry 2 --max-time 180 'https://github.com/Fradiqueland/teledisk/releases/download/android-latest/TeleDisk.apk' -o stable.apk
if($LASTEXITCODE){throw 'Stable channel unavailable'}
if((Get-FileHash stable.apk).Hash -ne (Get-Content previous.txt)){throw 'Superseded candidate'}
if(!$BaseRelease){
    $old=BuildInfo 'stable.apk'
    if($next.version -ne $old.version -or $next.revision -ne ($old.revision+1) -or $next.code -ne ($old.code+1)){throw 'Invalid revision'}
}
if($VerifyOnly){'Ready for signing';exit 0}
$key=Join-Path (Split-Path $PSScriptRoot) 'teledisk-0.1.0.p12'
$java=(Resolve-Path '..\tools\jdk-17.0.21.1+2-jre\bin\java.exe').Path
$jar=(Resolve-Path '..\tools\apksigner.jar').Path
Add-Type -AssemblyName System.Security
try {
    $secret=[Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes("$key.dpapi"),$null,'CurrentUser')
    $env:TD_SIGN=[Text.Encoding]::UTF8.GetString($secret).Trim()
    & $java -jar $jar sign --ks $key --ks-pass env:TD_SIGN --v4-signing-enabled false --out TeleDisk.apk unsigned.apk
    if($LASTEXITCODE){throw 'Signing failed'}
} finally {
    $env:TD_SIGN=$null
    if($secret){[Array]::Clear($secret,0,$secret.Length)}
}
$certs=& $java -jar $jar verify --print-certs TeleDisk.apk
if($LASTEXITCODE -or $certs -notcontains 'Signer #1 certificate SHA-256 digest: ec91a3723c1a46c096e9c162d7c2e1f5a1e58216b89034a65d7125a7f8d9b11b'){throw 'Unexpected signer'}
(Get-FileHash TeleDisk.apk).Hash
# Only explicit public artifacts and the pinned publisher tree enter this commit.
RunGit read-tree --reset $publisher
foreach($file in 'TeleDisk.apk','previous.txt','proof.json','channel.json'){
    $id=RunGit hash-object -w --no-filters $file
    RunGit update-index --add --cacheinfo "100644,$id,signed/$file"
}
$tree=RunGit write-tree
$ref='refs/heads/publish/android-signed'
$parents=@('-p',$publisher)
if((RunGit ls-remote --heads $repo $ref)){
    RunGit fetch -q --no-tags $repo $ref
    $parents+=@('-p',(RunGit rev-parse FETCH_HEAD))
}
$commit=RunGit -c user.name=TeleDisk -c user.email=teledisk@users.noreply.github.com commit-tree $tree @parents -m "Verify signed Android $($next.version) r$($next.revision)"
RunGit push $repo "$commit`:$ref"
Set-Content done.txt $inputHash -Encoding ascii
