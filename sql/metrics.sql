-- Bind :run_id, :split and an integer :threshold from 0 through 100.
-- A score exactly on the threshold sends the request to human review.
WITH decisions AS (
    SELECT l.urgent AS actual,
           CASE WHEN p.score >= :threshold THEN 1 ELSE 0 END AS predicted
    FROM requests AS r
    JOIN reference_labels AS l ON l.request_id = r.id
    JOIN predictions AS p ON p.request_id = r.id
    WHERE p.run_id = :run_id AND r.split = :split
), counts AS (
    SELECT COUNT(*) AS n,
           COUNT(*) FILTER (WHERE actual = 1 AND predicted = 1) AS tp,
           COUNT(*) FILTER (WHERE actual = 0 AND predicted = 1) AS fp,
           COUNT(*) FILTER (WHERE actual = 1 AND predicted = 0) AS fn,
           COUNT(*) FILTER (WHERE actual = 0 AND predicted = 0) AS tn
    FROM decisions
)
SELECT tp, fp, tn, fn,
       1.0 * (tp + tn) / NULLIF(n, 0)             AS accuracy,
       1.0 * tp / NULLIF(tp + fp, 0)              AS precision,
       1.0 * tp / NULLIF(tp + fn, 0)              AS recall,
       2.0 * tp / NULLIF(2 * tp + fp + fn, 0)    AS f1,
       1.0 * (tp + fp) / NULLIF(n, 0)             AS workload
FROM counts;
