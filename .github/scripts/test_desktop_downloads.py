import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import zipfile

import desktop_downloads as downloads


def release(version, **options):
    files = [dict(name=f'TeleDisk-{version}-{suffix}', state='uploaded', digest='sha256:' + '1'*64)
             for suffix, _, _ in downloads.PLATFORMS.values()]
    return dict(dict(tag_name='v'+version, draft=False, prerelease=False, assets=files), **options)


class Downloads(unittest.TestCase):
    def test_numeric_order_and_partial_upload(self):
        newest = release('1.10.0')
        newest['assets'][0]['state'] = 'starter'
        newest['assets'][1]['digest'] = None
        found = downloads.select([release('1.9.9'), newest, release('1.2.0'),
                                  release('3.0.0', draft=True), release('4.0.0', prerelease=True),
                                  release('5.0.0', tag_name='android-v5.0.0')])
        self.assertEqual([found[k][0] for k in downloads.PLATFORMS], ['v1.9.9']*2 + ['v1.10.0']*3)
        with self.assertRaises(ValueError):
            downloads.select([newest])

    def test_installer_and_existing_archives(self):
        with tempfile.TemporaryDirectory() as temp:
            src = Path(temp) / 'TeleDisk-1.4.2-Setup.exe'
            src.write_bytes(b'MZsample')
            target = Path(temp) / 'installer.zip'
            downloads.package(src, target, None)
            checksum = downloads.digest(target)
            with zipfile.ZipFile(target) as z:
                self.assertEqual(z.namelist(), [src.name])
                self.assertEqual(z.read(src.name), src.read_bytes())
            downloads.package(src, target, None)
            self.assertEqual(downloads.digest(target), checksum)
            copy = target.with_name('copy.zip')
            downloads.package(target, copy, src.name)
            self.assertEqual(downloads.digest(copy), checksum)
            with self.assertRaises(ValueError):
                downloads.package(copy, target, 'missing')

    def test_latest_tutorial_keeps_original_pdf_and_stable_name(self):
        with tempfile.TemporaryDirectory() as temp:
            folder = Path(temp)
            source = folder / 'TeleDisk PDF tutorial 1.10.0.pdf'
            source.write_bytes(b'%PDF-1.4 current %%EOF')
            (folder / 'TeleDisk PDF tutorial 1.9.9.pdf').write_bytes(b'old')
            (folder / 'TeleDisk PDF tutorial 2.0.0-beta.pdf').write_bytes(b'draft')
            target, version = downloads.tutorial(folder, folder)
            self.assertEqual(version, '1.10.0')
            self.assertEqual(target.name, 'TeleDisk-PDF-Tutorial.zip')
            with zipfile.ZipFile(target) as archive:
                self.assertEqual(archive.namelist(), [source.name])
                self.assertEqual(archive.read(source.name), source.read_bytes())
            source.write_bytes(b'invalid')
            with self.assertRaises(ValueError):
                downloads.tutorial(folder, folder)

    def test_failed_rename_restores_old_download(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / 'stable.zip'
            path.write_bytes(b'new')
            old = dict(id=1, digest='old')
            new = dict(id=2, digest=downloads.digest(path), state='uploaded')
            listings = [{path.name: old}, {path.name+'.pending': new}]
            with patch.object(downloads, 'gh'), patch.object(downloads, 'assets', side_effect=listings), \
                 patch.object(downloads, 'update_asset', side_effect=[None, RuntimeError(), None]) as change:
                with self.assertRaises(RuntimeError):
                    downloads.publish(12, path, new['digest'])
                change.assert_called_with(old, 'PATCH', '-f', 'name=stable.zip')

class FeedChecks(unittest.TestCase):
    def test_require_complete_signed_release(self):
        old = release('1.4.3')
        current = release('1.4.4')
        with tempfile.TemporaryDirectory() as temp:
            def check():
                return downloads.signed_feed([old, current], downloads.select([old, current]), Path(temp), 'https://example.org')
            with self.assertRaisesRegex(ValueError, 'Missing signed'):
                check()
            current['assets'].pop()
            self.assertIsNone(check())
            current['assets'].clear()
            self.assertIsNone(check())
