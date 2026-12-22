import {Book} from '../book.model';

export interface BookState {
  books: Book[] | null;
  loaded: boolean;
  error: string | null;
}

/** The download of the list failed and none is held, which is not an empty library. */
export function isBookListFailed(state: BookState): boolean {
  return !!state.error && !state.books;
}

/** What a view computed from the list should show. */
export function bookListStatus(state: BookState): 'loading' | 'ready' | 'error' {
  if (isBookListFailed(state)) return 'error';
  return state.loaded ? 'ready' : 'loading';
}
