"""Publish desktop ZIPs without changing the original assets or the Latest release."""
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import zipfile

TAG = 'desktop-latest'
# Versioned input suffix, permanent ZIP suffix, required archive member.
PLATFORMS = {
    'Windows installer (x64)': ('Setup.exe', 'Windows-Setup', None),
    'Windows portable (x64)': ('Windows-x64.zip', 'Windows-Portable', 'TeleDisk.exe'),
    'Linux (x64)': ('Linux-x64.zip', 'Linux-x64', 'Install-TeleDisk.sh'),
    'macOS (Apple Silicon)': ('macOS-Apple-Silicon.zip', 'macOS-Apple-Silicon', 'Install-TeleDisk.command'),
    'macOS (Intel)': ('macOS-Intel.zip', 'macOS-Intel', 'Install-TeleDisk.command'),
}


def gh(*args):
    return subprocess.check_output(['gh', *args], text=True)


def digest(path):
    with path.open('rb') as f:
        return 'sha256:' + hashlib.file_digest(f, 'sha256').hexdigest()


def select(releases):
    """Select the newest ready asset for each platform, even during partial uploads."""
    versions = {}
    for release in releases:
        tag = release['tag_name']
        if release['draft'] or release['prerelease'] or not re.fullmatch(r'v[0-9]+\.[0-9]+\.[0-9]+', tag):
            continue
        version = tuple(map(int, tag[1:].split('.')))
        for asset in release['assets']:
            if asset['state'] != 'uploaded' or not re.fullmatch('sha256:[0-9a-f]{64}', asset.get('digest') or ''):
                continue
            for platform, (suffix, _, _) in PLATFORMS.items():
                if asset['name'] == f'TeleDisk-{tag[1:]}-{suffix}' and (
                        platform not in versions or version > versions[platform][0]):
                    versions[platform] = (version, tag, asset)
    missing = PLATFORMS.keys() - versions.keys()
    if missing:
        raise ValueError(f'Missing published packages for {sorted(missing)}')
    return {k: (tag, asset) for k, (_, tag, asset) in versions.items()}


def package(source, target, required):
    if required:
        # Keep executable permissions, symbolic links and the original checksum.
        source.rename(target)
    else:
        with source.open('rb') as src, zipfile.ZipFile(target, 'w') as archive:
            if src.read(2) != b'MZ':
                raise ValueError('Invalid Windows installer')
            src.seek(0)
            # The installer already contains compressed data. Use a fixed timestamp.
            info = zipfile.ZipInfo(source.name)
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            with archive.open(info, 'w') as out:
                shutil.copyfileobj(src, out)
        required = source.name
    with zipfile.ZipFile(target) as archive:
        if required not in archive.namelist() or archive.testzip() is not None:
            raise ValueError(f'Invalid archive {target.name}')


def assets(release_id):
    return {a['name']: a for a in json.loads(gh('api', f'repos/{{owner}}/{{repo}}/releases/{release_id}/assets?per_page=100'))}


def update_asset(asset, method, *args):
    return gh('api', '-X', method, f"repos/{{owner}}/{{repo}}/releases/assets/{asset['id']}", *args)


def publish(release_id, path, checksum):
    # Upload and verify before retiring a working link. Keep a recoverable
    # copy until the replacement has been renamed successfully.
    name = path.name
    pending, backup = name + '.pending', name + '.previous'
    current = assets(release_id)
    if backup in current:
        if name in current:
            update_asset(current[backup], 'DELETE')
        else:
            update_asset(current[backup], 'PATCH', '-f', 'name=' + name)
            current[name] = current[backup]
    if pending in current:
        update_asset(current[pending], 'DELETE')
    if current.get(name, {}).get('digest') == checksum:
        return
    staged = path.with_name(pending)
    path.rename(staged)
    gh('release', 'upload', TAG, str(staged))
    new = assets(release_id)[pending]
    if new.get('digest') != checksum or new['state'] != 'uploaded':
        raise ValueError(f'Upload verification failed for {name}')
    if name in current:
        update_asset(current[name], 'PATCH', '-f', 'name=' + backup)
    try:
        update_asset(new, 'PATCH', '-f', 'name=' + name)
    except Exception:
        if name in current:
            update_asset(current[name], 'PATCH', '-f', 'name=' + name)
        raise
    if name in current:
        update_asset(current[name], 'DELETE')
    print('Published', name, checksum, flush=True)


def tutorial(folder, docs):
    """Keep tutorial updates independent of the desktop version number."""
    versions = {}
    for path in docs.glob('TeleDisk PDF tutorial *.pdf'):
        match = re.fullmatch(r'TeleDisk PDF tutorial ([0-9]+[.][0-9]+[.][0-9]+)[.]pdf', path.name)
        if match and not path.is_symlink():
            versions[tuple(map(int, match[1].split('.')))] = path
    if not versions:
        raise ValueError('Missing PDF tutorial')
    version = max(versions)
    source = versions[version]
    data = source.read_bytes()
    if not data.startswith(b'%PDF-') or b'%%EOF' not in data[-1024:]:
        raise ValueError('Invalid PDF tutorial')
    target = folder / 'TeleDisk-PDF-Tutorial.zip'
    with zipfile.ZipFile(target, 'w') as archive:
        info = zipfile.ZipInfo(source.name)
        info.create_system = 3
        info.external_attr = 0o100644 << 16
        archive.writestr(info, data, compress_type=zipfile.ZIP_DEFLATED)
    with zipfile.ZipFile(target) as archive:
        if archive.read(source.name) != data:
            raise ValueError('Tutorial ZIP verification failed')
    return target, '.'.join(map(str, version))


