import { Component, computed, inject, signal } from '@angular/core';
import { AuctionStore, ListingView } from '../../core/auction-store';
import { CATEGORY_LABEL, CONDITION_LABEL, PartCategory, PartCondition } from '../../core/models';
import { CURRENCY_SYMBOL, parseAmount } from '../../core/money';
import { MoneyPipe, PercentPipe } from '../../shared/format';
import { LandedCostComponent } from '../../shared/landed-cost';

type SortKey = 'cost' | 'newest' | 'partNumber';

@Component({
  selector: 'app-browse',
  imports: [LandedCostComponent, MoneyPipe, PercentPipe],
  templateUrl: './browse.html',
})
export class BrowsePage {
  protected readonly store = inject(AuctionStore);
  protected readonly conditionLabel = CONDITION_LABEL;
  protected readonly categoryLabel = CATEGORY_LABEL;
  protected readonly categories = Object.keys(CATEGORY_LABEL) as PartCategory[];
  protected readonly conditions = Object.keys(CONDITION_LABEL) as PartCondition[];
  protected readonly symbol = CURRENCY_SYMBOL;

  // filters
  protected readonly partNumber = signal('');
  protected readonly query = signal('');
  protected readonly fabs = signal<Set<string>>(new Set(this.store.state().fabs.map((f) => f.id)));
  protected readonly category = signal<PartCategory | ''>('');
  protected readonly condition = signal<PartCondition | ''>('');
  protected readonly sort = signal<SortKey>('cost');

  // selection and bidding
  protected readonly selectedId = signal<string | null>(null);
  protected readonly bidText = signal('');
  protected readonly message = signal<{ ok: boolean; text: string } | null>(null);

  protected readonly results = computed<ListingView[]>(() => {
    const pn = this.partNumber().trim().toUpperCase();
    const q = this.query().trim().toLowerCase();
    const fabs = this.fabs();
    const items = this.store
      .activeListings()
      .filter(
        (v) =>
          (!pn || v.part.partNumber.toUpperCase().includes(pn)) &&
          (!q ||
            v.part.name.toLowerCase().includes(q) ||
            v.part.serial.toLowerCase().includes(q)) &&
          fabs.has(v.sellerFab.id) &&
          (!this.category() || v.part.category === this.category()) &&
          (!this.condition() || v.part.condition === this.condition()),
      );
    const by: Record<SortKey, (a: ListingView, b: ListingView) => number> = {
      cost: (a, b) => a.buyoutCost.total - b.buyoutCost.total,
      newest: (a, b) => b.listing.createdAt.localeCompare(a.listing.createdAt),
      partNumber: (a, b) =>
        a.part.partNumber.localeCompare(b.part.partNumber) ||
        a.buyoutCost.total - b.buyoutCost.total,
    };
    return items.sort(by[this.sort()]);
  });

  protected readonly selected = computed<ListingView | null>(() => {
    const id = this.selectedId();
    const found = id ? this.store.activeListings().find((v) => v.listing.id === id) : undefined;
    return found ?? this.results()[0] ?? null;
  });

  protected readonly isMine = computed(
    () => this.selected()?.listing.sellerSectionId === this.store.mySectionId(),
  );

  /** Other active listings with the same part number, cheapest first for this viewer. */
  protected readonly samePartNumber = computed(() => {
    const sel = this.selected();
    if (!sel) return [];
    return this.store
      .activeListings()
      .filter((v) => v.part.partNumber === sel.part.partNumber && v.listing.id !== sel.listing.id)
      .sort((a, b) => a.buyoutCost.total - b.buyoutCost.total);
  });

  protected readonly myTopBid = computed(() => {
    const sel = this.selected();
    return !!sel?.topBid && sel.topBid.bidderSectionId === this.store.mySectionId();
  });

  protected select(id: string): void {
    this.selectedId.set(id);
    this.bidText.set('');
    this.message.set(null);
  }

  protected toggleFab(id: string, on: boolean): void {
    this.fabs.update((set) => {
      const next = new Set(set);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  protected placeBid(): void {
    const sel = this.selected();
    if (!sel) return;
    const amount = parseAmount(this.bidText());
    if (amount === null) {
      this.message.set({ ok: false, text: '請輸入出價金額，例如 1,200。' });
      return;
    }
    const result = this.store.bid(sel.listing.id, amount);
    this.message.set(
      result.ok
        ? { ok: true, text: '已出價，賣方會收到通知。' }
        : { ok: false, text: result.message },
    );
    if (result.ok) this.bidText.set('');
  }

  protected buyNow(): void {
    const sel = this.selected();
    if (!sel) return;
    const result = this.store.buy(sel.listing.id);
    if (result.ok) {
      this.selectedId.set(null);
      this.message.set({
        ok: true,
        text: `已買下 ${sel.part.name}（編號 ${sel.part.serial}），零件已轉到你們 Section 名下。`,
      });
    } else {
      this.message.set({ ok: false, text: result.message });
    }
  }

  protected value(event: Event): string {
    return (event.target as HTMLInputElement | HTMLSelectElement).value;
  }

  protected checked(event: Event): boolean {
    return (event.target as HTMLInputElement).checked;
  }
}
