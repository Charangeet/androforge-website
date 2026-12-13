export function csvRow(values: unknown[]) {
  return values.map((value) => {
    const cell = String(value ?? "");
    const safe = /^[\u0000-\u0020]*[=+\-@]|^[\t\r\n]/.test(cell) ? "'" + cell : cell;
    return '"' + safe.replaceAll('"', '""') + '"';
  }).join(",") + "\r\n";
}
