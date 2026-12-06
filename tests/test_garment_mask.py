import sys
import unittest
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'models/vision'))
from cutout import garment_mask, guided_garment_mask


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


class OutfitPhotoTests(unittest.TestCase):
    # Regression fixture: the model outlined bare skin instead of the navy T-shirt.
    arm = [[[290,360],[333,367],[327,560],[277,580]]]
    navy = [53,69,99]

    def test_independent_box_recovers_both_sleeves_and_body(self):
        with Image.open(ROOT / 'config/mock/photos/male-full-body.jpg') as image:
            mask = guided_garment_mask(image.convert('RGBA'), self.arm, [270,170,725,525], self.navy)
        def opacity(x, y):
            return mask.getpixel((int(x*mask.width), int(y*mask.height)))
        for x,y in [(.5,.35),(.325,.29),(.665,.29)]:
            self.assertGreater(opacity(x,y), 240)
        for x,y in [(.302,.46),(.697,.46),(.5,.12),(.45,.68)]:
            self.assertLess(opacity(x,y), 15)

    def test_arm_box_with_incompatible_garment_colour_is_rejected(self):
        with Image.open(ROOT / 'config/mock/photos/male-full-body.jpg') as image:
            with self.assertRaises(ValueError):
                guided_garment_mask(image.convert('RGBA'), self.arm, [278,369,328,548], self.navy)


if __name__ == '__main__':
    unittest.main()
