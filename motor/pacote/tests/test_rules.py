"""Integration tests for exact rules and the reproducible null simulator."""
import json
import math
import unittest
from datetime import date, datetime
from fractions import Fraction

import numpy as np

from payday_engine.rules import exact_reference, integer, prize_counts, score_ticket, simulate_null


class ExactRulesTests(unittest.TestCase):
    def test_twenty_exact_fraction_and_distribution(self):
        ref = exact_reference(20)
        probability = ref['sena_probability']
        self.assertEqual(ref['simple_combinations'], 38760)
        self.assertEqual(ref['total_outcomes'], 50063860)
        self.assertEqual(Fraction(probability['numerator'], probability['denominator']), Fraction(102, 131747))
        self.assertEqual(probability['value'], 38760 / 50063860)
        self.assertAlmostEqual(sum(ref['hit_distribution']), 1, places=14)
        self.assertAlmostEqual(sum(k * p for k, p in enumerate(ref['hit_distribution'])), 2, places=14)
        self.assertAlmostEqual(ref['variance_hits'], 72 / 59, places=14)
        self.assertIsNone(ref['cost'])
        json.dumps(ref, allow_nan=False)

    def test_all_supported_sizes_have_exact_distribution(self):
        for size in range(6, 21):
            ref = exact_reference(size)
            self.assertAlmostEqual(sum(ref['hit_distribution']), 1, places=14)
            self.assertEqual(ref['hit_distribution'][6], math.comb(size, 6) / math.comb(60, 6))
            self.assertAlmostEqual(sum(i * p for i, p in enumerate(ref['hit_distribution'])), size / 10, places=14)

    def test_dated_integer_price(self):
        ref = exact_reference(20, price_per_simple_cents=600, price_as_of='2026-12-29')
        self.assertEqual(ref['cost']['ticket_cost_cents'], 23256000)
        self.assertEqual(ref['cost']['ticket_cost_brl'], '232560.00')
        self.assertEqual(exact_reference(6, price_per_simple_cents=601, price_as_of=date(2026, 12, 29))['cost']['ticket_cost_brl'], '6.01')
        for kw in ({'price_per_simple_cents':600}, {'price_as_of':'2026-12-29'},
                   {'price_per_simple_cents':-1, 'price_as_of':'2026-12-29'},
                   {'price_per_simple_cents':600.0, 'price_as_of':'2026-12-29'},
                   {'price_per_simple_cents':True, 'price_as_of':'2026-12-29'},
                   {'price_per_simple_cents':600, 'price_as_of':'20261229'},
                   {'price_per_simple_cents':600, 'price_as_of':datetime(2026,12,29)}):
            with self.subTest(kw=kw), self.assertRaises((TypeError, ValueError)):
                exact_reference(20, **kw)

    def test_prize_multiplicities(self):
        self.assertEqual(prize_counts(20, 4), {'sena':0, 'quina':0, 'quadra':120})
        self.assertEqual(prize_counts(20, 5), {'sena':0, 'quina':15, 'quadra':525})
        self.assertEqual(prize_counts(20, 6), {'sena':1, 'quina':84, 'quadra':1365})
        self.assertEqual(prize_counts(6, 6), {'sena':1, 'quina':0, 'quadra':0})
        self.assertEqual(prize_counts(20, 3), {'sena':0, 'quina':0, 'quadra':0})

    def test_score_validates_and_counts_intersection(self):
        result = score_ticket(list(range(20, 0, -1)), [1, 2, 3, 4, 21, 22])
        self.assertEqual(result['selected_numbers'], list(range(1, 21)))
        self.assertEqual(result['hits'], 4)
        self.assertEqual(result['matched_numbers'], [1,2,3,4])
        self.assertEqual(result['prize_counts']['quadra'], 120)
        for ticket, actual in [([1,1,2,3,4,5], [1,2,3,4,5,6]),
                               ([1,2,3,4,5,61], [1,2,3,4,5,6]),
                               ([1,2,3,4,5,6], [1,2,3,4,5,5]),
                               ([True,2,3,4,5,6], [1,2,3,4,5,6]),
                               ([1.,2,3,4,5,6], [1,2,3,4,5,6]),
                               ('123456', [1,2,3,4,5,6]),
                               ([1,2,3,4,5,6], [1,2,3,4,5])]:
            with self.subTest(ticket=ticket, actual=actual), self.assertRaises((TypeError, ValueError)):
                score_ticket(ticket, actual)

    def test_integer_type_and_bounds(self):
        self.assertEqual(integer(np.int64(6), 'number', 1, 60), 6)
        for value in [True, np.bool_(True), 6.0, '6', None]:
            with self.subTest(value=value), self.assertRaises(TypeError):
                integer(value)
        for size in [5, 21, 0]:
            with self.assertRaises(ValueError):
                exact_reference(size)
        for h in [-1, 7]:
            with self.assertRaises(ValueError):
                prize_counts(20, h)


class SimulationTests(unittest.TestCase):
    def test_original_twenty_simulation_golden_and_exact_agreement(self):
        result = simulate_null()
        self.assertAlmostEqual(result['mean_hits'], 2.000151516129032, places=14)
        self.assertEqual(result['mean_senas'], .47944)
        self.assertEqual(result['probability_at_least_one_sena'], .38033)
        self.assertEqual(result['probability_at_least_two_senas'], .08475)
        self.assertEqual(result['probability_at_least_three_senas'], .01251)
        exact = result['exact_reference']
        self.assertAlmostEqual(exact['probability_at_least_one_sena'], .381338398096625, places=14)
        for field in ['probability_at_least_one_sena', 'probability_at_least_two_senas', 'probability_at_least_three_senas']:
            p = exact[field]
            self.assertLess(abs(result[field] - p), 5 * math.sqrt(p * (1-p) / result['replicates']))
        self.assertLess(abs(result['mean_hits'] - 2), 5 * exact['monte_carlo_standard_error_mean_hits'])
        json.dumps(result, allow_nan=False)

    def test_simulation_determinism_and_single_replicate(self):
        self.assertEqual(simulate_null(9, contests=10, replicates=50, seed=7),
                         simulate_null(9, contests=10, replicates=50, seed=7))
        result = simulate_null(6, contests=1, replicates=1, seed=0)
        self.assertEqual(result['contests_per_replicate'], 1)
        json.dumps(result, allow_nan=False)

    def test_simulation_limits(self):
        for kwargs in [{'contests':0}, {'contests':1000001}, {'contests':True},
                       {'replicates':0}, {'replicates':1000001}, {'replicates':2.0},
                       {'seed':-1}, {'seed':True}, {'seed':'7'}, {'seed':2**64}]:
            with self.subTest(kwargs=kwargs), self.assertRaises((TypeError, ValueError)):
                simulate_null(**kwargs)


if __name__ == '__main__':
    unittest.main()
