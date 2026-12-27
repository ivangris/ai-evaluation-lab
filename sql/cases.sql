-- Use the same parameters as metrics.sql plus :cell ('tp', 'fp', 'fn' or 'tn').
WITH decisions AS (
    SELECT r.id, r.text, l.urgent AS actual, l.rationale, p.score,
           CASE WHEN p.score >= :threshold THEN 1 ELSE 0 END AS predicted
    FROM requests AS r
    JOIN reference_labels AS l ON l.request_id = r.id
    JOIN predictions AS p ON p.request_id = r.id
    WHERE p.run_id = :run_id AND r.split = :split
)
SELECT id, text, actual, predicted, score, rationale
FROM decisions
WHERE CASE
          WHEN actual = 1 AND predicted = 1 THEN 'tp'
          WHEN actual = 0 AND predicted = 1 THEN 'fp'
          WHEN actual = 1 AND predicted = 0 THEN 'fn'
          ELSE 'tn'
      END = :cell
ORDER BY id;
