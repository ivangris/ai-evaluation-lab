"""Rebuild the four local session summaries from individual rows in memory."""

import argparse
import json
import re
import sqlite3
import sys
import unicodedata
from contextlib import closing
from datetime import datetime
from pathlib import Path

from verify_sql import CELLS, RATES, check, database, metrics

SPLITS = ("dev", "test")
METHODS = ("llm", "baseline")


def require(condition, message):
    if not condition:
        raise ValueError(message)


def unique_fields(pairs):
    obj = dict(pairs)
    require(len(obj) == len(pairs), "Duplicate JSON field.")
    return obj


def keyed(rows, columns):
    require(isinstance(rows, list) and 2 <= len(rows) <= 10000, "Expected 2 to 10,000 rows.")
    result = {}
    for row in rows:
        require(isinstance(row, dict) and row.keys() == {"id", *columns}, "Unexpected row fields.")
        key = row["id"]
        require(isinstance(key, str) and key.strip() and len(key) <= 128 and
                not re.search(r"[\r\n]", key) and key not in result, "Invalid or duplicate ID.")
        result[key] = row
    return result


def verify(data):
    require(data["format"] == "municipal-triage-v1" and data["threshold"] == 50,
            "Expected a municipal-triage-v1 export at threshold 50.")
    model = data["model"]
    require(re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9_./:-]{0,254}", model["name"]) and
            re.fullmatch(r"[a-fA-F0-9]{64}", model["digest"]) and
            isinstance(data["ollamaVersion"], str) and data["ollamaVersion"].strip(),
            "Invalid model identity or Ollama version.")
    try:
        approved, completed = (datetime.fromisoformat(data[k]) for k in ("approvedAt", "completedAt"))
    except ValueError:
        raise ValueError("Invalid review or completion timestamp.") from None
    require(approved.tzinfo and completed.tzinfo and approved <= completed, "Invalid review timeline.")
    requests = keyed(data["requests"], ("text", "split"))
    labels = keyed(data["labels"], ("urgent", "rationale"))
    runs = keyed(data["runs"], ("predictions",))
    require(requests.keys() == labels.keys(), "Reference labels must cover every request exactly once.")
    require({r["split"] for r in requests.values()} == set(SPLITS), "Expected dev and test cases.")
    require(runs.keys() == set(METHODS), "Expected the keyword and local model runs.")
    require(data["metrics"].keys() == set(SPLITS), "Expected both metric splits.")

    summaries = []
    with closing(database()) as db:
        seen = set()
        for key, row in requests.items():
            text, label = row["text"], labels[key]
            require(isinstance(text, str) and text.strip() and len(text) <= 12000, "Invalid request text.")
            normalized = " ".join(unicodedata.normalize("NFKC", text).lower().split())
            require(normalized not in seen, "Duplicate request text.")
            seen.add(normalized)
            require(type(label["urgent"]) is bool and isinstance(label["rationale"], str)
                    and len(label["rationale"]) <= 4000, "Invalid reference label or rationale.")
            db.execute("INSERT INTO requests VALUES (?,?,?)", (key, row["split"], text))
            db.execute("INSERT INTO reference_labels VALUES (?,?,?)", (key, label["urgent"], label["rationale"]))
        for method, run in runs.items():
            predictions = keyed(run["predictions"], ("score",))
            require(predictions.keys() == requests.keys(), f"Incomplete {method} coverage.")
            for key, prediction in predictions.items():
                score = prediction["score"]
                require(type(score) is int and 0 <= score <= 100 and
                        (method != "baseline" or score in (0, 100)), f"Invalid {method} score.")
                db.execute("INSERT INTO predictions VALUES (?,?,?)", (method, key, score))
        for split in SPLITS:
            reported = data["metrics"][split]
            require(reported.keys() == set(METHODS), f"Expected both methods for {split}.")
            for method in METHODS:
                actual = reported[method]
                require(actual.keys() == set(CELLS + RATES), f"Incorrect metric fields for {split}/{method}.")
                calculated = metrics(db, method, split, 50)
                try:
                    check((split, method), actual, calculated)
                except AssertionError:
                    raise ValueError(f"Dashboard and SQLite disagree for {split}/{method}.") from None
                summaries.append(f"{split}/{method} " + json.dumps(calculated))
    return summaries


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("session", help="Path to a local lab JSON export, or - for stdin.")
    path = parser.parse_args().session
    try:
        raw = sys.stdin.buffer.read() if path == "-" else Path(path).read_bytes()
        results = verify(json.loads(raw, object_pairs_hook=unique_fields))
    except (KeyError, TypeError, AttributeError, OverflowError, RecursionError, OSError,
            sqlite3.Error, UnicodeError, json.JSONDecodeError):
        parser.error("Cannot read a complete local lab JSON export. Check the file and its structure.")
    except ValueError as exc:
        parser.error(str(exc))
    print(*results, sep="\n")
    print("SQLite matched all four summaries at threshold 50.")
