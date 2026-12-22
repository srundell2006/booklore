import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {TestBed} from '@angular/core/testing';
import {provideNoopAnimations} from '@angular/platform-browser/animations';
import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {provideRouter} from '@angular/router';
import {MessageService} from 'primeng/api';
import {TranslocoTestingModule} from '@jsverse/transloco';
import {NEVER, of} from 'rxjs';
import {SeriesBrowserComponent} from '../../../series-browser/components/series-browser/series-browser.component';
import {BookBrowserEntityService} from '../book-browser/book-browser-entity.service';
import {EntityType} from '../book-browser/book-browser.component';
import {BookService} from '../../service/book.service';
import {LibraryService} from '../../service/library.service';
import {ShelfService} from '../../service/shelf.service';
import {MagicShelfService} from '../../../magic-shelf/service/magic-shelf.service';
import {UserService} from '../../../settings/user-management/user.service';
import {AuthService} from '../../../../shared/service/auth.service';
import {API_CONFIG} from '../../../../core/config/api-config';
import {Book} from '../../model/book.model';
import {BookState} from '../../model/state/book-state.model';
import {SortDirection} from '../../model/sort.model';

const BOOKS_URL = `${API_CONFIG.BASE_URL}/api/v1/books`;
const FAILED = 'Failed to load the books';

const translations = {
  book: {browser: {labels: {failedLibrary: FAILED}}},
  common: {retry: 'Retry'},
  seriesBrowser: {noSeriesFound: 'No series found'}
};

const book = (id: number, libraryId = 1) => ({id, libraryId, metadata: {bookId: id, title: `Book ${id}`}}) as Book;

describe('Pages after a failed download of the book list', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [TranslocoTestingModule.forRoot({langs: {en: translations}, translocoConfig: {availableLangs: ['en'], defaultLang: 'en'}})],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideNoopAnimations(),
        {provide: AuthService, useValue: {token$: of('token')}},
        {provide: MessageService, useValue: {add: vi.fn()}},
        {provide: UserService, useValue: {userState$: NEVER, getCurrentUser: () => null}},
        {provide: LibraryService, useValue: {}},
        {provide: ShelfService, useValue: {}},
        {provide: MagicShelfService, useValue: {}},
      ]
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    http.verify();
  });

  const fail = () => http.expectOne(BOOKS_URL).error(new ProgressEvent('error'));

  it('should show the error with a retry on the series page, not an empty library, and not loop', async () => {
    const fixture = TestBed.createComponent(SeriesBrowserComponent);
    const text = () => (fixture.nativeElement as HTMLElement).textContent ?? '';
    const retry = () => (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('app-book-list-error button');
    fixture.detectChanges();
    expect(retry()).toBeNull();

    fail();
    for (let i = 0; i < 3; i++) {
      fixture.changeDetectorRef.markForCheck();
      fixture.detectChanges();
      await fixture.whenStable();
    }
    expect(text()).toContain(FAILED);
    expect(text()).not.toContain('No series found');
    http.expectNone(BOOKS_URL);

    retry()!.click();
    http.expectOne(BOOKS_URL).flush([book(1)]);
    fixture.changeDetectorRef.markForCheck();
    fixture.detectChanges();
    expect(retry()).toBeNull();
    expect(text()).toContain('No series found');
  });

  it('should still show only the books of the library after a failed refresh', () => {
    const states: BookState[] = [];
    const subscription = TestBed.inject(BookBrowserEntityService)
      .fetchBooksByEntity(1, EntityType.LIBRARY, {field: 'title', direction: SortDirection.ASCENDING, label: 'Title'})
      .subscribe(state => states.push(state));
    http.expectOne(BOOKS_URL).flush([book(1, 1), book(2, 2)]);

    TestBed.inject(BookService).refreshBooks();
    fail();

    expect(states.at(-1)!.error).toBeTruthy();
    expect(states.at(-1)!.books?.map(b => b.id)).toEqual([1]);
    subscription.unsubscribe();
  });

  it('should tell a failed list of unshelved books from an empty one', () => {
    const states: BookState[] = [];
    const subscription = TestBed.inject(BookBrowserEntityService)
      .fetchUnshelvedBooks({field: 'title', direction: SortDirection.ASCENDING, label: 'Title'})
      .subscribe(state => states.push(state));
    fail();

    expect(states.at(-1)).toMatchObject({books: null, loaded: false});
    expect(states.at(-1)!.error).toBeTruthy();
    subscription.unsubscribe();
  });
});
