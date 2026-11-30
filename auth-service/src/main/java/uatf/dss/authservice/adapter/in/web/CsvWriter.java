package uatf.dss.authservice.adapter.in.web;

import java.io.IOException;
import java.io.Writer;
import java.util.List;

/**
 * Minimal CSV writer for administrative exports: UTF-8 BOM, {@code ,} separator, RFC 4180 quoting and CRLF line
 * ends. Cells that a spreadsheet would read as a formula (starting with {@code =}, {@code +}, {@code -},
 * {@code @}, TAB or CR) are prefixed with {@code '}; same rule as {@code neutralizeFormula} in the design
 * system's {@code csv.ts}.
 */
public final class CsvWriter {

    private static final char BOM = '﻿';
    private static final String CRLF = "\r\n";

    private final Writer out;

    public CsvWriter(Writer out) {
        this.out = out;
    }

    /** Writes the byte order mark; call once, before the header row. */
    public CsvWriter writeBom() throws IOException {
        out.write(BOM);
        return this;
    }

    public CsvWriter writeRow(List<?> cells) throws IOException {
        StringBuilder line = new StringBuilder();
        for (int i = 0; i < cells.size(); i++) {
            if (i > 0) line.append(',');
            line.append(escape(cells.get(i)));
        }
        line.append(CRLF);
        out.write(line.toString());
        return this;
    }

    public void flush() throws IOException {
        out.flush();
    }

    /** Neutralizes spreadsheet formulas. {@code null} becomes the empty string. */
    static String neutralize(String value) {
        if (value == null || value.isEmpty()) return "";
        char first = value.charAt(0);
        return first == '=' || first == '+' || first == '-' || first == '@' || first == '\t' || first == '\r'
                ? "'" + value
                : value;
    }

    /** Neutralizes, then quotes when the cell holds a separator, a quote, a line break or edge whitespace. */
    static String escape(Object cell) {
        String value = neutralize(cell == null ? null : String.valueOf(cell));
        boolean quote = value.indexOf(',') >= 0 || value.indexOf('"') >= 0 || value.indexOf('\n') >= 0
                || value.indexOf('\r') >= 0
                || (!value.isEmpty() && (Character.isWhitespace(value.charAt(0))
                        || Character.isWhitespace(value.charAt(value.length() - 1))));
        return quote ? '"' + value.replace("\"", "\"\"") + '"' : value;
    }
}
