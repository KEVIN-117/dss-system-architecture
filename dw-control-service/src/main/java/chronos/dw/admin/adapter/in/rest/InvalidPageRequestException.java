package chronos.dw.admin.adapter.in.rest;

/**
 * The {@code page} or {@code size} of a list request is not valid. It is an {@link IllegalArgumentException}, so
 * anything that handles that one still answers 400; {@code ApiExceptionHandler} gives this one its own message
 * because it only names the parameter and the valid range.
 */
public class InvalidPageRequestException extends IllegalArgumentException {

    public InvalidPageRequestException(String message) {
        super(message);
    }

    public InvalidPageRequestException(String message, Throwable cause) {
        super(message, cause);
    }
}
