import sys
import unittest
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'models/vision'))
from cutout import garment_mask


class GarmentMaskTests(unittest.TestCase):
    def test_seam_outline_keeps_shirt_body_and_excludes_skin(self):
        seam = [[280, 321], [350, 325], [350, 520], [645, 520], [645, 325],
                [720, 321], [720, 312], [638, 312], [638, 515], [356, 515],
                [356, 312], [280, 312]]
        with Image.open(ROOT / 'config/mock/photos/male-full-body.jpg') as source:
            alpha = np.asarray(garment_mask(source.convert('RGBA'), [seam]))
        self.assertGreater((alpha[360:770, 410:605] > 240).mean(), .99)
        self.assertLess((alpha[555:720, 312:340] > 15).mean(), .01)
        self.assertLess((alpha[900:, :] > 15).mean(), .001)


if __name__ == '__main__':
    unittest.main()
