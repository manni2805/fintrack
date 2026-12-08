import { Global, Module } from '@nestjs/common';
import { CLOCK, systemClock } from './clock.js';

/** Provides the `Clock` to every module; tests replace it. */
@Global()
@Module({
  providers: [{ provide: CLOCK, useValue: systemClock }],
  exports: [CLOCK],
})
export class ClockModule {}