def signed_feed(releases, selected, folder, base):
    """Only serve a signed inventory matching one complete, published release."""
    tags = {tag for tag, _ in selected.values()}
    if len(tags) != 1:
        return None
    tag = tags.pop()
    if tuple(map(int, tag[1:].split('.'))) < (1, 4, 4):
        return None
    source = next(r for r in releases if r['tag_name'] == tag)
    item = next((a for a in source['assets'] if a['name'] == 'updates.json'), None)
    if not item or item['state'] != 'uploaded' or not 1 <= item['size'] <= 256 * 1024:
        raise ValueError(f'Missing signed updates.json for {tag}')
    file = folder / 'updates.json'
    gh('release', 'download', tag, '--pattern', file.name, '--dir', str(folder))
    if digest(file) != item['digest']:
        raise ValueError('Signed manifest digest mismatch')
    packages = {a['name']: a['digest'] for _, a in selected.values()}
    verify_feed(file, tag, packages, base)
    return file, item['digest']


def verify_feed(file, tag, packages, base):
    rows = json.loads(file.read_text('utf-8'))
    mapping = {'win32-x64': 'Setup.exe', 'win32-x64-portable': 'Setup.exe',
               'darwin-x64': 'macOS-Intel.zip', 'darwin-arm64': 'macOS-Apple-Silicon.zip',
               'linux-x64': 'Linux-x64.zip'}
    if set(rows) != set(mapping):
        raise ValueError('Missing signed platforms')
    for target, suffix in mapping.items():
        name = f'TeleDisk-{tag[1:]}-{suffix}'
        row = rows[target]
        if (row['version'] != tag[1:] or row['target'] != target or not row.get('components')
                or row['url'] != f'{base}/download/{tag}/{name}'
                or packages[name] != 'sha256:' + row['sha256']):
            raise ValueError(f'Mismatched update for {target}')
    subprocess.run(['node', '-e', """
        const {verify}=require('./TeleDisk/src/updates');
        const key=require('./TeleDisk/updates.json').publicKey;
        for(const row of Object.values(require(process.argv[1])))verify(row,key);
    """, str(file.resolve())], check=True)


def run(folder):
    releases = [json.loads(row) for row in gh('api', '--paginate', 'repos/{owner}/{repo}/releases?per_page=100',
                                             '--jq', '.[] | @json').splitlines()]
    selected = select(releases)
    mirror = next((r for r in releases if r['tag_name'] == TAG), None)
    if not mirror:
        gh('release', 'create', TAG, '--draft', '--latest=false', '--target', 'main',
           '--title', 'TeleDisk Desktop · ZIP downloads', '--notes', 'Preparing verified desktop downloads.')
        url = gh('release', 'view', TAG, '--json', 'apiUrl', '--jq', '.apiUrl').strip()
        mirror = json.loads(gh('api', url))
    current = assets(mirror['id'])
    repo = 'https://github.com/' + os.environ['GH_REPO']
    base = repo + '/releases'
    link = f'{base}/download/{TAG}'
    notes = ['These links follow the latest published desktop packages. Extract the entire ZIP before installing.',
             '', '| Platform | Download | Release |', '| --- | --- | --- |']
    sums = []
    changes = []
    feed = signed_feed(releases, selected, folder, base)
    for platform, (_, suffix, required) in PLATFORMS.items():
        tag, source = selected[platform]
        target = folder / f'TeleDisk-{suffix}.zip'
        name = target.name
        existing = current.get(name, {})

        cached = existing.get('digest')
        # Bind the generated installer ZIP to its exact source, including
        # replacements uploaded under the same release tag.
        def marker(checksum):
            return f"<!-- {source['name']} {source['digest']} {checksum} -->"
        matches = cached == source['digest'] if required else marker(cached) in (mirror['body'] or '')
        if not (matches and cached and existing.get('state') == 'uploaded') or any(
                name + ext in current for ext in ('.pending', '.previous')):
            original = folder / source['name']
            gh('release', 'download', tag, '--pattern', original.name, '--dir', str(folder))
            if digest(original) != source['digest']:
                raise ValueError(f'Digest mismatch for {original.name}')
            package(original, target, required)
            cached = digest(target)
            changes.append((target, cached))
        if not required:
            setup_marker = marker(cached)
        print(platform, tag, cached, flush=True)
        sums.append(f"{cached.removeprefix('sha256:')}  {name}\n")
        notes.append(f'| {platform} | [Download ZIP]({link}/{name}) | [{tag}]({base}/tag/{tag}) |')
    guide, edition = tutorial(folder, Path('docs'))
    checksum = digest(guide)
    changes.append((guide, checksum))
    sums.append(f"{checksum.removeprefix('sha256:')}  {guide.name}\n")
    notes += ['', f'[TeleDisk PDF Tutorial · Download ZIP]({link}/{guide.name}) · Edition {edition}']
    manifest = folder / 'SHA256SUMS.txt'
    manifest.write_text(''.join(sums))
    changes.append((manifest, digest(manifest)))
    # Keep the existing feed available until the new archives are in place.
    if feed:
        changes.append(feed)
    for path, checksum in changes:
        publish(mirror['id'], path, checksum)
    notes += ['', f'[SHA-256 checksums]({link}/{manifest.name}) · [Installation guide]({repo}/blob/main/TeleDisk/README.md)',
              '', 'For Android, use the [direct APK](%s/download/android-latest/TeleDisk.apk).' % base, '', setup_marker]
    body = '\n'.join(notes)
    if mirror['draft'] or (mirror['body'] or '').strip() != body:
        gh('release', 'edit', TAG, '--draft=false', '--latest=false', '--notes', body)


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as folder:
        run(Path(folder))
