package org.booklore.service.catalog;

import jakarta.persistence.EntityManager;
import jakarta.persistence.criteria.*;
import org.booklore.model.dto.Book;
import org.booklore.model.dto.BookLoreUser;
import org.booklore.model.dto.catalog.BookSearchResults;
import org.booklore.model.entity.BookEntity;
import org.booklore.model.entity.BookFileEntity;
import org.booklore.model.entity.BookMetadataEntity;
import org.booklore.service.book.BookService;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.util.List;

import static org.booklore.service.catalog.CatalogSql.LIKE_ESCAPE;
import static org.booklore.service.catalog.CatalogSql.escapeLike;

/**
 * The library search behind the top bar: one page of the books that match, found by the database, so the client need
 * not download the whole book list to search it.
 *
 * <p>Every word must match, each in any of: the title, subtitle, series and authors (all in {@code search_text}), a
 * category, or a file name. A text that is an ISBN also finds the book with that ISBN, in either form.
 *
 * <p>Content restrictions are applied in Java when the DTOs load, after the page is chosen, as in
 * {@link SeriesBooksService}: a restricted user's page can hold fewer books than its size, and the total is then an
 * upper bound.
 */
@Service
public class BookSearchService {

    public static final int DEFAULT_SIZE = 50;
    public static final int MAX_SIZE = 100;

    private final EntityManager entityManager;
    private final CatalogViewerResolver viewerResolver;
    private final BookService bookService;
    private final TransactionTemplate readOnlyTransaction;

    public BookSearchService(EntityManager entityManager, CatalogViewerResolver viewerResolver, BookService bookService,
                             PlatformTransactionManager transactionManager) {
        this.entityManager = entityManager;
        this.viewerResolver = viewerResolver;
        this.bookService = bookService;
        this.readOnlyTransaction = new TransactionTemplate(transactionManager);
        this.readOnlyTransaction.setReadOnly(true);
    }

    private record Matches(List<Long> ids, long total) {
    }

    /** Page {@code page}, from 0, of the books that match the text. A text without a word in it matches nothing. */
    public BookSearchResults search(BookLoreUser user, String text, int page, int size) {
        BookSearchQuery search = BookSearchQuery.parse(text);
        CatalogViewer viewer = viewerResolver.resolve(user);
        if (search.isEmpty() || viewer.seesNoBooks()) {
            return new BookSearchResults(0, page, size, List.of());
        }

        int offset = Math.multiplyExact(page, size);
        Matches matches = readOnlyTransaction.execute(status -> {
            List<Long> ids = entityManager.createQuery(idsQuery(viewer, search))
                    .setFirstResult(offset)
                    .setMaxResults(size)
                    .getResultList();
            // A page that is not full is the last one, unless it is empty because it lies past the last one
            boolean isLastPage = ids.size() < size && (page == 0 || !ids.isEmpty());
            return new Matches(ids, isLastPage ? (long) offset + ids.size() : countMatching(viewer, search));
        });
        return new BookSearchResults(matches.total(), page, size, bookService.getListViewBooks(user, matches.ids()));
    }

    /** The matching ids, best match first, then by title. */
    private CriteriaQuery<Long> idsQuery(CatalogViewer viewer, BookSearchQuery search) {
        CriteriaBuilder cb = entityManager.getCriteriaBuilder();
        CriteriaQuery<Long> query = cb.createQuery(Long.class);
        Root<BookEntity> book = query.from(BookEntity.class);
        Join<BookEntity, BookMetadataEntity> metadata = book.join("metadata");
        query.select(book.get("id"))
                .where(viewer.visible(cb, book), matches(cb, query, metadata, search))
                .orderBy(cb.asc(rank(cb, metadata, search)),
                        cb.asc(cb.lower(metadata.get("title"))),
                        cb.asc(book.get("id")));
        return query;
    }

    private long countMatching(CatalogViewer viewer, BookSearchQuery search) {
        CriteriaBuilder cb = entityManager.getCriteriaBuilder();
        CriteriaQuery<Long> query = cb.createQuery(Long.class);
        Root<BookEntity> book = query.from(BookEntity.class);
        Join<BookEntity, BookMetadataEntity> metadata = book.join("metadata");
        query.select(cb.count(book)).where(viewer.visible(cb, book), matches(cb, query, metadata, search));
        return entityManager.createQuery(query).getSingleResult();
    }

