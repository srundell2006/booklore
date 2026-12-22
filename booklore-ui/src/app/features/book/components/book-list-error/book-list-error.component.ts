import {Component, inject, input} from '@angular/core';
import {Button} from 'primeng/button';
import {TranslocoPipe} from '@jsverse/transloco';
import {BookService} from '../../service/book.service';

/** Shown by a page in place of its books when the book list could not be downloaded (BookService.bookListFailed$). */
@Component({
  selector: 'app-book-list-error',
  standalone: true,
  imports: [Button, TranslocoPipe],
  template: `
    <div class="book-list-error" role="alert">
      <p>{{ messageKey() | transloco }}</p>
      <p-button
        [label]="'common.retry' | transloco"
        icon="pi pi-refresh"
        severity="secondary"
        outlined
        (onClick)="retry()">
      </p-button>
    </div>
  `,
  styles: `
    .book-list-error {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 1rem;
      padding: 3rem 1rem;
      text-align: center;
      font-weight: 500;
      color: var(--text-color);
    }
  `
})
export class BookListErrorComponent {
  private readonly bookService = inject(BookService);

  readonly messageKey = input('book.browser.labels.failedLibrary');

  retry(): void {
    this.bookService.retryBooks();
  }
}
