import { Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { AuctionStore } from '../../core/auction-store';
import { CATEGORY_LABEL, CONDITION_LABEL } from '../../core/models';
import { CURRENCY_NAME, CURRENCY_SYMBOL, landedCost, parseAmount } from '../../core/money';
import { MoneyPipe } from '../../shared/format';
import { LandedCostComponent } from '../../shared/landed-cost';

@Component({
  selector: 'app-sell',
  imports: [LandedCostComponent, MoneyPipe],
  templateUrl: './sell.html',
})
export class SellPage {
  protected readonly store = inject(AuctionStore);
  private readonly router = inject(Router);
  protected readonly conditionLabel = CONDITION_LABEL;
  protected readonly categoryLabel = CATEGORY_LABEL;
  protected readonly currencyName = CURRENCY_NAME;
  protected readonly symbol = CURRENCY_SYMBOL;

  protected readonly search = signal('');
  protected readonly selectedSerial = signal<string | null>(null);
  protected readonly startText = signal('');
  protected readonly buyoutText = signal('');
  protected readonly note = signal('');
  protected readonly error = signal<string | null>(null);

  protected readonly parts = computed(() => {
    const q = this.search().trim().toLowerCase();
    return this.store
      .myListableParts()
      .filter(
        (p) =>
          !q ||
          p.partNumber.toLowerCase().includes(q) ||
          p.name.toLowerCase().includes(q) ||
          p.serial.toLowerCase().includes(q),
      );
  });

  protected readonly part = computed(() => {
    const serial = this.selectedSerial();
    const all = this.store.myListableParts();
    return all.find((p) => p.serial === serial) ?? all[0] ?? null;
  });

  protected readonly currency = computed(() => this.store.myFab().currency);
  protected readonly buyout = computed(() => parseAmount(this.buyoutText()));

  /** Same part number listed elsewhere, priced as a buyer in my country would see it. */
  protected readonly market = computed(() => {
    const part = this.part();
    if (!part) return [];
    return this.store
      .activeListings()
      .filter((v) => v.part.partNumber === part.partNumber)
      .sort((a, b) => a.buyoutCost.total - b.buyoutCost.total);
  });

  protected readonly cheapest = computed(() => this.market()[0] ?? null);

  /** What the buyout costs buyers in each other country, so the seller sees the duty they will add. */
  protected readonly abroad = computed(() => {
    const part = this.part();
    const price = this.buyout();
    if (!part || price === null) return [];
    const me = this.store.myFab();
    const seen = new Set<string>([me.country]);
    return this.store
      .state()
      .fabs.filter((f) => !seen.has(f.country) && seen.add(f.country))
      .map((f) => ({
        fab: f,
        cost: landedCost(price, me, f, part.category, this.store.rates(), this.store.tariffs()),
      }));
  });

  protected pick(serial: string): void {
    this.selectedSerial.set(serial);
    this.error.set(null);
  }

  protected suggest(): void {
    const c = this.cheapest();
    if (!c) return;
    // Undercut the cheapest buyer-side total by 2%, expressed back in my currency.
    const mine = c.buyoutCost.total * 0.98;
    this.buyoutText.set(String(Math.round(mine / 100) * 100));
  }

  protected submit(): void {
    const part = this.part();
    if (!part) return;
    const buyoutPrice = this.buyout();
    if (buyoutPrice === null) {
      this.error.set('請輸入直購價。');
      return;
    }
    const startTrim = this.startText().trim();
    const startPrice = startTrim ? parseAmount(startTrim) : undefined;
    if (startPrice === null) {
      this.error.set('起標價格式不對，可以留空。');
      return;
    }
    const result = this.store.list({
      serial: part.serial,
      buyoutPrice,
      startPrice,
      note: this.note(),
    });
    if (!result.ok) {
      this.error.set(result.message);
      return;
    }
    this.startText.set('');
    this.buyoutText.set('');
    this.note.set('');
    this.selectedSerial.set(null);
    this.error.set(null);
    void this.router.navigate(['/mine']);
  }

  protected value(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }
}
