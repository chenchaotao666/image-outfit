"""Batch selection, concurrent overwrite, failure accounting and resumability tests."""
import importlib.util
import json
import os
import io
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

import cv2
import numpy as np
from PIL import Image

PROJECT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location('batch', Path(__file__).with_name('remove-musinsa-logos.py'))
batch = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(batch)


class BatchTests(unittest.TestCase):
    def test_progress_refreshes_one_line_and_erases_old_content(self):
        output = io.StringIO()
        display = batch.PageProgress(output)
        display.update('page-00245', 0, 216)
        display.update('page-00246', 0, 209)
        display.update('page-00245', 120, 216)
        display.remove('page-00246')
        display.close()
        text = output.getvalue()
        self.assertEqual(text.count('\n'), 1)
        self.assertEqual(text.count('\r'), 4)
        self.assertIn('page-00245:120/216 | page-00246:0/209', text)
        self.assertTrue(text.split('\r')[-1].startswith('page-00245:120/216 '))

    def test_page_range_numeric_order_and_direct_images_only(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            for name in ('page-2', 'page-10', 'page-00001', 'other'):
                page = root / name
                page.mkdir()
                (page / 'image.jpg').touch()
                (page / '.logo-backup').mkdir()
                (page / '.logo-backup/hidden.jpg').touch()
                (page / 'downloads.json').touch()
            found = batch.discover(root, batch.page_number('page-00002'), 10)
            self.assertEqual([(p.name, n) for p, n in found], [('page-2', 1), ('page-10', 1)])

    @unittest.skipUnless((PROJECT / 'models/vision/lama_fp32.onnx').exists(), 'Local model not installed')
    def test_parallel_overwrite_backup_resume_and_failure(self):
        with tempfile.TemporaryDirectory(dir=PROJECT / '.video-tools') as temp:
            root = Path(temp)
            image = np.full((1350, 1125, 3), 220, np.uint8)
            template = np.array(Image.open(PROJECT / 'scripts/assets/musinsa-logo-mask.png'))
            image[929:980, 820:1072][template > 0] = 0
            original = cv2.imencode('.png', image)[1].tobytes()
            for name in ('page-00002', 'page-00003'):
                page = root / name
                page.mkdir()
                (page / 'a.png').write_bytes(original)
                (page / 'b.png').write_bytes(original)
            bad = root / 'page-00003/broken.jpg'
            bad.write_bytes(b'not an image')
            command = [sys.executable, str(PROJECT / 'scripts/remove-musinsa-logos.py'), str(root),
                       '--start-page', 'page-00002', '--end-page', '3', '--workers', '2', '--threads', '1', '--apply']
            for attempt in range(2):
                previous_logs = set(root.glob('.logo-batch-*.log'))
                result = subprocess.run(command, capture_output=True, text=True, encoding='utf-8', timeout=120,
                                        env=dict(os.environ, PYTHONIOENCODING='utf-8'))
                self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
                self.assertIn('page-00002:2/2', result.stdout)
                self.assertIn('page-00003:3/3', result.stdout)
                self.assertNotIn('broken.jpg', result.stdout)
                self.assertNotIn('SUMMARY', result.stdout)
                self.assertEqual(result.stderr, '')
                new_logs = set(root.glob('.logo-batch-*.log')) - previous_logs
                self.assertEqual(len(new_logs), 1)
                log_text = new_logs.pop().read_text(encoding='utf-8')
                line = next(line for line in log_text.splitlines() if line.startswith('SUMMARY '))
                summary = json.loads(line.removeprefix('SUMMARY '))
                self.assertEqual(summary['processed'], 4 if attempt == 0 else 0)
                self.assertEqual(summary['already_done'], 0 if attempt == 0 else 4)
                self.assertEqual(summary['failed'], 1)
                self.assertEqual(summary['pages_done'], 2)
                self.assertEqual(summary['total'], 5)
                self.assertIn('[5/5 100.0%]', log_text)
                self.assertIn('broken.jpg', log_text)
                self.assertIn('Unreadable image', log_text)
            for page in (root / 'page-00002', root / 'page-00003'):
                report = json.loads((page / '.logo-backup/report.json').read_text())
                self.assertEqual(set(report), {'a.png', 'b.png'})
                for name in report:
                    self.assertEqual((page / '.logo-backup' / name).read_bytes(), original)
                    self.assertNotEqual((page / name).read_bytes(), original)
            self.assertEqual(bad.read_bytes(), b'not an image')


if __name__ == '__main__':
    unittest.main()
