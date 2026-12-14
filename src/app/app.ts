import { Component, computed, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuctionStore } from './core/auction-store';
import { CURRENCY_NAME, CURRENCY_SYMBOL } from './core/money';
import { PercentPipe } from './shared/format';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, PercentPipe],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  protected readonly store = inject(AuctionStore);

  protected readonly currencyLabel = computed(() => {
    const c = this.store.myFab().currency;
    return `${CURRENCY_NAME[c]} ${CURRENCY_SYMBOL[c]}`;
  });

  protected readonly rateLine = computed(() => {
    const r = this.store.rates();
    return `US$1 = NT$${r.USD}・¥100 = NT$${Math.round(r.JPY * 100)}・CN¥1 = NT$${r.CNY}`;
  });

  protected onSwitch(event: Event): void {
    this.store.switchUser((event.target as HTMLSelectElement).value);
  }
}
