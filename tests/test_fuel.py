"""Offline weekly fuel benchmark checks. Workbooks are in-memory fixtures."""

from contextlib import redirect_stdout
from datetime import datetime, timedelta, timezone
from io import BytesIO, StringIO
from unittest import TestCase
from zipfile import ZipFile

from scripts import fuel


NOW = datetime(2026, 12, 23, 12, tzinfo=timezone.utc)


def workbook(url):
    gasoline = "mogas" in url
    price = "Average_Price_All_Formulations" if gasoline else "Average_Price_On_Highway_Diesel"
    row = [
        '<c r="A2"><v>46377</v></c>',
        '<c r="B2" t="s"><v>3</v></c>',
        '<c r="H2"><v>3.2549999999999999</v></c>',
    ]
    if gasoline:
        row.append('<c r="C2" t="s"><v>5</v></c>')
    headers = ["Date", "Geographic_Area", price, "Texas" if gasoline else fuel.GULF, "Grade", "Regular"]
    sheet = (
        '<worksheet><sheetData><row><c r="A1" t="s"><v>0</v></c>'
        '<c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>4</v></c>'
        '<c r="H1" t="s"><v>2</v></c></row><row>'
        + "".join(row)
        + "</row></sheetData></worksheet>"
    )
    data = BytesIO()
    with ZipFile(data, "w") as book:
        book.writestr("xl/workbook.xml", "<workbook/>")
        book.writestr("xl/sharedStrings.xml",
                      "<sst>" + "".join(f"<si><t>{v}</t></si>" for v in headers) + "</sst>")
        book.writestr("xl/worksheets/sheet1.xml", sheet)
    return data.getvalue()


def gasoline(serial, price, grade="Regular"):
    return {"Date": str(serial), "Geographic_Area": "Texas", "Grade": grade,
            "Average_Price_Conventional_Areas": "9.991", "Average_Price_All_Formulations": price}


class FuelChecks(TestCase):
    def test_latest_regular_all_formulations_only(self):
        rows = [gasoline(46377, "3.631"), gasoline(46370, "3.251"),
                gasoline(46377, "4.901", "AllGrades"), gasoline(46384, "9.999")]
        self.assertEqual(fuel.prices(rows, "gasoline", NOW.date()), {"Texas": ("2026-12-21", 3.631)})
        self.assertEqual(fuel.prices(rows, "diesel", NOW.date()), {})
        self.assertEqual(fuel.prices(rows, "gasoline", (NOW + timedelta(days=25)).date()), {})

    def test_invalid_or_withheld_newest_price_does_not_promote_older_row(self):
        for v in ("W", "NA", "NaN", "-1", "0", "Infinity", "2.4435", "111"):
            rows = [gasoline(46370, "3.251"), gasoline(46377, v)]
            self.assertEqual(fuel.prices(rows, "gasoline", NOW.date()), {})
        with self.assertRaises(ValueError):
            fuel.prices([gasoline(46377, "2.341"), gasoline(46377, "2.351")], "gasoline", NOW.date())

    def test_missing_geography_does_not_inherit_neighboring_prices(self):
        data = fuel.update({}, workbook, NOW)["cities"]
        self.assertEqual(data["elpaso"]["gasoline"]["price"], 3.255)
        self.assertEqual(data["austin"]["gasoline"]["area"], "Texas")
        self.assertIsNone(data["houston"]["gasoline"])
        self.assertEqual(data["houston"]["diesel"]["area"], "Gulf Coast (PADD 3)")
        self.assertIsNone(data["sf"]["diesel"])
        self.assertIsNone(data["dc"]["gasoline"])

    def test_failed_download_retains_checked_date_and_expires_after_two_weeks(self):
        data = fuel.update({}, workbook, NOW)
        with redirect_stdout(StringIO()):
            fallback = fuel.update(data, lambda _: b"unavailable", NOW + timedelta(days=12))
            expired = fuel.update(fallback, lambda _: b"unavailable", NOW + timedelta(days=13))
        self.assertEqual(fallback["cities"]["elpaso"]["gasoline"],
                         {**data["cities"]["elpaso"]["gasoline"], "cached": True})
        self.assertIsNone(expired["cities"]["elpaso"]["gasoline"])

    def test_offline_validation_rejects_wrong_area_unexpected_fields_and_bad_dates(self):
        for k, v in (("area", "Houston"), ("added", "extra"), ("date", "2026-12-28"),
                     ("price", True), ("checked", "2026-12-23T12:00:00")):
            data = fuel.update({}, workbook, NOW)
            data["cities"]["elpaso"]["gasoline"][k] = v
            with self.assertRaises(ValueError):
                fuel.validate(data)
