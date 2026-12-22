# SPDX-License-Identifier: MIT
import io
from pathlib import Path
import sys
import tarfile
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
from check_background import stamp, read_samples, summary

T = stamp('2026-12-22T11:00:00Z')
LINE = b'2026-12-22T11:00:03Z dt=1003 took=412 rtp=1024/140/30 max=14 pic=30/0 over=1001 up=1000/30 holds=0'


class Samples(unittest.TestCase):
    def test_separate_windows(self):
        samples = {T + 2: ((30, 20, 1000), True), T + 92: ((30, 0, 1000), True)}
        self.assertIn('both=1s', summary(samples, T, T + 90))
        result = summary(samples, T + 90, T + 180)
        self.assertIn('cluster=0s both=0s uploads(all)=1s', result)
        self.assertIn('inconclusive', result)

    def test_no_false_progress(self):
        samples = {T + 1: ((30, 30, 2000), True), T + 3: (None, True),
                   T + 4: ((4, 0, 1000), False), T + 5: ((0, 4, 1000), False)}
        self.assertIn('rtp=1s cluster=1s both=0s', summary(samples, T, T + 90))
        self.assertIn('inconclusive', summary({}, T, T + 90))

    def test_rotated_archive(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'woc-logs-test.tar.gz'
            with tarfile.open(path, 'w:gz') as archive:
                for name, data in [('sub/samples.log.1', LINE), ('samples.log', LINE),
                                   ('journal.log', LINE.replace(b'03Z', b'07Z'))]:
                    entry = tarfile.TarInfo(name)
                    entry.size = len(data)
                    archive.addfile(entry, io.BytesIO(data))
            self.assertEqual(read_samples(path), {T + 3: ((30, 30, 1001), True)})

    def test_plain_and_hud_only(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'samples.log'
            path.write_bytes(b'bad dt=1\n' + LINE.replace(b'pic=30/0', b'pic=0/30'))
            self.assertIn('cluster=0s both=0s', summary(read_samples(path), T, T + 90))

    def test_timestamp(self):
        self.assertEqual(T, stamp('2026-12-22T15:00:00+04:00'))
        with self.assertRaises(ValueError):
            stamp('2026-12-22T11:00:00')


if __name__ == '__main__':
    unittest.main()
