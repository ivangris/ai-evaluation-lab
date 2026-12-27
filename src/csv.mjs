// Quote fields and prevent formula execution when a result is opened in a spreadsheet.
export function csv(rows) {
  return rows
    .map((values) =>
      values
        .map((v) => {
          const raw = String(v ?? '')
          const literal = /^[\s\uFEFF]*[=+@\-＝＋＠－]/u.test(raw) ? "'" + raw : raw
          return '"' + literal.replaceAll('"', '""') + '"'
        })
        .join(','),
    )
    .join('\r\n')
}
