export type Lesson = {
  title: string
  intro: string
  exercise: string
  solution: string
  takeaway: string
  sql?: string
}

export const lessons: Lesson[] = [
  {
    title: 'Read the confusion matrix',
    intro:
      'Positive means a request goes to urgent human review. The reference label says whether it should. Each request belongs in exactly one cell.',
    exercise:
      'In the 1,000 simulated requests, 50 need urgent review. The system flags 70 and gets 40 of those right. Fill in all four cells.',
    solution:
      'There are 40 true positives (TP). The other 70 − 40 = 30 flags are false positives (FP). The 50 − 40 = 10 missed urgent requests are false negatives (FN). That leaves 1,000 − 40 − 30 − 10 = 920 true negatives (TN).',
    takeaway:
      'Check the margins. TP + FN counts actual urgent cases. TP + FP counts the cases a reviewer will see.',
  },
  {
    title: 'Estimate review workload',
    intro:
      'Accuracy counts correct decisions across both classes. Workload counts every flag, including false alarms. Here we assume one review per flag.',
    exercise:
      'A simulated batch has 40 TP, 30 FP, 10 FN and 920 TN. Find accuracy, the share sent to review and the staff time at six minutes per review.',
    solution:
      'Accuracy = (TP + TN) ÷ total = 960 ÷ 1,000 = 96%. Workload = (TP + FP) ÷ total = 70 ÷ 1,000 = 7%. Those 70 reviews take 420 minutes, or seven staff hours.',
    takeaway:
      'A workload percentage needs an arrival rate and a review time before you can plan staffing. Check peak demand as well as the average.',
  },
  {
    title: 'Compare precision, recall and F1',
    intro:
      'Precision asks how often a flag is justified. Recall asks how many urgent requests reach a person. F1 is their harmonic mean, which gives more weight to the smaller value.',
    exercise:
      'Of 70 simulated flags, 40 are justified. Ten more urgent requests get missed. Compute all three metrics. Which one describes coverage of urgent cases?',
    solution:
      'Precision = TP ÷ (TP + FP) = 40 ÷ 70 ≈ 57.1%. Recall = TP ÷ (TP + FN) = 40 ÷ 50 = 80%. This is the share of urgent cases covered. F1 = 2TP ÷ (2TP + FP + FN) = 80 ÷ 120 ≈ 66.7%.',
    takeaway:
      'F1 ignores true negatives and gives the two error counts equal weight. A costly miss can justify a different operating choice. When a denominator is zero, report that metric as undefined.',
  },
  {
    title: 'Rebuild recall in SQL',
    intro:
      'Join requests to reference labels and predictions by request ID. Select one run and one split to avoid mixing results. Verify that every request has exactly one label and one score.',
    exercise:
      'For the validation simulation, write a query for missed urgent cases and recall at a threshold of 50. A score of exactly 50 triggers review. What if no cases are urgent?',
    solution:
      'Filter to actual urgent cases. Count scores below 50 as misses and divide the number at or above 50 by the size of this group. The query returns ten misses and recall of 0.8. With no urgent cases it returns zero misses and NULL recall.',
    sql: `SELECT
  COUNT(*) FILTER (WHERE p.score < 50) AS fn,
  1.0 * COUNT(*) FILTER (WHERE p.score >= 50)
    / NULLIF(COUNT(*), 0) AS recall
FROM requests AS r
JOIN reference_labels AS l ON l.request_id = r.id
JOIN predictions AS p ON p.request_id = r.id
WHERE r.split = 'fixture'
  AND p.run_id = 'validation'
  AND l.urgent = 1;`,
    takeaway:
      'FILTER limits one count while WHERE limits the whole query. Multiplying by 1.0 preserves fractions in SQLite. NULLIF turns a zero denominator into NULL.',
  },
  {
    title: 'Spot the accuracy trap',
    intro:
      'Class imbalance means one outcome occurs much more often than the other. The common outcome can dominate accuracy.',
    exercise:
      'Imagine 50 urgent requests in a simulated batch of 1,000. A rule sends everything through the routine process. What are accuracy, recall and precision?',
    solution:
      'The rule gets 950 routine cases right, so accuracy is 95%. It misses all 50 urgent cases, so recall is 0 ÷ 50 = 0%. With zero flags, precision is undefined.',
    takeaway:
      'The validation example raises accuracy by just one percentage point to 96%, yet catches 40 more urgent cases. The remaining ten misses still deserve individual review.',
  },
  {
    title: 'Check for sampling bias',
    intro:
      'Sampling bias arises when the way you select cases distorts what the evaluation can tell you about incoming requests.',
    exercise:
      'A team labels 100 online forms. Phone calls account for 40% of all requests, and none appear in the sample. Would labeling 900 more forms solve the problem?',
    solution:
      'No. A larger sample of forms still excludes callers. For a representative sample of 1,000 at that mix, include 400 calls and 600 forms. Randomly sample within each channel and cover different times and neighborhoods.',
    takeaway:
      'Report performance by channel as well as overall. Deliberately oversampling rare hazards can help find failures, but estimating queue size requires the real traffic mix.',
  },
  {
    title: 'Find data leakage',
    intro:
      'Leakage lets the system use information it would lack at decision time, or lets evaluation cases influence development.',
    exercise:
      'A synthetic request has three fields. You have the original message, a dispatcher’s final priority and an incident ID shared by two reports. What should the classifier see? How should you split the reports?',
    solution:
      'Give the classifier only the original message. Final priority gives away the answer. Use the incident ID to keep both reports in the same split so development examples cannot reveal an evaluation incident.',
    takeaway:
      'Keep reference labels and rationales outside model inputs. Freeze prompts, rules and the threshold before scoring the held-out cases.',
  },
  {
    title: 'Choose a threshold',
    intro:
      'A score at or above the threshold triggers review. Lowering the threshold can catch more urgent cases and increases or preserves the number of flags.',
    exercise:
      'In a hypothetical development batch, a threshold of 50 yields 70 flags and ten misses. At 40 there are 90 flags and six misses. Capacity is 80 reviews. Which fits, and why avoid choosing on test results?',
    solution:
      'Only 50 fits. It leaves ten misses, so capacity alone cannot establish safety. Trying several thresholds on the test set and keeping the winner rewards chance patterns in that sample. The selected result can be overly optimistic.',
    takeaway:
      'Set capacity and acceptable miss rates in advance. Choose on development cases, evaluate the frozen choice once, and use a fresh test set after any tuning based on those results.',
  },
  {
    title: 'Test score calibration',
    intro:
      'An urgency score can rank requests without measuring the probability of urgency. A model’s stated confidence is also a claim that needs checking.',
    exercise:
      'Suppose 100 independent requests each get a score of 80. If that meant an 80% chance of urgency, how many urgent cases would you expect? Imagine only 55 qualify.',
    solution:
      'You would expect about 80 urgent cases. The observed rate is 55 ÷ 100 = 55%, a gap of 25 percentage points. In this group, reading 80 as an 80% probability would overstate urgency.',
    takeaway:
      'Check observed rates against predicted probabilities across score bands on representative, unseen data. Show sample sizes and uncertainty. Thirty synthetic cases cannot establish calibration.',
  },
]