    /**
     * 0 for the ISBN asked for, 1 for the title asked for, then texts that begin with the phrase (search_text begins
     * with the title), hold it, or hold every word, and last the books found by a category or file name.
     */
    private static Expression<Integer> rank(CriteriaBuilder cb, Path<BookMetadataEntity> metadata, BookSearchQuery search) {
        Expression<String> text = searchText(cb, metadata);
        Expression<String> title = withoutApostrophes(cb, cb.lower(metadata.get("title")));
        String phrase = escapeLike(search.phrase());

        CriteriaBuilder.Case<Integer> rank = cb.selectCase();
        if (!search.isbns().isEmpty()) {
            rank = rank.when(hasIsbn(cb, metadata, search), 0);
        }
        return rank
                .when(cb.like(title, phrase, LIKE_ESCAPE), 1)
                .when(cb.like(text, phrase + "%", LIKE_ESCAPE), 2)
                .when(cb.like(text, "%" + phrase + "%", LIKE_ESCAPE), 3)
                .when(cb.and(search.words().stream().map(word -> contains(cb, text, word)).toArray(Predicate[]::new)), 4)
                .otherwise(5);
    }

    private static Predicate matches(CriteriaBuilder cb, CriteriaQuery<?> query, Path<BookMetadataEntity> metadata,
                                     BookSearchQuery search) {
        Predicate everyWord = cb.and(search.words().stream()
                .map(word -> matchesWord(cb, query, metadata, word))
                .toArray(Predicate[]::new));
        return search.isbns().isEmpty() ? everyWord : cb.or(hasIsbn(cb, metadata, search), everyWord);
    }

    /**
     * The subqueries do not depend on the book, so the database reads the small category table once per word instead
     * of the categories of every book. Authors are looked up too, although search_text holds them: renaming an author
     * does not rewrite the search text of their books.
     */
    private static Predicate matchesWord(CriteriaBuilder cb, CriteriaQuery<?> query, Path<BookMetadataEntity> metadata,
                                         String word) {
        Path<Long> bookId = metadata.get("bookId");
        return cb.or(
                contains(cb, searchText(cb, metadata), word),
                bookId.in(booksWithNamed(cb, query, "authors", word)),
                bookId.in(booksWithNamed(cb, query, "categories", word)),
                bookId.in(booksWithFileNamed(cb, query, word)));
    }

    private static Subquery<Long> booksWithNamed(CriteriaBuilder cb, CriteriaQuery<?> query, String collection, String word) {
        Subquery<Long> subquery = query.subquery(Long.class);
        Root<BookMetadataEntity> metadata = subquery.from(BookMetadataEntity.class);
        Expression<String> name = metadata.join(collection).get("name");
        return subquery.select(metadata.get("bookId"))
                .where(contains(cb, withoutApostrophes(cb, cb.lower(name)), word));
    }

    private static Subquery<Long> booksWithFileNamed(CriteriaBuilder cb, CriteriaQuery<?> query, String word) {
        Subquery<Long> subquery = query.subquery(Long.class);
        Root<BookFileEntity> file = subquery.from(BookFileEntity.class);
        return subquery.select(file.get("book").get("id"))
                .where(contains(cb, withoutApostrophes(cb, cb.lower(file.get("fileName"))), word));
    }

    private static Predicate hasIsbn(CriteriaBuilder cb, Path<BookMetadataEntity> metadata, BookSearchQuery search) {
        return cb.or(metadata.get("isbn13").in(search.isbns()), metadata.get("isbn10").in(search.isbns()));
    }

    private static Expression<String> searchText(CriteriaBuilder cb, Path<BookMetadataEntity> metadata) {
        return withoutApostrophes(cb, metadata.get("searchText"));
    }

    /** So that "enders game" finds "Ender's Game", whichever apostrophe the title is written with. */
    private static Expression<String> withoutApostrophes(CriteriaBuilder cb, Expression<String> text) {
        Expression<String> stripped = text;
        for (String apostrophe : List.of("'", "’")) {
            stripped = cb.function("replace", String.class, stripped, cb.literal(apostrophe), cb.literal(""));
        }
        return stripped;
    }

    private static Predicate contains(CriteriaBuilder cb, Expression<String> text, String word) {
        return cb.like(text, "%" + escapeLike(word) + "%", LIKE_ESCAPE);
    }
}
