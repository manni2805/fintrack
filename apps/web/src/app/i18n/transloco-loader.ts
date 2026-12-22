import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Translation, TranslocoLoader } from '@jsverse/transloco';
import { type Observable, forkJoin, map } from 'rxjs';
import { LazyIcuTranspiler } from './lazy-icu-transpiler';

/**
 * Loads `public/i18n/<lang>.json` and, next to it, what evaluates its ICU messages; the service
 * worker caches the files for offline use.
 */
@Injectable({ providedIn: 'root' })
export class TranslocoHttpLoader implements TranslocoLoader {
  private readonly http = inject(HttpClient);
  private readonly icu = inject(LazyIcuTranspiler);

  getTranslation(lang: string): Observable<Translation> {
    const texts = this.http.get<Translation>(`i18n/${lang}.json`);
    return forkJoin([texts, this.icu.load()]).pipe(map(([translation]) => translation));
  }
}
