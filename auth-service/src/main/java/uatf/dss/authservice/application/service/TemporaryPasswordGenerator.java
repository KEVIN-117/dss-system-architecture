package uatf.dss.authservice.application.service;

import java.security.SecureRandom;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Generates random temporary passwords (IAM-027) with a {@link SecureRandom}. The alphabet has no ambiguous
 * characters ({@code 0 O o 1 l I |}), quotes, backslashes or spaces. Every password has at least one uppercase letter,
 * one lowercase letter, one digit and one special character, and honours the length and character-class rules of the
 * realm's password policy. Rules that randomness already satisfies ({@code notUsername}, {@code passwordHistory}, ...)
 * are ignored.
 */
public class TemporaryPasswordGenerator {

    public static final int DEFAULT_LENGTH = 20;
    static final int HARD_MAX_LENGTH = 128;

    static final String UPPER = "ABCDEFGHJKLMNPQRSTUVWXYZ";
    static final String LOWER = "abcdefghijkmnpqrstuvwxyz";
    static final String DIGITS = "23456789";
    static final String SPECIAL = "!@#$%*-_+=?";

    private static final Pattern RULE = Pattern.compile("(\\w+)\\((\\d+)\\)");

    /** Minimums taken from the policy; {@code 0} means "no rule". {@code maxLength == 0} means unbounded. */
    public record Policy(int length, int maxLength, int upperCase, int lowerCase, int digits, int specialChars) {
        public static final Policy NONE = new Policy(0, 0, 0, 0, 0, 0);
    }

    private final SecureRandom random;

    public TemporaryPasswordGenerator() {
        this(new SecureRandom());
    }

    TemporaryPasswordGenerator(SecureRandom random) {
        this.random = random;
    }

    /** @param passwordPolicy the realm's {@code passwordPolicy} string; {@code null} or blank when there is none */
    public String generate(String passwordPolicy) {
        Policy policy = parse(passwordPolicy);
        int upper = Math.max(1, policy.upperCase());
        int lower = Math.max(1, policy.lowerCase());
        int digits = Math.max(1, policy.digits());
        int special = Math.max(1, policy.specialChars());
        int required = upper + lower + digits + special;

        int length = Math.max(DEFAULT_LENGTH, policy.length());
        if (policy.maxLength() > 0) {
            length = Math.min(length, policy.maxLength());
        }
        length = Math.min(Math.max(length, required), Math.max(HARD_MAX_LENGTH, required));

        char[] password = new char[length];
        int index = 0;
        index = fill(password, index, UPPER, upper);
        index = fill(password, index, LOWER, lower);
        index = fill(password, index, DIGITS, digits);
        index = fill(password, index, SPECIAL, special);
        fill(password, index, UPPER + LOWER + DIGITS + SPECIAL, length - index);
        shuffle(password);
        return new String(password);
    }

    /** Reads {@code length}, {@code maxLength}, {@code upperCase}, {@code lowerCase}, {@code digits}, {@code specialChars}. */
    public static Policy parse(String passwordPolicy) {
        if (passwordPolicy == null || passwordPolicy.isBlank()) {
            return Policy.NONE;
        }
        int length = 0;
        int maxLength = 0;
        int upper = 0;
        int lower = 0;
        int digits = 0;
        int special = 0;
        Matcher matcher = RULE.matcher(passwordPolicy);
        while (matcher.find()) {
            int value;
            try {
                value = Integer.parseInt(matcher.group(2));
            } catch (NumberFormatException tooBig) {
                continue;
            }
            switch (matcher.group(1)) {
                case "length" -> length = value;
                case "maxLength" -> maxLength = value;
                case "upperCase" -> upper = value;
                case "lowerCase" -> lower = value;
                case "digits" -> digits = value;
                case "specialChars" -> special = value;
                default -> {
                    // notUsername, passwordHistory, regexPattern...: not representable here.
                }
            }
        }
        return new Policy(length, maxLength, upper, lower, digits, special);
    }

    private int fill(char[] target, int from, String alphabet, int count) {
        for (int i = 0; i < count; i++) {
            target[from + i] = alphabet.charAt(random.nextInt(alphabet.length()));
        }
        return from + count;
    }

    /** Fisher-Yates with the secure generator. */
    private void shuffle(char[] chars) {
        for (int i = chars.length - 1; i > 0; i--) {
            int j = random.nextInt(i + 1);
            char swap = chars[i];
            chars[i] = chars[j];
            chars[j] = swap;
        }
    }
}
