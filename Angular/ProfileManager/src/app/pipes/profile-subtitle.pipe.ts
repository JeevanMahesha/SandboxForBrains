import { Pipe, PipeTransform } from '@angular/core';
import { ProfileDetail } from '../models/profile.model';

/**
 * The grey line under a name on a card, skipping whatever is not filled in.
 * `'card'` (desktop): "26 yrs · Kochi". `'phone'`: "26 · Ashwini · Kochi", the phone card having
 * no separate horoscope line.
 */
@Pipe({ name: 'profileSubtitle' })
export class ProfileSubtitlePipe implements PipeTransform {
  transform(
    profile: Pick<ProfileDetail, 'age' | 'star' | 'city'>,
    format: 'card' | 'phone' = 'card',
  ): string {
    const age = profile.age ? (format === 'card' ? `${profile.age} yrs` : `${profile.age}`) : '';
    const parts = format === 'card' ? [age, profile.city] : [age, profile.star, profile.city];
    return parts.filter(Boolean).join(' · ');
  }
}
