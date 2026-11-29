package uatf.dss.authservice.application;

import org.junit.jupiter.api.Test;
import uatf.dss.authservice.application.service.TemporaryPasswordGenerator;

import java.util.HashSet;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;

class TemporaryPasswordGeneratorTest {

    private static final String AMBIGUOUS_OR_UNSAFE = "0Oo1lI|'\"`\\ ";
    private static final String SPECIAL = "!@#$%*-_+=?";

    private final TemporaryPasswordGenerator generator = new TemporaryPasswordGenerator();

    private static long count(String password, java.util.function.IntPredicate predicate) {
        return password.chars().filter(predicate).count();
    }

    private static long specials(String password) {
        return count(password, c -> SPECIAL.indexOf(c) >= 0);
    }

    @Test
    void defaultsToTwentyCharactersWithEveryClassAndNoAmbiguousCharacters() {
        for (int i = 0; i < 500; i++) {
            String password = generator.generate(null);

            assertThat(password).hasSize(20);
            assertThat(count(password, Character::isUpperCase)).isPositive();
            assertThat(count(password, Character::isLowerCase)).isPositive();
            assertThat(count(password, Character::isDigit)).isPositive();
            assertThat(specials(password)).isPositive();
            assertThat(password.chars().noneMatch(c -> AMBIGUOUS_OR_UNSAFE.indexOf(c) >= 0)).isTrue();
            assertThat(password.chars().allMatch(c -> Character.isLetterOrDigit(c) || SPECIAL.indexOf(c) >= 0)).isTrue();
        }
    }

    @Test
    void passwordsDoNotRepeat() {
        Set<String> seen = new HashSet<>();
        for (int i = 0; i < 200; i++) {
            seen.add(generator.generate(""));
        }
        assertThat(seen).hasSize(200);
    }

    @Test
    void policyRaisesTheLengthAndTheCharacterClasses() {
        String policy = "length(30) and upperCase(5) and lowerCase(6) and digits(7) and specialChars(4) "
                + "and notUsername and passwordHistory(3)";
        for (int i = 0; i < 100; i++) {
            String password = generator.generate(policy);

            assertThat(password).hasSize(30);
            assertThat(count(password, Character::isUpperCase)).isGreaterThanOrEqualTo(5);
            assertThat(count(password, Character::isLowerCase)).isGreaterThanOrEqualTo(6);
            assertThat(count(password, Character::isDigit)).isGreaterThanOrEqualTo(7);
            assertThat(specials(password)).isGreaterThanOrEqualTo(4);
        }
    }

    @Test
    void policyWithoutLengthKeepsTheDefaultAndGrowsWhenTheClassesNeedMoreRoom() {
        assertThat(generator.generate("digits(1)")).hasSize(20);
        assertThat(generator.generate("digits(30)")).hasSizeGreaterThanOrEqualTo(33);
    }

    @Test
    void maxLengthCapsTheDefaultLength() {
        for (int i = 0; i < 50; i++) {
            String password = generator.generate("length(8) and maxLength(12)");
            assertThat(password).hasSize(12);
            assertThat(count(password, Character::isDigit)).isPositive();
        }
    }

    @Test
    void parsesTheSupportedRulesAndIgnoresTheRest() {
        var policy = TemporaryPasswordGenerator.parse(
                "length(12) and maxLength(40) and upperCase(2) and lowerCase(3) and digits(4) and specialChars(5) "
                        + "and notUsername and notEmail and passwordHistory(5) and regexPattern(abc)");

        assertThat(policy).isEqualTo(new TemporaryPasswordGenerator.Policy(12, 40, 2, 3, 4, 5));
        assertThat(TemporaryPasswordGenerator.parse(null)).isEqualTo(TemporaryPasswordGenerator.Policy.NONE);
        assertThat(TemporaryPasswordGenerator.parse("  ")).isEqualTo(TemporaryPasswordGenerator.Policy.NONE);
        assertThat(TemporaryPasswordGenerator.parse("length(99999999999)"))
                .isEqualTo(TemporaryPasswordGenerator.Policy.NONE);
    }
}
