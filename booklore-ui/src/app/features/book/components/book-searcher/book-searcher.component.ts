import {Component, inject} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {FormsModule} from '@angular/forms';
import {NavigationEnd, Router} from '@angular/router';
import {filter} from 'rxjs/operators';
import {InputTextModule} from 'primeng/inputtext';
import {Button} from 'primeng/button';
import {IconField} from 'primeng/iconfield';
import {InputIcon} from 'primeng/inputicon';
import {TranslocoDirective} from '@jsverse/transloco';

/** The top bar's search box. Enter opens the results page, which asks the server; typing alone loads nothing. */
@Component({
  selector: 'app-book-searcher',
  templateUrl: './book-searcher.component.html',
  imports: [
    FormsModule,
    InputTextModule,
    Button,
    IconField,
    InputIcon,
    TranslocoDirective,
  ],
  styleUrls: ['./book-searcher.component.scss'],
  standalone: true
})
export class BookSearcherComponent {
  private router = inject(Router);

  searchQuery = this.queryInUrl();
  isSearchFocused = false;

  constructor() {
    // The box shows the search on the results page, also after Back or a reload, and is empty elsewhere
    this.router.events.pipe(
      filter(event => event instanceof NavigationEnd),
      takeUntilDestroyed()
    ).subscribe(() => this.searchQuery = this.queryInUrl());
  }

  search(): void {
    const term = this.searchQuery.trim();
    if (!term) return;
    this.router.navigate(['/search'], {queryParams: {q: term}});
  }

  clearSearch(): void {
    this.searchQuery = '';
  }

  private queryInUrl(): string {
    const url = this.router.parseUrl(this.router.url);
    const path = url.root.children['primary']?.segments.map(segment => segment.path).join('/');
    return path === 'search' ? url.queryParams['q'] ?? '' : '';
  }
}
