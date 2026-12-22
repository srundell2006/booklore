package org.booklore.model.dto.catalog;

import org.booklore.model.dto.Book;

import java.util.List;

/**
 * @param total how many books match, over all pages
 * @param page  the page returned, from 0
 * @param size  how many books a page holds
 * @param books the page's books, best match first, each the list-view DTO {@code GET /api/v1/books} streams
 */
public record BookSearchResults(long total, int page, int size, List<Book> books) {
}
