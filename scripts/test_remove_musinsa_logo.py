"""Run with the logo venv: python -m unittest discover -s scripts -p test_remove_musinsa_logo.py"""
import importlib.util
from pathlib import Path
import unittest

import cv2
import numpy as np
from PIL import Image

SPEC = importlib.util.spec_from_file_location('logo', Path(__file__).with_name('remove-musinsa-logo.py'))
logo = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(logo)


class NoModelNeeded:
    def run(self, *args):
        raise AssertionError('Smooth backgrounds should not invoke the model')


class LogoTests(unittest.TestCase):
    def setUp(self):
        self.template = np.array(Image.open(logo.ASSETS / 'musinsa-logo-mask.png'))

    def encode(self, array):
        return cv2.imencode('.png', array)[1].tobytes()

    def test_black_and_white_logo_and_untouched_pixels(self):
        for ink in (0, 255):
            image = np.full((1350, 1125, 3), 220, np.uint8)
            image[929:980, 820:1072][self.template > 0] = ink
            fixed, confidence, ai = logo.repair(self.encode(image), self.template, NoModelNeeded())
            self.assertEqual(confidence, 1)
            self.assertFalse(ai)
            self.assertTrue(np.all(fixed == 220))

    def test_ai_used_removed_without_changing_absent_corner(self):
        image = np.full((1350, 1125, 3), 235, np.uint8)
        image[929:980, 820:1072][self.template > 0] = 0
        ai_mask = np.array(Image.open(logo.ASSETS / 'ai-used-mask.png'))
        image[1270:1310, 40:190][ai_mask > 0] = 160
        fixed, _, ai = logo.repair(self.encode(image), self.template, NoModelNeeded())
        self.assertTrue(ai)
        self.assertTrue(np.all(fixed[1260:1320, 30:200] == 235))
        self.assertTrue(np.array_equal(fixed[:900], image[:900]))

    def test_no_logo_rejected(self):
        for value in (0, 130, 255):
            image = np.full((1350, 1125, 3), value, np.uint8)
            with self.assertRaisesRegex(ValueError, 'not confidently matched'):
                logo.repair(self.encode(image), self.template, NoModelNeeded())

    def test_other_layout_rejected(self):
        with self.assertRaisesRegex(ValueError, 'Unsupported dimensions'):
            logo.repair(self.encode(np.zeros((300, 300, 3), np.uint8)), self.template, NoModelNeeded())

    def test_thin_and_scaled_upper_right_logos(self):
        cases = [('musinsa-logo-thin-mask.png', 1125, 1350, 820, 929),
                 ('musinsa-logo-top-mask.png', 700, 840, 540, 25),
                 ('musinsa-logo-top-mask.png', 700, 839, 540, 25),
                 ('musinsa-logo-top-mask.png', 1050, 1260, 810, 38)]
        for name, width, height, x, y in cases:
            source = np.array(Image.open(logo.ASSETS / name))
            if width == 1050:
                source = cv2.resize(source, (round(source.shape[1]*1.5), round(source.shape[0]*1.5)))
            for ink in (0, 255):
                image = np.full((height, width, 3), 220, np.uint8)
                image[y:y+source.shape[0], x:x+source.shape[1]][source > 120] = ink
                fixed, _, ai = logo.repair(self.encode(image), self.template, NoModelNeeded())
                self.assertEqual(fixed.shape, image.shape)
                self.assertFalse(ai)
                self.assertTrue(np.all(fixed == 220), (name, width, height, ink))


if __name__ == '__main__':
    unittest.main()
