import { type EnvironmentProviders, Injectable, makeEnvironmentProviders } from '@angular/core';
import {
  TRANSLOCO_TRANSPILER,
  type TranslocoTranspiler,
  type TranspileParams,
} from '@jsverse/transloco';
import type { IcuTranspiler } from './icu-transpiler';

/**
 * `IcuTranspiler` outside the initial bundle: the parser of the ICU messages is about 35 kB, and
 * nothing needs it before the texts are there. `TranslocoHttpLoader` fetches both at the same time
 * and hands out the texts only when this has loaded, so no text is ever shown with its placeholders.
 */
@Injectable({ providedIn: 'root' })
export class LazyIcuTranspiler implements TranslocoTranspiler {
  private transpiler: IcuTranspiler | null = null;
  private lang: string | null = null;

  async load(): Promise<void> {
    const { IcuTranspiler } = await import('./icu-transpiler');
    if (this.transpiler) return;
    this.transpiler = new IcuTranspiler();
    if (this.lang !== null) this.transpiler.onLangChanged(this.lang);
  }

  transpile(params: TranspileParams): unknown {
    return this.transpiler ? this.transpiler.transpile(params) : params.value;
  }

  onLangChanged(lang: string): void {
    this.lang = lang;
    this.transpiler?.onLangChanged(lang);
  }
}

/** Lets Transloco evaluate ICU messages; add it next to `provideTransloco()`. */
export function provideLazyIcuTranspiler(): EnvironmentProviders {
  return makeEnvironmentProviders([
    { provide: TRANSLOCO_TRANSPILER, useExisting: LazyIcuTranspiler },
  ]);
}
