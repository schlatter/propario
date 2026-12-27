/**
 * Spreadsheets run a cell of a csv that starts with = + - @ as a formula; a leading ' keeps it text.
 * Cells written with it lose it again when the file is read (`withoutGuard`).
 */
export const guarded = (s: string) => (/^'*[=+\-@\t\r]/.test(s) ? `'${s}` : s)

export const withoutGuard = (s: string) => (/^'+[=+\-@\t\r]/.test(s) ? s.slice(1) : s)
