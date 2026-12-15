import { Pipe, PipeTransform } from '@angular/core';
import { CurrencyCode } from '../../../shared/models';
import { formatMoney } from '../../../shared/money';

@Pipe({ name: 'money' })
export class MoneyPipe implements PipeTransform {
  transform(amount: number | undefined | null, currency: CurrencyCode): string {
    return amount == null ? '' : formatMoney(amount, currency);
  }
}

@Pipe({ name: 'percent1' })
export class PercentPipe implements PipeTransform {
  transform(rate: number): string {
    return `${Math.round(rate * 1000) / 10}%`;
  }
}

/** "12/14 14:20" in Taiwan time. */
@Pipe({ name: 'when' })
export class WhenPipe implements PipeTransform {
  private readonly fmt = new Intl.DateTimeFormat('zh-TW', {
    timeZone: 'Asia/Taipei',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  transform(iso: string): string {
    return this.fmt.format(new Date(iso));
  }
}
