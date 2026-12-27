# Experiment 01 · Technical report

## Decision and evidence

A positive decision sends the request to a person for immediate attention. A negative decision leaves it in the routine process. We measure the routing decision. We have no data on actual harm, review quality, wait time, staffing or money saved.

The authoring process produced 30 fictional Alder Bay requests. The project owner reviewed and approved all proposed labels before scoring. The split and policy were fixed in advance. Development had six urgent cases among 18. Evaluation had four among 12. These are constructed examples and share an authoring process. Holding out examples protects the comparison from tuning but cannot make the sample representative.

[Requests](../data/requests.json) contain only ID, text and split. [Reference labels](../data/labels.json) contain ID, a Boolean and a reason. [Recorded outputs](../data/recordings.json) contain separate run metadata and ID–score pairs. Only the text enters either classifier. The [approval record](../data/approval.json) fingerprints the policy, cases, labels and scoring protocol. Human approval preceded both recordings. The historical [review sheet](REVIEW.md) shows exactly what was proposed.

## Two fixed approaches

1. The deterministic keyword rule returns 100 on a whole-word match, otherwise 0. It ignores negation. The full expression is in [workflow.mjs](../scripts/workflow.mjs).
2. Local Gemma 3 4B received a policy and a single request per chat. Ollama 0.40.26 constrained the response to one integer field named `urgency` from 0 through 100. The recorder used temperature 0, seed 42 and a 64-token limit. It rejected extra keys, invalid values and incomplete responses. All 30 calls produced a valid score. The model digest and timestamps are preserved in the recording. A seed cannot guarantee identical results across runtimes.

Both use **score ≥ 50** as the original escalation rule. The score expresses urgency. It supplies the input to a binary classifier. A keyword score of 100 simply denotes a match. The LLM score is neither a token likelihood nor a validated probability. The static site recomputes decisions and metrics without generating new scores.

## Observed results on synthetic requests

These are the two actual runs at the predeclared cutoff. Rates are rounded to one decimal place for display.

| Split | Approach | TP | FP | FN | TN | Accuracy | Precision | Recall | F1 | Reviews |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Development | Keywords | 1 | 2 | 5 | 10 | 61.1% | 33.3% | 16.7% | 22.2% | 3/18 (16.7%) |
| Development | Gemma | 5 | 0 | 1 | 12 | 94.4% | 100% | 83.3% | 90.9% | 5/18 (27.8%) |
| Held out | Keywords | 0 | 2 | 4 | 6 | 50% | 0% | 0% | 0% | 2/12 (16.7%) |
| Held out | Gemma | 4 | 0 | 0 | 8 | 100% | 100% | 100% | 100% | 4/12 (33.3%) |

The keyword rule flagged AB-021 because it mentioned flooding that had ended and AB-027 because a certificate request mentioned fire. It missed AB-020, AB-023, AB-025 and AB-028. Neither held-out keyword flag was useful. Gemma’s four flags all matched the reference. That required two more reviews than the rule, a material capacity difference even in this tiny queue.

The development miss AB-016 describes an exposed hatch opening. Gemma assigned 30. Lowering the cutoff from 50 to 30 changes review volume from five to six and catches the sixth urgent development case. This observation is exploratory. It does not change the original test threshold or imply that 30 is safe.

## Try the validation problem first

Given 1,000 cases, 50 urgent, 70 flagged and 40 correctly flagged, derive all four cells and five rates. Next, imagine sending everything to the routine queue. Which rate changes surprisingly little? Try the calculation before opening the solution.

<details>
<summary>Show the simulated solution</summary>

| Actual / predicted | Urgent | Routine | Total |
| --- | ---: | ---: | ---: |
| Urgent | TP = 40 | FN = 10 | 50 |
| Routine | FP = 30 | TN = 920 | 950 |
| Total | 70 | 930 | 1,000 |

Subtract the overlap of 40 from each marginal total. That leaves 30 false alarms and 10 misses. Subtract those three cells from 1,000 to get 920 correct routine decisions.

| Question | Formula | Calculation |
| --- | --- | --- |
| How often was the decision right? | Accuracy = (TP + TN) / N | 960 / 1,000 = 96% |
| Which share of flags was justified? | Precision = TP / (TP + FP) | 40 / 70 ≈ 57.1% |
| Which share of urgent cases was caught? | Recall = TP / (TP + FN) | 40 / 50 = 80% |
| How do precision and recall balance? | F1 = 2TP / (2TP + FP + FN) | 80 / 120 ≈ 66.7% |
| What portion needs review? | Workload = (TP + FP) / N | 70 / 1,000 = 7% |

F1 is the harmonic mean of precision and recall. Substituting their count ratios into 2PR/(P+R) gives the count formula, which also returns zero when the numerator is zero and the count denominator is positive. If the count denominator is zero the rate is undefined. The UI shows a dash and SQL returns NULL.

