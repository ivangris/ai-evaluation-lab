"""Compare unrounded dashboard metrics with independent, row-level SQLite queries."""

import argparse
import csv
import json
import math
import sqlite3
import subprocess
from contextlib import closing
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SQL = ROOT / "sql"
METRICS = (SQL / "metrics.sql").read_text(encoding="utf-8")
CASES = (SQL / "cases.sql").read_text(encoding="utf-8")
CELLS = ("tp", "fp", "tn", "fn")
RATES = ("accuracy", "precision", "recall", "f1", "workload")


def database():
    db = sqlite3.connect(":memory:")
    db.row_factory = sqlite3.Row
    db.executescript((SQL / "schema.sql").read_text(encoding="utf-8"))
    return db


def metrics(db, run_id, split, threshold):
    params = {"run_id": run_id, "split": split, "threshold": threshold}
    return dict(db.execute(METRICS, params).fetchone())


def check(key, actual, expected):
    for name in CELLS + RATES:
        value, target = actual[name], expected[name]
        if target is None:
            matches = value is None
        elif name in CELLS:
            matches = type(value) is int and value == target
        else:
            matches = type(value) in (float, int) and math.isclose(
                value, target, rel_tol=0, abs_tol=1e-12
            )
        if not matches:
            raise AssertionError(f"{key} {name}: got {value!r}, expected {target!r}")


def fixtures(db):
    # The same 50 urgent rows are used by both simulated strategies.
    for i in range(1000):
        case_id = f"fixture-{i:04d}"
        db.execute("INSERT INTO requests VALUES (?, 'fixture', '')", (case_id,))
        db.execute("INSERT INTO reference_labels VALUES (?, ?, '')", (case_id, i < 50))
        if i < 50:
            score = int(100 * math.pow(((i + 10) % 50 + 0.5) / 50, 1 / 2.32))
        else:
            score = int(100 * (1 - math.pow((i - 49.5) / 950, 0.2)))
        db.execute("INSERT INTO predictions VALUES ('validation', ?, ?)", (case_id, score))
        db.execute("INSERT INTO predictions VALUES ('routine', ?, 0)", (case_id,))
    return [("validation", "fixture", t) for t in range(101)] + [("routine", "fixture", 50)]


def test_sql(db):
    # Expected values are hand calculated, independent of the dashboard code.
    expected = {
        "validation": (40, 30, 920, 10, 0.96, 4 / 7, 0.8, 2 / 3, 0.07),
        "routine": (0, 0, 950, 50, 0.95, None, 0, 0, 0),
        "empty": (0, 0, 0, 0, None, None, None, None, None),
        "only_tn": (0, 0, 1, 0, 1, None, None, None, 0),
        "only_fp": (0, 1, 0, 0, 0, 0, None, 0, 1),
        "at_cutoff": (1, 0, 0, 0, 1, 1, 1, 1, 1),
    }
    db.executescript("""
        INSERT INTO predictions VALUES ('only_tn', 'fixture-0050', 49);
        INSERT INTO predictions VALUES ('only_fp', 'fixture-0050', 51);
        INSERT INTO predictions VALUES ('at_cutoff', 'fixture-0000', 50);
    """)
    for run_id, values in expected.items():
        key = (run_id, "fixture", 50)
        check(key, metrics(db, *key), dict(zip(CELLS + RATES, values)))
        for cell, count in zip(CELLS, values):
            params = dict(run_id=run_id, split="fixture", threshold=50, cell=cell)
            if len(db.execute(CASES, params).fetchall()) != count:
                raise AssertionError(f"Wrong case count for {run_id} {cell}")


def read_data(name):
    return json.loads((ROOT / "data" / f"{name}.json").read_text(encoding="utf-8-sig"))


def recordings(db):
    runs = read_data("recordings")["runs"]
    requests, labels = read_data("requests"), read_data("labels")
    ids = {row["id"] for row in requests}
    if not ids or {row["split"] for row in requests} != {"dev", "test"}:
        raise ValueError("Expected nonempty development and held-out splits")
    if {row["id"] for row in labels} != ids or any(type(row["urgent"]) is not bool for row in labels):
        raise ValueError("Each request must have a Boolean reference label")
    db.executemany("INSERT INTO requests VALUES (:id, :split, :text)", requests)
    db.executemany("INSERT INTO reference_labels VALUES (:id, :urgent, :rationale)", labels)
    keys = []
    for run in runs:
        name, rows = run["id"], run["predictions"]
        if name not in ("baseline", "llm") or {row["id"] for row in rows} != ids:
            raise ValueError(f"Unknown or incomplete recording: {name}")
        for row in rows:
            score = row["score"]
            if type(score) is not int or (name == "baseline" and score not in (0, 100)):
                raise ValueError(f"Invalid {name} score for {row['id']}")
            db.execute("INSERT INTO predictions VALUES (?, ?, ?)", (name, row["id"], score))
        thresholds = [50] if name == "baseline" else range(101)
        keys.extend((name, "dev", t) for t in thresholds)
        keys.append((name, "test", 50))
    return keys


def compare_dashboard(db, keys):
    raw = subprocess.check_output(["node", "scripts/metrics-export.mjs"], cwd=ROOT)
    pending = set(keys)
    for row in json.loads(raw):
        key = (row["runId"], row["split"], row["threshold"])
        if key not in pending:
            raise AssertionError(f"Unexpected or repeated dashboard result: {key}")
        pending.remove(key)
        check(key, row, metrics(db, *key))
    if pending:
        raise AssertionError(f"Missing {len(pending)} dashboard results, including {min(pending)}")
    print(f"SQLite matched all {len(keys)} dashboard results ({len(keys) - 102} recorded, 102 simulated).")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--self-test", action="store_true", help="Only run SQLite fixture and edge checks")
    parser.add_argument("--export", action="store_true", help="Write a clean exercise database after verification")
    args = parser.parse_args()
    with closing(database()) as checks:
        fixtures(checks)
        test_sql(checks)
        print("SQLite validation, zero denominators, threshold equality and case drilldowns passed.")
    if not args.self_test:
        with closing(database()) as connection:
            compare_dashboard(connection, fixtures(connection) + recordings(connection))
            if args.export:
                target = ROOT / "output" / "lab.sqlite"
                target.parent.mkdir(exist_ok=True)
                # City administrative categories are deliberately separate from the binary labels.
                with (ROOT / "examples/municipal/priorities.csv").open(newline="", encoding="utf-8") as f:
                    grouped = [dict(r, count=int(r["count"])) for r in csv.DictReader(f)]
                connection.executemany("INSERT INTO priorities VALUES (:category, :priority, :count)", grouped)
                totals = connection.execute("SELECT SUM(count), COUNT(DISTINCT category) FROM priorities").fetchone()
                if tuple(totals) != (440600, 124):
                    raise ValueError("Unexpected municipal data snapshot")
                target.with_name("municipal.json").write_text(json.dumps(grouped), encoding="utf-8")
                connection.commit()
                target.write_bytes(connection.serialize())
                print("Exported output/lab.sqlite without test-only runs.")
