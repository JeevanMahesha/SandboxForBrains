import { Pipe, PipeTransform } from '@angular/core';
import { ZODIAC_LIST, ZodiacKey } from '../constant/common.const';

/**
 * Zodiac as shown across the app: Tanglish name first, English in brackets ("Mesham (Aries)").
 * `'short'` gives the Tanglish name alone ("Mesham"), for the cards' one-line horoscope.
 */
@Pipe({ name: 'zodiacLabel' })
export class ZodiacLabelPipe implements PipeTransform {
  transform(zodiacSign: ZodiacKey | null | undefined, format: 'full' | 'short' = 'full'): string {
    const zodiac = zodiacSign ? ZODIAC_LIST[zodiacSign] : undefined;
    if (!zodiac) return '';
    return format === 'short' ? zodiac.tanglish : `${zodiac.tanglish} (${zodiac.english})`;
  }
}
