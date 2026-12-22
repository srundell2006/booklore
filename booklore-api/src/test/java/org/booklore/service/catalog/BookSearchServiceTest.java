package org.booklore.service.catalog;

import org.booklore.model.dto.Book;
import org.booklore.model.dto.BookLoreUser;
import org.booklore.model.dto.catalog.BookSearchResults;
import org.booklore.model.entity.*;
import org.booklore.model.enums.BookFileType;
import org.booklore.model.enums.ContentRestrictionType;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

import java.time.Instant;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

class BookSearchServiceTest extends CatalogDatabaseTest {

    private static final Instant NOW = Instant.parse("2026-12-22T12:00:00Z");

    @Autowired
    private BookSearchService searchService;

    private LibraryEntity fiction;
    private LibraryEntity hidden;
    private BookLoreUserEntity readerUser;
    private BookLoreUser reader;
    private BookLoreUser admin;

    @BeforeEach
    void users() {
        fiction = library("fiction", BookFileType.EPUB);
        hidden = library("hidden", BookFileType.EPUB);
        readerUser = user("reader");
        reader = viewer(readerUser, false, fiction);
        admin = viewer(user("admin"), true);
    }

    private BookEntity byAuthor(String title, String series, String... authors) {
        BookEntity book = book(fiction, title, NOW);
        BookMetadataEntity metadata = book.getMetadata();
        metadata.setSeriesName(series);
        metadata.setAuthors(new ArrayList<>());
        for (String name : authors) {
            AuthorEntity author = AuthorEntity.builder().name(name).build();
            em.persist(author);
            metadata.getAuthors().add(author);
        }
        metadata.updateSearchText();
        em.flush();
        return book;
    }

    private BookSearchResults search(BookLoreUser user, String text, int page, int size) {
        em.flush();
        em.clear();
        return searchService.search(user, text, page, size);
    }

    private List<String> titles(BookLoreUser user, String text) {
        BookSearchResults results = search(user, text, 0, 50);
        assertThat(results.total()).as("total for " + text).isEqualTo(results.books().size());
        return results.books().stream().map(Book::getMetadata).map(metadata -> metadata.getTitle()).toList();
    }

    @Test
    void everyWordMustMatchInAnyFieldAndOrder() {
        byAuthor("You & Me", null, "Tal Bauer");
        byAuthor("The Night Of", null, "Tal Bauer");
        byAuthor("Leviathan Wakes", "The Expanse", "James S. A. Corey");

        assertThat(titles(reader, "bauer")).containsExactly("The Night Of", "You & Me");
        assertThat(titles(reader, "You & Me Tal Bauer")).containsExactly("You & Me");
        assertThat(titles(reader, "Bauer, Tal: you me")).containsExactly("You & Me");
        assertThat(titles(reader, "expanse corey")).containsExactly("Leviathan Wakes");
        assertThat(titles(reader, "J.S.A. Corey")).containsExactly("Leviathan Wakes");
        assertThat(titles(reader, "bauer corey")).isEmpty();
    }

    @Test
    void caseAccentsApostrophesAndHyphensDoNotMatter() {
        byAuthor("Ender's Game", null, "Orson Scott Card");
        byAuthor("Ender’s Shadow", null, "Orson Scott Card");
        byAuthor("Les Misérables", null, "Victor Hugo");
        byAuthor("Spider-Man", null, "Stan Lee");

        for (String text : List.of("enders", "ENDER'S", "ender’s")) {
            assertThat(titles(reader, text)).as(text).containsExactly("Ender's Game", "Ender’s Shadow");
        }
        assertThat(titles(reader, "miserables")).containsExactly("Les Misérables");
        assertThat(titles(reader, "MISÉRABLES")).containsExactly("Les Misérables");
        assertThat(titles(reader, "spider man")).containsExactly("Spider-Man");
        assertThat(titles(reader, "spider-man")).containsExactly("Spider-Man");
    }

