import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {TestBed} from '@angular/core/testing';
import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting, TestRequest} from '@angular/common/http/testing';
import {Router} from '@angular/router';
import {MessageService} from 'primeng/api';
import {TranslocoService} from '@jsverse/transloco';
import {BehaviorSubject, Subscription} from 'rxjs';
import {BOOK_LIST_RETRY_COOLDOWN_MS, BookService} from './book.service';
import {BookStateService} from './book-state.service';
import {AuthService} from '../../../shared/service/auth.service';
import {API_CONFIG} from '../../../core/config/api-config';
import {Book} from '../model/book.model';

const BOOKS_URL = `${API_CONFIG.BASE_URL}/api/v1/books`;
const LOGGED_OUT = {books: null, loaded: true, error: null};

const book = (id: number) => ({id, libraryId: 1, metadata: {bookId: id, title: `Book ${id}`}}) as Book;

describe('BookService: a failed download of the list', () => {
  let service: BookService;
  let state: BookStateService;
  let http: HttpTestingController;
  let token$: BehaviorSubject<string | null>;
  let subscriptions: Subscription;

  beforeEach(() => {
    vi.useFakeTimers();
    token$ = new BehaviorSubject<string | null>('token');
    subscriptions = new Subscription();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        {provide: AuthService, useValue: {token$}},
        {provide: MessageService, useValue: {add: vi.fn()}},
        {provide: Router, useValue: {navigate: vi.fn()}},
        {provide: TranslocoService, useValue: {translate: (key: string) => key}},
      ]
    });
    service = TestBed.inject(BookService);
    state = TestBed.inject(BookStateService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    subscriptions.unsubscribe();
    // Also runs what rxjs reports asynchronously, such as an error nobody handled
    vi.runAllTimers();
    vi.useRealTimers();
    http.verify();
  });

  const subscribe = () => subscriptions.add(service.bookState$.subscribe());
  const expectListRequest = (): TestRequest => http.expectOne(BOOKS_URL);
  const drop = (request: TestRequest) => request.error(new ProgressEvent('error'));
  const ids = () => state.getCurrentBookState().books?.map(b => b.id);

  it('should download again for a later subscriber', () => {
    subscribe();
    drop(expectListRequest());
    expect(state.getCurrentBookState().books).toBeNull();
    expect(state.getCurrentBookState().error).toBeTruthy();

    vi.advanceTimersByTime(BOOK_LIST_RETRY_COOLDOWN_MS);
    subscribe();
    expect(state.getCurrentBookState()).toEqual({books: null, loaded: false, error: null});
    expectListRequest().flush([book(1), book(2)]);

    expect(ids()).toEqual([1, 2]);
    expect(state.getCurrentBookState().error).toBeNull();
  });

  it('should not present a failed first download as a loaded list', () => {
    subscribe();
    drop(expectListRequest());

    expect(state.getCurrentBookState().loaded).toBe(false);
  });

  it('should download again at once when asked to, also while a page already subscribes', () => {
    subscribe();
    drop(expectListRequest());

    service.retryBooks();
    service.retryBooks();
    expectListRequest().flush([book(1)]);

    expect(ids()).toEqual([1]);
  });

  it('should not loop while the server keeps failing', () => {
    // A page that shows something else after a failure, and so subscribes again right after each one
    subscriptions.add(service.bookState$.subscribe(current => {
      if (!current.error) return;
      subscribe();
      setTimeout(() => subscribe());
    }));
    drop(expectListRequest());
    vi.advanceTimersByTime(BOOK_LIST_RETRY_COOLDOWN_MS - 1);
    subscribe();
    http.expectNone(BOOKS_URL);

    // Without a new subscriber nothing is retried, however long it takes
    vi.advanceTimersByTime(BOOK_LIST_RETRY_COOLDOWN_MS * 10);
    http.expectNone(BOOKS_URL);

    subscribe();
    drop(expectListRequest());
    vi.advanceTimersByTime(1);
    http.expectNone(BOOKS_URL);
  });

  it('should keep the books when a refresh fails, and refresh them again when asked to', () => {
    subscribe();
    expectListRequest().flush([book(1), book(2)]);

    service.refreshBooks();
    drop(expectListRequest());
    expect(ids()).toEqual([1, 2]);
    expect(state.isLoaded()).toBe(true);

    vi.advanceTimersByTime(BOOK_LIST_RETRY_COOLDOWN_MS);
    subscribe();
    http.expectNone(BOOKS_URL);

    service.retryBooks();
    expect(ids()).toEqual([1, 2]);
    expectListRequest().flush([book(1), book(2), book(3)]);
    expect(ids()).toEqual([1, 2, 3]);
    expect(state.getCurrentBookState().error).toBeNull();
  });

  it('should not download after a logout, also when the download had failed before it', () => {
    subscribe();
    drop(expectListRequest());

    token$.next(null);
    vi.advanceTimersByTime(BOOK_LIST_RETRY_COOLDOWN_MS);
    subscribe();
    service.retryBooks();

    http.expectNone(BOOKS_URL);
    expect(state.getCurrentBookState()).toEqual(LOGGED_OUT);
  });

  it.each([['first download', false], ['refresh', true]])('should drop a %s still running at logout', (_, refresh) => {
    subscribe();
    let request = expectListRequest();
    if (refresh) {
      request.flush([book(1)]);
      service.refreshBooks();
      request = expectListRequest();
    }

    token$.next(null);
    expect(request.cancelled).toBe(true);
    vi.advanceTimersByTime(BOOK_LIST_RETRY_COOLDOWN_MS);
    subscribe();

    http.expectNone(BOOKS_URL);
    expect(state.getCurrentBookState()).toEqual(LOGGED_OUT);
  });

  it('should download for the pages already open at the next sign-in, after a failure and a logout', () => {
    subscribe();
    drop(expectListRequest());
    token$.next(null);

    token$.next('other');
    expectListRequest().flush([book(4)]);

    expect(ids()).toEqual([4]);
  });
});
