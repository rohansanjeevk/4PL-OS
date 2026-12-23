"""Tests for the Python models' input checks (#1174). Standard library only, so no model is trained here."""
import copy
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import automl  # noqa: E402

BOOK = {'book': 1, 'x': [[0]] * 6, 'y': [0, 1, 0, 1, None, None], 'train': [0, 1, 2, 3], 'test': [4, 5], 'innerTrain': [0, 1], 'innerTest': [2, 3]}
INPUT = {'version': 1, 'workspace': 'sandbox', 'simulated': True, 'risk': [BOOK], 'volume': []}


class Check(unittest.TestCase):
    def refused(self, why, **change):
        inp = copy.deepcopy(INPUT)
        for k, v in change.items():
            (inp if k in inp else inp['risk'][0])[k] = v
        with self.assertRaisesRegex(ValueError, why):
            automl.check(inp)

    def test_sandbox_input_is_accepted(self):
        automl.check(INPUT)

    def test_live_or_unmarked_input_is_refused(self):
        self.refused('simulated sandbox', workspace='live')
        self.refused('simulated sandbox', simulated=False)
        self.refused('simulated sandbox', version=2)

    def test_a_held_back_answer_is_refused(self):
        self.refused('carries the answer', y=[0, 1, 0, 1, None, 1])

    def test_a_shipment_on_both_sides_is_refused(self):
        self.refused('both learned from and tested', train=[0, 1, 2, 3, 4])
        self.refused('both learned from and tested', innerTrain=[0, 1, 2])

    def test_tuning_outside_the_training_rows_is_refused(self):
        self.refused('outside the training rows', innerTest=[2, 5])


if __name__ == '__main__':
    unittest.main()
