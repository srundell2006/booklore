import {Component, inject} from '@angular/core';
import {toSignal} from '@angular/core/rxjs-interop';
import {ActivatedRoute, Router, RouterLink} from '@angular/router';
import {DecimalPipe} from '@angular/common';
import {Observable, of, Subject} from 'rxjs';
import {catchError, distinctUntilChanged, map, startWith, switchMap, tap} from 'rxjs/operators';
import {Button} from 'primeng/button';
import {Paginator, PaginatorState} from 'primeng/paginator';
import {Skeleton} from 'primeng/skeleton';
import {TranslocoDirective, TranslocoPipe, TranslocoService} from '@jsverse/transloco';
import {Book} from '../../model/book.model';
import {BookSearchService} from '../../service/book-search.service';
import {PageTitleService} from '../../../../shared/service/page-title.service';
import {UrlHelperService} from '../../../../shared/service/url-helper.service';
import {UserService} from '../../../settings/user-management/user.service';

const PAGE_SIZE = 50;

interface ResultRow {
  id: number;
  title: string | undefined;
  authors: string;
  series: string | null;
  year: string | null;
  format: string | undefined;
  libraryName: string;
  coverUrl: string;
}

/** A failed search is its own state: it must never read as a search that found nothing. */
interface SearchState {
  status: 'idle' | 'loading' | 'ready' | 'error';
  query: string;
  page: number;
  total: number;
  rows: ResultRow[];
}

/** The results of the search in the address: ?q= the text, &page= the page, from 1. */
@Component({
  selector: 'app-book-search-results',
  standalone: true,
  templateUrl: './book-search-results.component.html',
  styleUrls: ['./book-search-results.component.scss'],
  imports: [RouterLink, DecimalPipe, Button, Paginator, Skeleton, TranslocoDirective, TranslocoPipe],
})
export class BookSearchResultsComponent {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private searchService = inject(BookSearchService);
  private urlHelper = inject(UrlHelperService);
  private userService = inject(UserService);
  private pageTitle = inject(PageTitleService);
  private readonly t = inject(TranslocoService);

  private readonly retry$ = new Subject<void>();
  protected readonly pageSize = PAGE_SIZE;
  protected readonly placeholders = Array.from({length: 8});

  protected readonly state = toSignal(this.route.queryParamMap.pipe(
    map(params => ({
      query: (params.get('q') ?? '').trim(),
      page: Math.max(Math.trunc(Number(params.get('page'))) || 1, 1) - 1,
    })),
    distinctUntilChanged((a, b) => a.query === b.query && a.page === b.page),
    tap(({query}) => this.pageTitle.setPageTitle(query || this.t.translate('book.searchResults.pageTitle'))),
    switchMap(({query, page}) => this.retry$.pipe(
      startWith(undefined),
      switchMap(() => this.load(query, page))
    ))
  ));

  private load(query: string, page: number): Observable<SearchState> {
    const empty = {query, page, total: 0, rows: []};
    if (!query) return of({...empty, status: 'idle'});
    return this.searchService.search(query, page, PAGE_SIZE).pipe(
      map((results): SearchState => ({
        status: 'ready', query, page, total: results.total, rows: results.books.map(book => this.toRow(book)),
      })),
      catchError(() => of<SearchState>({...empty, status: 'error'})),
      startWith<SearchState>({...empty, status: 'loading'})
    );
  }

  private toRow(book: Book): ResultRow {
    const metadata = book.metadata;
    const seriesNumber = metadata?.seriesNumber;
    return {
      id: book.id,
      title: metadata?.title || book.primaryFile?.fileName,
      authors: metadata?.authors?.join(', ') ?? '',
      series: !metadata?.seriesName ? null
        : seriesNumber != null ? `${metadata.seriesName} #${seriesNumber}` : metadata.seriesName,
      year: metadata?.publishedDate?.match(/^\d{4}/)?.[0] ?? null,
      format: book.primaryFile?.bookType,
      libraryName: book.libraryName,
      coverUrl: this.urlHelper.getThumbnailUrl(book.id, metadata?.coverUpdatedOn, book),
    };
  }

  retry(): void {
    this.retry$.next();
  }

  onPageChange(event: PaginatorState): void {
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {page: (event.page ?? 0) + 1},
      queryParamsHandling: 'merge',
    });
  }

  /** Admins can hand the text to the external book lookup. */
  get canLookupOnline(): boolean {
    return !!this.userService.getCurrentUser()?.permissions?.admin;
  }
}
