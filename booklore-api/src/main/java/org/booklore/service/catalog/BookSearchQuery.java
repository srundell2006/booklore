package org.booklore.service.catalog;

import org.booklore.util.BookUtils;

import java.util.Arrays;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * What a user typed in the search box, reduced to what the search compares.
 *
 * @param phrase the whole text, normalized as {@code book_metadata.search_text} is and without apostrophes
 * @param words  the phrase's words; a book must match every one of them, in any order
 * @param isbns  when the text is an ISBN, that ISBN and its other form (ISBN-10 or ISBN-13); otherwise empty
 */
record BookSearchQuery(String phrase, List<String> words, Set<String> isbns) {

    static final int MAX_LENGTH = 200;
    static final int MAX_WORDS = 12;

    private static final Pattern APOSTROPHES = Pattern.compile("['‘’ʼ]");
    private static final Pattern NOT_IN_A_WORD = Pattern.compile("[^\\p{L}\\p{N}\\p{M}]+");
    private static final Pattern ISBN_PREFIX = Pattern.compile("(?i)^\\s*isbn(?:-?1[03])?[:\\s]+");
    private static final Pattern ISBN_SEPARATORS = Pattern.compile("[\\s\\p{Pd}]+");
    private static final Pattern ISBN = Pattern.compile("\\d{9}[\\dX]|\\d{13}");

    static BookSearchQuery parse(String text) {
        String typed = text == null ? "" : text.substring(0, Math.min(text.length(), MAX_LENGTH));
        String phrase = BookUtils.normalizeForSearch(APOSTROPHES.matcher(typed).replaceAll(""));
        List<String> words = Arrays.stream(NOT_IN_A_WORD.split(phrase))
                .filter(word -> !word.isEmpty())
                .distinct()
                .limit(MAX_WORDS)
                .toList();
        return new BookSearchQuery(phrase, words, isbns(typed));
    }

    /** Nothing to look for: blank, or punctuation only. */
    boolean isEmpty() {
        return words.isEmpty();
    }

    private static Set<String> isbns(String typed) {
        String compact = ISBN_SEPARATORS.matcher(ISBN_PREFIX.matcher(typed).replaceFirst("")).replaceAll("").toUpperCase();
        if (!ISBN.matcher(compact).matches()) {
            return Set.of();
        }
        Set<String> isbns = new LinkedHashSet<>();
        isbns.add(compact);
        String otherForm = compact.length() == 10 ? BookUtils.isbn10To13(compact) : BookUtils.isbn13to10(compact);
        if (otherForm != null) {
            isbns.add(otherForm);
        }
        return isbns;
    }
}