    @Test
    void theBestMatchComesFirst() {
        file(byAuthor("A file name", null, "Someone"), "dune.epub", BookFileType.EPUB, true);
        byAuthor("Children of Dune", "Dune", "Frank Herbert");
        byAuthor("Dune Messiah", "Dune", "Frank Herbert");
        byAuthor("Dune", "Dune", "Frank Herbert");

        assertThat(titles(reader, "dune")).containsExactly("Dune", "Dune Messiah", "Children of Dune", "A file name");
    }

    @Test
    void categoriesAndFileNamesAreSearched() {
        BookEntity book = byAuthor("Plain", null, "Someone");
        CategoryEntity category = CategoryEntity.builder().name("Space Opera").build();
        em.persist(category);
        book.getMetadata().setCategories(new HashSet<>(List.of(category)));
        file(book, "Odd_File-Name.epub", BookFileType.EPUB, true);

        assertThat(titles(reader, "opera")).containsExactly("Plain");
        assertThat(titles(reader, "odd name someone")).containsExactly("Plain");
    }

    @Test
    void anAuthorRenamedSinceTheSearchTextWasWrittenIsFound() {
        BookEntity book = byAuthor("Plain", null, "Old Name");
        em.flush();
        jdbcTemplate.update("UPDATE author SET name = 'Fresh Pseudonym' WHERE id = ?",
                book.getMetadata().getAuthors().getFirst().getId());

        assertThat(titles(reader, "pseudonym")).containsExactly("Plain");
    }

    @Test
    void anIsbnIsFoundInEitherFormWithOrWithoutHyphens() {
        BookEntity thirteen = byAuthor("Thirteen", null);
        thirteen.getMetadata().setIsbn13("9780306406157");
        BookEntity ten = byAuthor("Ten", null);
        ten.getMetadata().setIsbn10("080442957X");

        for (String text : List.of("9780306406157", "978-0-306-40615-7", "0306406152", "ISBN: 0-306-40615-2")) {
            assertThat(titles(reader, text)).as(text).containsExactly("Thirteen");
        }
        assertThat(titles(reader, "080442957x")).containsExactly("Ten");
        assertThat(titles(reader, "9780804429573")).containsExactly("Ten");
    }

    @Test
    void wildcardsAreLiteralAndATextWithoutAWordFindsNothing() {
        byAuthor("Plain", null, "Someone");

        for (String text : new String[]{null, "", "  ", "%", "_", "?!", "p%n", "pl_in"}) {
            assertThat(titles(reader, text)).as(String.valueOf(text)).isEmpty();
        }
    }

    @Test
    void onlyBooksTheUserCanSeeAreFound() {
        byAuthor("Saga seen", null);
        deleted(byAuthor("Saga deleted", null));
        book(hidden, "Saga elsewhere", NOW);

        assertThat(titles(reader, "saga")).containsExactly("Saga seen");
        assertThat(titles(admin, "saga")).containsExactly("Saga elsewhere", "Saga seen");
        assertThat(titles(viewer(user("nobody"), false), "saga")).isEmpty();
    }

    @Test
    void contentRestrictionsHideBooks() {
        byAuthor("Saga seen", null);
        tag(byAuthor("Saga restricted", null), "adult");
        restrict(readerUser, ContentRestrictionType.TAG, "adult");

        assertThat(search(reader, "saga", 0, 50).books()).extracting(book -> book.getMetadata().getTitle())
                .containsExactly("Saga seen");
    }

    @Test
    void pagesCoverEveryMatchOnceAndEachHasTheTotal() {
        for (int i = 0; i < 5; i++) byAuthor("Saga " + i, null);

        List<String> seen = new ArrayList<>();
        for (int page = 0; page < 3; page++) {
            BookSearchResults results = search(reader, "saga", page, 2);
            assertThat(results.total()).as("total on page " + page).isEqualTo(5);
            assertThat(results.page()).isEqualTo(page);
            results.books().forEach(book -> seen.add(book.getMetadata().getTitle()));
        }
        assertThat(seen).containsExactly("Saga 0", "Saga 1", "Saga 2", "Saga 3", "Saga 4");

        BookSearchResults pastTheEnd = search(reader, "saga", 9, 2);
        assertThat(pastTheEnd.total()).isEqualTo(5);
        assertThat(pastTheEnd.books()).isEmpty();
    }
}
