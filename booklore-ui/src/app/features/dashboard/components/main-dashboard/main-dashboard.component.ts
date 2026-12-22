import {Component, inject, OnInit} from '@angular/core';
import {DynamicDialogRef} from 'primeng/dynamicdialog';
import {LibraryService} from '../../../book/service/library.service';
import {Observable} from 'rxjs';
import {map, shareReplay, switchMap} from 'rxjs/operators';
import {Button} from 'primeng/button';
import {AsyncPipe} from '@angular/common';
import {DashboardScrollerComponent} from '../dashboard-scroller/dashboard-scroller.component';
import {BookService} from '../../../book/service/book.service';
import {BookState, bookListStatus} from '../../../book/model/state/book-state.model';
import {Book, ReadStatus} from '../../../book/model/book.model';
import {UserService} from '../../../settings/user-management/user.service';
import {ProgressSpinner} from 'primeng/progressspinner';
import {TooltipModule} from 'primeng/tooltip';
import {TranslocoDirective, TranslocoService} from '@jsverse/transloco';
import {DashboardConfigService} from '../../services/dashboard-config.service';
import {ScrollerConfig, ScrollerType} from '../../models/dashboard-config.model';
import {MagicShelfService} from '../../../magic-shelf/service/magic-shelf.service';
import {BookRuleEvaluatorService} from '../../../magic-shelf/service/book-rule-evaluator.service';
import {GroupRule} from '../../../magic-shelf/component/magic-shelf-component';
import {DialogLauncherService} from '../../../../shared/services/dialog-launcher.service';
import {SortService} from '../../../book/service/sort.service';
import {PageTitleService} from "../../../../shared/service/page-title.service";
import {SortDirection, SortOption} from '../../../book/model/sort.model';
import {catalogRowKind, DashboardRowService, DashboardRowState} from '../../services/dashboard-row.service';

const DEFAULT_MAX_ITEMS = 20;

@Component({
  selector: 'app-main-dashboard',
  templateUrl: './main-dashboard.component.html',
  styleUrls: ['./main-dashboard.component.scss'],
  imports: [
    Button,
    DashboardScrollerComponent,
    AsyncPipe,
    ProgressSpinner,
    TooltipModule,
    TranslocoDirective
  ],
  providers: [DashboardRowService],
  standalone: true
})
export class MainDashboardComponent implements OnInit {

  private bookService = inject(BookService);
  private dialogLauncher = inject(DialogLauncherService);
  protected userService = inject(UserService);
  private dashboardConfigService = inject(DashboardConfigService);
  private magicShelfService = inject(MagicShelfService);
  private ruleEvaluatorService = inject(BookRuleEvaluatorService);
  private sortService = inject(SortService);
  private pageTitle = inject(PageTitleService);
  private dashboardRowService = inject(DashboardRowService);
  private readonly t = inject(TranslocoService);

  libraryState$ = inject(LibraryService).libraryState$;
  dashboardConfig$ = this.dashboardConfigService.ready$;

  // Keyed by what a row shows, so a config change that keeps a row (a new title, say) does not fetch it
  // again, and the random row keeps its books
  private rowStates = new Map<string, Observable<DashboardRowState>>();
  private scrollerBooksCache = new Map<string, Observable<Book[]>>();

  isLibrariesEmpty$: Observable<boolean> = this.libraryState$.pipe(
    map(state => !state.libraries || state.libraries.length === 0)
  );

  ScrollerType = ScrollerType;

  ngOnInit(): void {
    this.pageTitle.setPageTitle(this.t.translate('dashboard.main.pageTitle'));
  }

  /**
   * The four fixed rows come from the server. A magic shelf row is computed from the book list as before,
   * which downloads the list, but only for a user who added such a row.
   */
  getRowState(config: ScrollerConfig): Observable<DashboardRowState> {
    const key = this.rowKey(config);
    let state$ = this.rowStates.get(key);
    if (!state$) {
      const kind = catalogRowKind(config.type);
      const rowState$: Observable<DashboardRowState> = kind
        ? this.dashboardRowService.row$(kind, config.maxItems || DEFAULT_MAX_ITEMS, () => this.getBooksForScroller(config))
        : this.getBooksForScroller(config).pipe(
          map((books): DashboardRowState => ({status: bookListStatus(this.bookService.getCurrentBookState()), books}))
        );
      state$ = rowState$.pipe(shareReplay({bufferSize: 1, refCount: true}));
      this.rowStates.set(key, state$);
    }
    return state$;
  }

  private rowKey(config: ScrollerConfig): string {
    return [config.type, config.magicShelfId, config.sortField, config.sortDirection, config.maxItems || DEFAULT_MAX_ITEMS].join('|');
  }

  private getLastReadBooks(maxItems: number, sortBy?: string): Observable<Book[]> {
    return this.bookService.bookState$.pipe(
      map((state: BookState) => {
        let books = (state.books || []).filter(book =>
          book.lastReadTime &&
          (book.readStatus === ReadStatus.READING || book.readStatus === ReadStatus.RE_READING || book.readStatus === ReadStatus.PAUSED) &&
          this.hasEbookProgress(book)
        );
        books = books.sort((a, b) => {
          const aTime = new Date(a.lastReadTime!).getTime();
          const bTime = new Date(b.lastReadTime!).getTime();
          return bTime - aTime;
        });
        return books.slice(0, maxItems);
      })
    );
  }

