package uatf.dss.authservice.adapter.in.web;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import java.io.IOException;
import java.io.StringWriter;
import java.util.Arrays;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

class CsvWriterTest {

    private static String write(List<List<?>> rows, boolean bom) throws IOException {
        StringWriter out = new StringWriter();
        CsvWriter csv = new CsvWriter(out);
        if (bom) csv.writeBom();
        for (List<?> row : rows) csv.writeRow(row);
        csv.flush();
        return out.toString();
    }

    @Test
    void startsWithBomAndEndsLinesWithCrlf() throws IOException {
        assertThat(write(List.of(List.of("Nombre", "Valor"), List.of("a", "b")), true))
                .isEqualTo("﻿Nombre,Valor\r\na,b\r\n");
    }

    @Test
    void quotesCommasQuotesAndLineBreaks() throws IOException {
        assertThat(write(List.of(List.of("a,b", "dice \"hola\"\nadiós")), false))
                .isEqualTo("\"a,b\",\"dice \"\"hola\"\"\nadiós\"\r\n");
    }

    @ParameterizedTest
    @ValueSource(strings = {"=SUM(A1)", "+1", "-1", "@cmd", "\tx", "\rx"})
    void neutralizesCellsThatLookLikeFormulas(String value) {
        assertThat(CsvWriter.neutralize(value)).isEqualTo("'" + value);
        assertThat(CsvWriter.escape(value)).contains("'" + value.charAt(0));
    }

    @Test
    void leavesNormalCellsAloneAndTurnsNullIntoEmpty() throws IOException {
        assertThat(CsvWriter.neutralize("hola=1")).isEqualTo("hola=1");
        assertThat(write(List.of(Arrays.asList("x", null, 3)), false)).isEqualTo("x,,3\r\n");
    }

    @Test
    void neutralizesBeforeQuoting() throws IOException {
        assertThat(write(List.of(List.of("=A1,B1", "")), false)).isEqualTo("\"'=A1,B1\",\r\n");
    }

    @Test
    void quotesEdgeWhitespace() {
        assertThat(CsvWriter.escape(" a")).isEqualTo("\" a\"");
        assertThat(CsvWriter.escape("a ")).isEqualTo("\"a \"");
    }
}
