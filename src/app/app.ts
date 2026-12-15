import { Component, OnInit, computed, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuctionStore } from './core/auction-store';
import { CURRENCY_SYMBOL } from '../../shared/money';
import { PercentPipe, WhenPipe } from './shared/format';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, PercentPipe, WhenPipe],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App implements OnInit {
  protected readonly store = inject(AuctionStore);

  protected readonly databaseFabs = computed(
    () =>
      this.store
        .session()
        ?.database.fabs.map((f) => f.name)
        .join('、') ?? '',
  );

  protected readonly rateLine = computed(() => {
    const s = this.store.session();
    if (!s) return '';
    const mine = s.fab.currency;
    const others = (['TWD', 'USD', 'JPY'] as const).filter((c) => c !== mine);
    return others
      .map((c) => {
        const unit = c === 'JPY' ? 100 : 1;
        const value = (unit * s.rates[c]) / s.rates[mine];
        return `${CURRENCY_SYMBOL[c]}${unit} = ${CURRENCY_SYMBOL[mine]}${Math.round(value * 100) / 100}`;
      })
      .join('・');
  });

  protected readonly peers = computed(
    () => this.store.session()?.peers.filter((p) => !p.sameDatabase) ?? [],
  );
  protected readonly siblings = computed(
    () => this.store.session()?.peers.filter((p) => p.sameDatabase) ?? [],
  );

  ngOnInit(): void {
    this.store.startPolling();
  }

  protected onSwitch(event: Event): void {
    this.store.switchUser((event.target as HTMLSelectElement).value);
  }
}
