import { Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { CONDITION_LABEL } from '../../../../shared/models';
import {
  CURRENCY_NAME,
  CURRENCY_SYMBOL,
  depreciatedValue,
  monthFallingBelow,
  parseAmount,
} from '../../../../shared/money';
import { AuctionStore } from '../../core/auction-store';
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
  protected readonly currencyName = CURRENCY_NAME;
  protected readonly symbol = CURRENCY_SYMBOL;

  protected readonly search = signal('');
  protected readonly selectedSerial = signal<string | null>(null);
  protected readonly startText = signal('');
  protected readonly buyoutText = signal('');
  protected readonly floorText = signal('');
  protected readonly note = signal('');
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);

  protected readonly sectionName = computed(
    () => this.store.session()?.sectionLabel.split(' › ').at(-1) ?? '',
  );
  protected readonly domesticFabs = computed(
    () =>
      this.store
        .session()
        ?.database.fabs.map((f) => f.name)
        .join('、') ?? '',
  );

  protected readonly allParts = computed(() => this.store.mine()?.listableParts ?? []);

  protected readonly parts = computed(() => {
    const q = this.search().trim().toLowerCase();
    return this.allParts().filter(
      (p) =>
        !q ||
        p.partNumber.toLowerCase().includes(q) ||
        p.name.toLowerCase().includes(q) ||
        p.serial.toLowerCase().includes(q),
    );
  });

  protected readonly part = computed(() => {
    const serial = this.selectedSerial();
    return this.allParts().find((p) => p.serial === serial) ?? this.allParts()[0] ?? null;
  });

  protected readonly floor = computed(() =>
    this.floorText().trim() ? parseAmount(this.floorText()) : null,
  );

  /** Preview of what other databases will see, using the same formula as the backend. */
  protected readonly crossPreview = computed(() => {
    const p = this.part();
    const floor = this.floor();
    if (!p) return null;
    const value = depreciatedValue(p.basis, new Date());
    if (floor === null) return { value, state: 'off' as const, hiddenFrom: null };
    if (value < floor) return { value, state: 'hidden' as const, hiddenFrom: null };
    return {
      value,
      state: 'visible' as const,
      hiddenFrom: monthFallingBelow(p.basis, floor, new Date()),
    };
  });

  /** Same part number, as this section would see it: domestic at its buyout price, cross-border at its depreciated price. */
  protected readonly market = computed(() => {
    const p = this.part();
    if (!p) return { domestic: [], cross: [] };
    const { domestic, cross } = this.store.listings();
    return {
      domestic: domestic.filter((d) => d.partNumber === p.partNumber),
      cross: cross
        .filter((c) => c.partNumber === p.partNumber)
        .sort((a, b) => a.cost.total - b.cost.total),
    };
  });

  protected pick(serial: string): void {
    this.selectedSerial.set(serial);
    this.error.set(null);
  }

  protected async submit(): Promise<void> {
    const p = this.part();
    if (!p) return;
    const buyoutPrice = parseAmount(this.buyoutText());
    if (buyoutPrice === null) {
      this.error.set('請輸入直購價。');
      return;
    }
    const startPrice = this.startText().trim() ? parseAmount(this.startText()) : undefined;
    if (startPrice === null) {
      this.error.set('起標價格式不對，可以留空。');
      return;
    }
    const floorPrice = this.floor();
    if (this.floorText().trim() && floorPrice === null) {
      this.error.set('最低可接受價格格式不對；不開放跨國就留空。');
      return;
    }
    this.busy.set(true);
    const r = await this.store.createListing({
      serial: p.serial,
      startPrice,
      buyoutPrice,
      floorPrice,
      note: this.note(),
    });
    this.busy.set(false);
    if (!r.ok) {
      this.error.set(r.message);
      return;
    }
    this.startText.set('');
    this.buyoutText.set('');
    this.floorText.set('');
    this.note.set('');
    this.selectedSerial.set(null);
    this.error.set(null);
    void this.router.navigate(['/mine']);
  }

  protected value(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }
}
