import {beforeEach, describe, expect, it} from 'vitest';
import {Component} from '@angular/core';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import {provideRouter, Router} from '@angular/router';
import {TranslocoTestingModule} from '@jsverse/transloco';
import {BookSearcherComponent} from './book-searcher.component';

@Component({template: ''})
class PageComponent {
}

// No HttpClient or BookService is provided: the box must work without the book list
describe('BookSearcherComponent', () => {
  let fixture: ComponentFixture<BookSearcherComponent>;
  let router: Router;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      imports: [BookSearcherComponent, TranslocoTestingModule.forRoot({langs: {en: {}}, translocoConfig: {availableLangs: ['en'], defaultLang: 'en'}})],
      providers: [provideRouter([{path: 'search', component: PageComponent}, {path: 'dashboard', component: PageComponent}])],
    });
    router = TestBed.inject(Router);
    await router.navigateByUrl('/dashboard');
    fixture = TestBed.createComponent(BookSearcherComponent);
    await settle();
  });

  const settle = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const input = () => fixture.nativeElement.querySelector('input') as HTMLInputElement;
  const type = (text: string) => {
    input().value = text;
    input().dispatchEvent(new Event('input'));
  };
  const submit = async () => {
    fixture.nativeElement.querySelector('form').dispatchEvent(new Event('submit'));
    await settle();
  };

  it('should open the results page on Enter, and not before', async () => {
    type('  you & me ');
    await settle();
    expect(router.url).toBe('/dashboard');

    await submit();
    expect(router.url).toBe('/search?q=you%20%26%20me');
    expect(input().value).toBe('you & me');
  });

  it('should ignore Enter in an empty box', async () => {
    type('   ');
    await submit();
    expect(router.url).toBe('/dashboard');
  });

  it('should show the search in the address, and be empty on other pages', async () => {
    await router.navigateByUrl('/search?q=dune&page=2');
    await settle();
    expect(input().value).toBe('dune');

    await router.navigateByUrl('/dashboard?q=dune');
    await settle();
    expect(input().value).toBe('');
  });
});
