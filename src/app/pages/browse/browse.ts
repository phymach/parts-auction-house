import { Component, computed, inject, signal } from '@angular/core';
import type { CrossListingView, DomesticListingView } from '../../../../shared/api';
import {
  CATEGORY_LABEL,
  CONDITION_LABEL,
  type PartCategory,
  type PartCondition,
} from '../../../../shared/models';
import { CURRENCY_SYMBOL, convert, parseAmount } from '../../../../shared/money';
import { AuctionStore } from '../../core/auction-store';
import { MoneyPipe, PercentPipe } from '../../shared/format';
import { LandedCostComponent } from '../../shared/landed-cost';

/** One row of the browse table: a domestic listing in our database, or a cross-border copy from another. */
interface Row {
  key: string;
  name: string;
  serial: string;
  partNumber: string;
  condition: PartCondition;
  category: PartCategory;
  fabId: string;
  fabName: string;
  deptSection: string;
  /** Buyout or depreciated price in the viewer's currency, with duty, for sorting. */
  sortCost: number;
  createdAt: string;
  domestic?: DomesticListingView;
  cross?: CrossListingView;
}

type SortKey = 'cost' | 'newest' | 'partNumber';

const deptSection = (label: string) => label.split(' › ').slice(1).join(' › ');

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

  protected readonly partNumber = signal('');
  protected readonly query = signal('');
  protected readonly showDomestic = signal(true);
  protected readonly showCross = signal(true);
  protected readonly hiddenFabs = signal<Set<string>>(new Set());
  protected readonly category = signal<PartCategory | ''>('');
  protected readonly condition = signal<PartCondition | ''>('');
  protected readonly sort = signal<SortKey>('cost');

  protected readonly selectedKey = signal<string | null>(null);
  protected readonly bidText = signal('');
  protected readonly message = signal<{ ok: boolean; text: string } | null>(null);
  protected readonly busy = signal(false);

  protected readonly sectionName = computed(
    () => this.store.session()?.sectionLabel.split(' › ').at(-1) ?? '',
  );

  protected readonly rows = computed<Row[]>(() => {
    const s = this.store.session();
    if (!s) return [];
    const { domestic, cross } = this.store.listings();
    const toMine = (amount: number, currency: DomesticListingView['currency']) =>
      convert(amount, currency, s.fab.currency, s.rates);
    return [
      ...domestic.map<Row>((d) => ({
        key: `d:${d.id}`,
        name: d.name,
        serial: d.serial,
        partNumber: d.partNumber,
        condition: d.condition,
        category: d.category,
        fabId: d.sellerFab.id,
        fabName: d.sellerFab.name,
        deptSection: deptSection(d.sellerLabel),
        sortCost: toMine(d.buyoutPrice, d.currency),
        createdAt: d.createdAt,
        domestic: d,
      })),
      ...cross.map<Row>((c) => ({
        key: `x:${c.nodeId}:${c.listingId}`,
        name: c.name,
        serial: c.serial,
        partNumber: c.partNumber,
        condition: c.condition,
        category: c.category,
        fabId: c.sellerFab.id,
        fabName: c.sellerFab.name,
        deptSection: deptSection(c.sellerLabel),
        sortCost: c.cost.total,
        createdAt: c.syncedAt,
        cross: c,
      })),
    ];
  });

  protected readonly fabs = computed(() => {
    const seen = new Map<string, string>();
    for (const r of this.rows()) seen.set(r.fabId, r.fabName);
    return [...seen].map(([id, name]) => ({ id, name })).sort((a, b) => a.id.localeCompare(b.id));
  });

  protected readonly results = computed<Row[]>(() => {
    const pn = this.partNumber().trim().toUpperCase();
    const q = this.query().trim().toLowerCase();
    const hidden = this.hiddenFabs();
    const list = this.rows().filter(
      (r) =>
        (r.domestic ? this.showDomestic() : this.showCross()) &&
        (!pn || r.partNumber.toUpperCase().includes(pn)) &&
        (!q || r.name.toLowerCase().includes(q) || r.serial.toLowerCase().includes(q)) &&
        !hidden.has(r.fabId) &&
        (!this.category() || r.category === this.category()) &&
        (!this.condition() || r.condition === this.condition()),
    );
    const by: Record<SortKey, (a: Row, b: Row) => number> = {
      cost: (a, b) => a.sortCost - b.sortCost,
      newest: (a, b) => b.createdAt.localeCompare(a.createdAt),
      partNumber: (a, b) => a.partNumber.localeCompare(b.partNumber) || a.sortCost - b.sortCost,
    };
    return list.sort(by[this.sort()]);
  });

  protected readonly selected = computed<Row | null>(() => {
    const key = this.selectedKey();
    return this.rows().find((r) => r.key === key) ?? this.results()[0] ?? null;
  });

  protected readonly samePartNumber = computed(() => {
    const sel = this.selected();
    if (!sel) return [];
    return this.rows()
      .filter((r) => r.partNumber === sel.partNumber && r.key !== sel.key)
      .sort((a, b) => a.sortCost - b.sortCost);
  });

  protected readonly partNumbers = computed(() =>
    [...new Set(this.rows().map((r) => r.partNumber))].sort(),
  );

  protected select(key: string): void {
    this.selectedKey.set(key);
    this.bidText.set('');
    this.message.set(null);
  }

  protected toggleFab(id: string, on: boolean): void {
    this.hiddenFabs.update((set) => {
      const next = new Set(set);
      if (on) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  protected async placeBid(d: DomesticListingView): Promise<void> {
    const amount = parseAmount(this.bidText());
    if (amount === null) {
      this.message.set({ ok: false, text: '請輸入出價金額，例如 160,000。' });
      return;
    }
    await this.run(this.store.bid(d.id, amount), '已出價，賣方會收到通知。');
    if (this.message()?.ok) this.bidText.set('');
  }

  protected async buyNow(d: DomesticListingView): Promise<void> {
    await this.run(
      this.store.buyout(d.id),
      `已買下 ${d.name}（${d.serial}），零件已轉到你們 Section 名下。`,
    );
  }

  protected async offer(c: CrossListingView): Promise<void> {
    await this.run(
      this.store.offer(c.nodeId, c.listingId),
      '已送出購買請求，等待賣方回覆。結果會出現在通知裡。',
    );
  }

  private async run(
    action: Promise<{ ok: true } | { ok: false; message: string }>,
    okText: string,
  ): Promise<void> {
    this.busy.set(true);
    const r = await action;
    this.busy.set(false);
    this.message.set(r.ok ? { ok: true, text: okText } : { ok: false, text: r.message });
  }

  protected value(event: Event): string {
    return (event.target as HTMLInputElement | HTMLSelectElement).value;
  }

  protected checked(event: Event): boolean {
    return (event.target as HTMLInputElement).checked;
  }
}
