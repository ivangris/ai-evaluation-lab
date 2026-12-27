PRAGMA foreign_keys = ON;

-- Grouped DC 311 administrative codes. These have no join key to the labeled experiment.
CREATE TABLE priorities (
    category TEXT NOT NULL,
    priority TEXT NOT NULL,
    count INTEGER NOT NULL CHECK (count > 0),
    PRIMARY KEY (category, priority)
);

CREATE TABLE requests (
    id TEXT PRIMARY KEY NOT NULL,
    split TEXT NOT NULL CHECK (split IN ('dev', 'test', 'fixture')),
    text TEXT NOT NULL
);

CREATE TABLE reference_labels (
    request_id TEXT PRIMARY KEY NOT NULL REFERENCES requests(id),
    urgent INTEGER NOT NULL CHECK (urgent IN (0, 1)),
    rationale TEXT NOT NULL
);

CREATE TABLE predictions (
    run_id TEXT NOT NULL,
    request_id TEXT NOT NULL REFERENCES requests(id),
    score INTEGER NOT NULL CHECK (typeof(score) = 'integer' AND score BETWEEN 0 AND 100),
    PRIMARY KEY (run_id, request_id)
);
