package uatf.dss.authservice.adapter.out.persistence;

/** Builds {@code LIKE} patterns from user text. Pair the pattern with the {@link #ESCAPE} character. */
public final class LikePatterns {

    /** The escape character to pass to {@code CriteriaBuilder.like(expression, pattern, escape)}. */
    public static final char ESCAPE = '!';

    private LikePatterns() {
    }

    /** {@code %text%} where the user's {@code !}, {@code %} and {@code _} match literally. The text is trimmed. */
    public static String contains(String text) {
        String escaped = text.trim().replace("!", "!!").replace("%", "!%").replace("_", "!_");
        return "%" + escaped + "%";
    }
}
