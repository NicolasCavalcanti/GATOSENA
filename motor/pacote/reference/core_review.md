# Independent core review

Reviewed `engine.py`, `history.py`, `policy.py`, the consensus integration and
CLI prediction path without modifying those files.

## Findings

No blocking issue found in the observed engine revision. Complete-history
validation, immediate-next-contest enforcement, replay date binding, snapshot
history matching, Ridge fit cadence and separation of model marginals from
joint coverage are consistent with the preserved protocol.

An initial metadata issue (`forecast_recomputed_from_weights=True` for uniform
selection) was reported to the parent and the parent reported it fixed.

Reducing a consensus candidate set can be infeasible when its intersection
exceeds the requested output size. The current explicit error is appropriate:
the supplied twenty-number lists share twelve numbers, so a request for six
with `candidate_size=20` must fail under the retain-all-common rule. The app
should display this as an input/domain error rather than silently discarding
common numbers.

`candidate_size=9, ticket_size=7` preserves the original 9+9-to-7 procedure.
Omitting `candidate_size` means two seven-number candidate lists. Their output
happens to match for the archived 3100 distribution, but these are different
procedures and are not generally interchangeable.

## Checks executed

- All four methods in replay mode for ticket sizes 6, 7, 9 and 20 returned
  valid serializable responses.
- The archived ensemble and Ridge lists of 9 and 20 and consensus list of 20
  matched the established fixtures exactly.
- The original seven-number consensus with candidates of nine matched.
- Ensemble model-implied twenty-number coverage remained
  `0.0007950465780169408`; Ridge and consensus joint probabilities remained null.
- Ten public-contract unit tests passed, including altered/missing history,
  history gaps, impossible consensus reduction, date/contest mismatches,
  invalid JSON-object fields, probability semantics and cache response isolation.
- CLI prediction via stdin returned a single valid JSON object and exit code 0.
  Invalid size and mismatched replay date returned JSON errors and exit code 2.
  No extra stdout/stderr noise was observed.

No full historical backtest or neural inference/training was rerun by this
review; the parent is performing those integration checks.

## Test integration

Copy `engine_components/test_engine_contract.py` to package `tests/` and run
the normal test discovery command. The default assets location is package
`assets/`. During development, `PAYDAY_ENGINE_TEST_ASSETS` can override it.
