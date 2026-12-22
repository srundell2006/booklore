import {beforeEach, afterEach, describe, expect, it} from 'vitest';
import {TestBed} from '@angular/core/testing';
import {provideNoopAnimations} from '@angular/platform-browser/animations';
import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {provideRouter, Router} from '@angular/router';
import {RouterTestingHarness} from '@angular/router/testing';
import {TranslocoTestingModule} from '@jsverse/transloco';
import {BookSearchResultsComponent} from './book-search-results.component';
import {UrlHelperService} from '../../../../shared/service/url-helper.service';
import {UserService} from '../../../settings/user-management/user.service';
import {API_CONFIG} from '../../../../core/config/api-config';
import en from '../../../../../i18n/en/book.json';

const URL = `${API_CONFIG.BASE_URL}/api/v1/catalog/search`;

describe('BookSearchResultsComponent', () => {
  let http: HttpTestingController;
  let harness: RouterTestingHarness;
  let admin: boolean;

  beforeEach(async () => {
    admin = false;
    TestBed.configureTestingModule({
      imports: [TranslocoTestingModule.forRoot({langs: {en: {book: en, common: {retry: 'Retry'}}}, translocoConfig: {availableLangs: ['en'], defaultLang: 'en'}})],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideNoopAnimations(),
        provideRouter([{path: 'search', component: BookSearchResultsComponent}]),
        {provide: UrlHelperService, useValue: {getThumbnailUrl: (id: number) => `/thumb/${id}`}},
        {provide: UserService, useValue: {getCurrentUser: () => ({permissions: {admin}})}},
      ]
    });
    http = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create();
  });

  // No request but the searches: the book list above all is never downloaded
  afterEach(() => http.verify());

  const page = () => harness.routeNativeElement as HTMLElement;
  const expectSearch = (q: string, pageIndex: number) =>
    http.expectOne(req => req.url === URL && req.params.get('q') === q && req.params.get('page') === `${pageIndex}`);
  const answer = (total: number, ...titles: string[]) => ({
    total, page: 0, size: 50, books: titles.map((title, i) => ({
      id: i + 1, libraryId: 1, libraryName: 'Books',
      metadata: {bookId: i + 1, title, authors: ['Tal Bauer'], seriesName: 'Saga', seriesNumber: 0, publishedDate: '2022-01-05'},
    })),
  });

  it('should list the matches as links to the books', async () => {
    await harness.navigateByUrl('/search?q=you%20%26%20me');
    expect(page().querySelector('[aria-busy]')).toBeTruthy();
    expectSearch('you & me', 0).flush(answer(1, 'You & Me'));
    harness.detectChanges();

    const link = page().querySelector<HTMLAnchorElement>('a.result')!;
    expect(link.getAttribute('href')).toBe('/book/1?tab=view');
    expect(link.textContent).toContain('You & Me');
    expect(link.textContent).toContain('by Tal Bauer');
    expect(link.textContent).toContain('Saga #0');
    expect(link.textContent).toContain('2022');
    expect(page().textContent).toContain('1 book');
    expect(page().querySelector('p-paginator')).toBeNull();
    expect(page().querySelector('.search-online')).toBeNull();
  });

  it('should say that nothing matches only when the server says so, and offer admins the online lookup', async () => {
    admin = true;
    await harness.navigateByUrl('/search?q=nothing');
    expect(page().textContent).not.toContain('No books match');
    expectSearch('nothing', 0).flush(answer(0));
    harness.detectChanges();

    expect(page().textContent).toContain('No books match “nothing”.');
    expect(page().querySelector('.search-online')?.getAttribute('href')).toBe('/add-book?q=nothing');
  });

  it('should show a failed search as failed, and search again on retry', async () => {
    await harness.navigateByUrl('/search?q=dune');
    expectSearch('dune', 0).flush(null, {status: 502, statusText: 'Bad Gateway'});
    harness.detectChanges();

    expect(page().querySelector('[role=alert]')).toBeTruthy();
    expect(page().textContent).not.toContain('No books match');

    page().querySelector<HTMLButtonElement>('[role=alert] button')!.click();
    expectSearch('dune', 0).flush(answer(1, 'Dune'));
    harness.detectChanges();
    expect(page().querySelectorAll('a.result').length).toBe(1);
  });

  it('should page through the address and start a new search on its first page', async () => {
    await harness.navigateByUrl('/search?q=saga&page=2');
    expectSearch('saga', 1).flush(answer(120, 'Saga 50'));
    harness.detectChanges();
    expect(page().textContent).toContain('120 books');

    page().querySelector<HTMLButtonElement>('.p-paginator-next')!.click();
    await harness.fixture.whenStable();
    expect(TestBed.inject(Router).url).toBe('/search?q=saga&page=3');
    expectSearch('saga', 2).flush(answer(120, 'Saga 100'));

    await harness.navigateByUrl('/search?q=other');
    expectSearch('other', 0).flush(answer(0));
  });

  it('should drop the answer to a search that was replaced', async () => {
    await harness.navigateByUrl('/search?q=first');
    const first = expectSearch('first', 0);
    await harness.navigateByUrl('/search?q=second');
    expect(first.cancelled).toBe(true);
    expectSearch('second', 0).flush(answer(1, 'Second'));
  });

  it('should ask for a text when there is none', async () => {
    await harness.navigateByUrl('/search?q=%20');
    expect(page().textContent).toContain('press Enter');
  });
});
