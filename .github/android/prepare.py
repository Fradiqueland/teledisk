"""Validate the successful build, exact attested files and predecessor before granting sign access."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import zipfile

ROOT = Path.cwd()
WORK = ROOT / 'checked'
BASE = 'a6da137a877d784637a64ae206db17c8a6549b65'
REPLAY = '3446a4154bc2d406fba14ffd4484adaf9aa40b6d'
PREVIOUS = '9651b626d143cdd369eb7be641702458ff01d8e96841e50a1c9337726b7484d5'
UNSIGNED = 'c5af782de96cab5bd9a6e2e284a6d65a5806e142c247a75bff72bee27557fb4f'
REPO = 'Fradiqueland/teledisk'
WORKFLOW = '.github/workflows/android-components.yml'


def require(valid, message):
    if not valid:
        raise ValueError(message)


def get(*args):
    return subprocess.check_output(args, text=True).strip()


def check_build(next_build, previous, replay):
    require(next_build['version'] == '0.8.0', 'Unexpected version')
    code, rev = next_build['code'], next_build['revision']
    require(type(code) is int and type(rev) is int and code == 12 + rev and 0 <= rev <= 65534,
            'Invalid build code')
    if replay:
        require(rev == 0, 'Rehearsal must use the original APK')
    else:
        require(previous['version'] == next_build['version'] and rev > 0
                and previous['code'] + 1 == code and previous['revision'] + 1 == rev,
                'Only the next component revision can be signed')


def prepare():
    event = json.loads(Path(os.environ['GITHUB_EVENT_PATH']).read_text())
    replay = os.environ['GITHUB_EVENT_NAME'] == 'workflow_dispatch'
    if replay:
        source, run_id, attempt, ref = BASE, 52665047490, 1, REPLAY
    else:
        run = event['workflow_run']
        require(run['head_repository']['full_name'] == REPO and run['head_branch'] == 'main'
                and run['conclusion'] == 'success' and run['path'] == WORKFLOW
                and run['event'] in ('push', 'schedule', 'workflow_dispatch'), 'Unexpected upstream run')
        source, run_id, attempt = run['head_sha'], run['id'], run['run_attempt']
        artifacts = json.loads(get('gh', 'api', f'repos/{REPO}/actions/runs/{run_id}/artifacts'))
        if not any(a['name'] == 'android-tested' and not a['expired'] for a in artifacts['artifacts']):
            print('No changed dependencies. No signing or publication.')
            return
        ref = 'refs/remotes/origin/build/android-unsigned'
    subprocess.run(['git', 'update-ref', 'refs/remotes/origin/input', get('git', 'rev-parse', ref)], check=True)
    WORK.mkdir()
    (WORK / 'baseline.txt').write_text(BASE)
    for src in ['.github/android/verify.cjs', 'TeleDisk/src/sigstore-root.json']:
        (WORK / Path(src).name).write_bytes((ROOT / src).read_bytes())
    # No key or write permission in this job. The verifier reads blobs, never executes candidate code.
    subprocess.run(['node', 'verify.cjs'], cwd=WORK, check=True, env={
        **os.environ, 'NODE_PATH': str(ROOT / 'TeleDisk/node_modules'), 'GIT_DIR': str(ROOT / '.git'),
        'EXPECTED_INVOCATION': f'https://github.com/{REPO}/actions/runs/{run_id}/attempts/{attempt}'})
    channel = json.loads((WORK / 'channel.json').read_text())
    require(channel['source'] == source, 'Source commit changed')
    if replay:
        require(channel['apk'] == UNSIGNED and channel['previous'] == PREVIOUS, 'Unexpected replay')
        previous = None
    else:
        subprocess.run(['gh', 'release', 'download', 'android-latest', '-p', 'TeleDisk.apk',
                        '-O', 'previous.apk'], check=True)
        require(hashlib.sha256(Path('previous.apk').read_bytes()).hexdigest() == channel['previous'],
                'Stale input, the public APK changed')
        with zipfile.ZipFile('previous.apk') as old:
            previous = json.loads(old.read('assets/build.json'))
    with zipfile.ZipFile(WORK / 'unsigned.apk') as apk:
        check_build(json.loads(apk.read('assets/build.json')), previous, replay)
    with open(os.environ['GITHUB_OUTPUT'], 'a') as out:
        print('apk=' + channel['apk'], file=out)
        print('previous=' + channel['previous'], file=out)
        print('ready=true', file=out)


if __name__ == '__main__':
    prepare()
