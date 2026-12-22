import {inject, Injectable} from '@angular/core';
import {HttpClient, HttpParams} from '@angular/common/http';
import {Observable} from 'rxjs';
import {API_CONFIG} from '../../../core/config/api-config';
import {BookSearchResults} from '../model/catalog.model';
import {QUERY_CODEC} from './series-books.service';

/** Searches the library in the database, so a search does not download the book list. */
@Injectable({
  providedIn: 'root',
})
export class BookSearchService {
  private readonly url = `${API_CONFIG.BASE_URL}/api/v1/catalog/search`;
  private http = inject(HttpClient);

  /** @param page from 0 */
  search(query: string, page: number, size: number): Observable<BookSearchResults> {
    const params = new HttpParams({encoder: QUERY_CODEC}).set('q', query).set('page', page).set('size', size);
    return this.http.get<BookSearchResults>(this.url, {params});
  }
}
