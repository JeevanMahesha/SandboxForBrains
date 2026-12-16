import { Pipe, PipeTransform } from '@angular/core';

/**
 * A stored number as people read it: "+919847022345" → "98470 22345". Anything that is not the
 * canonical "+91" + 10 digits is shown as it is. Copying still copies the stored "+91" form.
 */
@Pipe({ name: 'displayMobile' })
export class DisplayMobilePipe implements PipeTransform {
  transform(mobileNumber: string | null | undefined): string {
    const match = /^\+91(\d{5})(\d{5})$/.exec(mobileNumber ?? '');
    return match ? `${match[1]} ${match[2]}` : (mobileNumber ?? '');
  }
}