  private getLastListenedBooks(maxItems: number): Observable<Book[]> {
    return this.bookService.bookState$.pipe(
      map((state: BookState) => {
        let books = (state.books || []).filter(book =>
          book.lastReadTime &&
          (book.readStatus === ReadStatus.READING || book.readStatus === ReadStatus.RE_READING || book.readStatus === ReadStatus.PAUSED) &&
          book.audiobookProgress
        );
        books = books.sort((a, b) => {
          const aTime = new Date(a.lastReadTime!).getTime();
          const bTime = new Date(b.lastReadTime!).getTime();
          return bTime - aTime;
        });
        return books.slice(0, maxItems);
      })
    );
  }

  private hasEbookProgress(book: Book): boolean {
    return !!(book.epubProgress || book.pdfProgress || book.cbxProgress || book.koreaderProgress || book.koboProgress);
  }

  private getLatestAddedBooks(maxItems: number, sortBy?: string): Observable<Book[]> {
    return this.bookService.bookState$.pipe(
      map((state: BookState) => {
        let books = (state.books || []).filter(book => book.addedOn);

        books = books.sort((a, b) => {
          const aTime = new Date(a.addedOn!).getTime();
          const bTime = new Date(b.addedOn!).getTime();
          return bTime - aTime;
        });

        return books.slice(0, maxItems);
      })
    );
  }

  private getRandomBooks(maxItems: number, sortBy?: string): Observable<Book[]> {
    return this.bookService.bookState$.pipe(
      map((state: BookState) => {
        const excludedStatuses = new Set<ReadStatus>([
          ReadStatus.READ,
          ReadStatus.PARTIALLY_READ,
          ReadStatus.READING,
          ReadStatus.PAUSED,
          ReadStatus.WONT_READ,
          ReadStatus.ABANDONED
        ]);

        const candidates = (state.books || []).filter(book =>
          !book.readStatus || !excludedStatuses.has(book.readStatus)
        );

        return this.shuffleBooks(candidates, maxItems);
      })
    );
  }

  private getMagicShelfBooks(shelfId: number, maxItems?: number, sortOption?: SortOption): Observable<Book[]> {
    return this.magicShelfService.getShelf(shelfId).pipe(
      switchMap((shelf) => {
        if (!shelf) return this.bookService.bookState$.pipe(map(() => []));

        let group: GroupRule;
        try {
          group = JSON.parse(shelf.filterJson);
        } catch (e) {
          console.error('Invalid filter JSON', e);
          return this.bookService.bookState$.pipe(map(() => []));
        }

        return this.bookService.bookState$.pipe(
          map((state: BookState) => {
            const allBooks = state.books || [];
            const filteredBooks = allBooks.filter((book) =>
              this.ruleEvaluatorService.evaluateGroup(book, group, allBooks)
            );

            // The first books of the whole shelf in that order; a shelf can hold most of the library, so
            // only the row is sorted
            if (maxItems) return this.sortService.firstSorted(filteredBooks, sortOption ?? null, maxItems);
            return sortOption ? this.sortService.applySort(filteredBooks, sortOption) : filteredBooks;
          })
        );
      })
    );
  }

  /** A row computed from the book list. */
  getBooksForScroller(config: ScrollerConfig): Observable<Book[]> {
    const key = this.rowKey(config);
    if (!this.scrollerBooksCache.has(key)) {
      let books$: Observable<Book[]>;

      switch (config.type) {
        case ScrollerType.LAST_READ:
          books$ = this.getLastReadBooks(config.maxItems || DEFAULT_MAX_ITEMS);
          break;
        case ScrollerType.LAST_LISTENED:
          books$ = this.getLastListenedBooks(config.maxItems || DEFAULT_MAX_ITEMS);
          break;
        case ScrollerType.LATEST_ADDED:
          books$ = this.getLatestAddedBooks(config.maxItems || DEFAULT_MAX_ITEMS);
          break;
        case ScrollerType.RANDOM:
          books$ = this.getRandomBooks(config.maxItems || DEFAULT_MAX_ITEMS);
          break;
        case ScrollerType.MAGIC_SHELF:
          books$ = this.getMagicShelfBooks(
            config.magicShelfId!,
            config.maxItems,
            config.sortField && config.sortDirection ? this.createSortOption(config.sortField, config.sortDirection) : undefined
          );
          break;
        default:
          books$ = this.bookService.bookState$.pipe(map(() => []));
      }

      this.scrollerBooksCache.set(key, books$.pipe(shareReplay(1)));
    }

    return this.scrollerBooksCache.get(key)!;
  }

  private createSortOption(field: string, direction: string): SortOption {
    return {
      field: field,
      direction: direction === 'asc' ? SortDirection.ASCENDING : SortDirection.DESCENDING,
      label: ''
    };
  }

  private shuffleBooks(books: Book[], maxItems: number): Book[] {
    const shuffled = [...books];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    return shuffled.slice(0, maxItems);
  }

  openDashboardSettings(): void {
    this.dialogLauncher.openDashboardSettingsDialog();
  }

  createNewLibrary() {
    this.dialogLauncher.openLibraryCreateDialog();
  }
}