Sending everything to routine correctly routes 950 cases and misses all 50 urgent cases. Accuracy remains 95%, recall and F1 drop to zero, and precision is undefined because there are no flags. The prevalence of routine cases dominates accuracy. At six minutes per review, 70 flags would take seven staff hours. Six minutes is an assumption for this exercise.

</details>

The validation rows have no municipal narrative. A rank transformation within each label creates deterministic numerical scores with the required overlap at 50. This explicitly uses the answers to construct the simulation. Using the same approach for model evaluation would leak the target.

## SQL lab

Open [lab.sqlite](https://ivangris.github.io/ai-evaluation-lab/lab.sqlite) in a SQLite client or run `npm run verify:sql` to generate it locally for the Python example below. Try writing your own recall query first. Take only the 50 actual urgent simulation cases and count scores of 50 or higher. Then reproduce the full matrix and find the missed development request.

<details>
<summary>Show the SQL walkthrough</summary>

[Schema](../sql/schema.sql) gives requests and labels one key per ID. Predictions have a compound key for run and ID. The verifier checks completeness before joining, since an inner join could silently exclude an unscored request. [Metrics SQL](../sql/metrics.sql) joins by ID, restricts one split and run, converts each score to a decision with CASE, counts each cell using FILTER, and divides only after aggregation. The multiplier 1.0 forces fractional division. NULLIF turns a zero denominator into NULL.

Run the following from the project root in Python. The placeholders in the SQL files are bound parameters. The final query returns AB-016 and its reference rationale.

```python
from pathlib import Path
import sqlite3

db = sqlite3.connect("file:output/lab.sqlite?mode=ro", uri=True)
db.row_factory = sqlite3.Row
metrics = Path("sql/metrics.sql").read_text(encoding="utf-8")
cases = Path("sql/cases.sql").read_text(encoding="utf-8")
exercise = dict(run_id="validation", split="fixture", threshold=50)
print(dict(db.execute(metrics, exercise).fetchone()))
dev = dict(run_id="llm", split="dev", threshold=50, cell="fn")
for row in db.execute(cases, dev):
    print(dict(row))
db.close()
```

For municipal scores use `baseline` or `llm`, and `dev` or `test`. For simulations use `validation` or `routine` and `fixture`. Keep held-out evaluation and the fixed rules at 50. [Cases SQL](../sql/cases.sql) accepts one of `tp`, `fp`, `fn` and `tn` as the additional parameter.

</details>

## Deployment reasoning

- **Sampling bias.** Both splits have one urgent case in three by design. A real queue with fewer urgent requests could see a much lower precision even at unchanged recall and false-positive rate. With prevalence p, recall r and false-positive rate f, expected precision is pr / (pr + (1 − p)f). The numerator is the expected share of true flags. The denominator adds false flags.
- **Threshold selection.** Set limits on missed cases and queue size first. Explore only development data. One possible cost calculation is missed cases × cost per miss + unnecessary reviews × cost per false alarm, subject to review capacity. The lab assumes no specific costs. Choosing a winner from held-out results rewards chance patterns and turns the test into development data. After such a choice, obtain a new, untouched evaluation sample.
- **Leakage.** Exclude downstream resolutions and final priorities. Group reports about the same incident in a single split, deduplicate and reserve a later period. Do not revise prompts, rules or reference labels in response to test errors and then claim an independent retest on those examples.
- **Confidence and calibration.** A model can express certainty while being wrong. A calibrated 0.8 should correspond to about 80% urgent cases among comparable predictions. Estimate observed frequencies and uncertainty across score bands using independent representative data. Check groups separately. Thirty constructed examples cannot establish this correspondence.
- **Uncertainty.** One change among four urgent cases moves recall by 25 percentage points. Under an illustrative independent-trial assumption, even 80% sensitivity yields four successes with probability 0.8⁴ = 40.96%. The observed four for four is compatible with substantial risk. Shared authorship and designed sampling further limit statistical inference.
- **Human workflow.** Before real deployment, define acceptable error and response-time limits, use representative privacy-reviewed requests, adjudicate ambiguous labels independently, and measure subgroup errors. Run alongside staff without affecting residents. Check peak workload, review delays, escalation failures, overrides and rollback readiness.

## Verification record

The benchmark tests cover metric edge cases, inclusive cutoffs, one-to-one joins, approval freshness, output validation, checkpoint integrity and recorded counts. The [independent SQLite verifier](../scripts/verify_sql.py) compared unrounded rates within absolute tolerance 10⁻¹² and counts exactly against the [JavaScript engine](../src/metrics.mjs). All **206 configurations** matched.

- 104 recorded configurations cover 101 Gemma development thresholds, the fixed Gemma test result and two keyword splits.
- 102 simulated configurations cover 101 validation thresholds plus the all-routine example.
- Separate SQL edge tests cover empty inputs, only negatives, only false positives, cutoff equality and case membership counts. Test-only rows are excluded from the downloadable database.

The 206 checks reuse cases. They establish arithmetic agreement. They do not constitute 206 independent performance trials. Both implementations could still agree on poor reference labels, an unsuitable sampling strategy or a mistaken definition of success.
