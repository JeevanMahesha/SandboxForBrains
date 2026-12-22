import { Pipe, PipeTransform } from '@angular/core';
import { WHATSAPP_GREETING } from '../constant/common.const';

@Pipe({ name: 'mobileUrl' })
export class MobileUrlPipe implements PipeTransform {
  transform(mobileNumber: string, type: 'tel' | 'whatsapp'): string {
    // Stored numbers are always "+91XXXXXXXXXX", so the digits already carry the country code.
    const digits = mobileNumber.replace(/\D/g, '');
    return type === 'tel'
      ? `tel:+${digits}`
      : `https://wa.me/${digits}?text=${encodeURIComponent(WHATSAPP_GREETING)}`;
  }
}
