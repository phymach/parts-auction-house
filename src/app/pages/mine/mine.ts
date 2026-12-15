import { Component, computed, inject, signal } from '@angular/core';
import type { ListingStatus, MyListingView, OutgoingOfferStatus } from '../../../../shared/api';
import { CURRENCY_SYMBOL, parseAmount } from '../../../../shared/money';
import { AuctionStore, type Result } from '../../core/auction-store';
import { MoneyPipe, WhenPipe } from '../../shared/format';
import { LandedCostComponent } from '../../shared/landed-cost';

@Component({
  selector: 'app-mine',
  imports: [LandedCostComponent, MoneyPipe, WhenPipe],
  templateUrl: './mine.html',
})
export class MinePage {
  protected readonly store = inject(AuctionStore);
  protected readonly symbol = CURRENCY_SYMBOL;

  protected readonly message = signal<{ ok: boolean; text: string } | null>(null);
  protected readonly busy = signal(false);
  /** The listing being repriced, or the listing my section is raising a bid on. */
  protected readonly editing = signal<{ id: string; mode: 'reprice' | 'raise' } | null>(null);
  protected readonly amountText = signal('');
  protected readonly startText = signal('');
  protected readonly floorText = signal('');

  protected readonly sectionName = computed(
    () => this.store.session()?.sectionLabel.split(' › ').at(-1) ?? '',
  );
  protected readonly mine = computed(() => this.store.mine());

  protected readonly statusLabel: Record<ListingStatus, { text: string; tone: string }> = {
    active: { text: '在架', tone: 'plain' },
    sold: { text: '已成交', tone: 'good' },
    delisted: { text: '已下架', tone: 'plain' },
    consumed: { text: '已被領用，自動下架', tone: 'bad' },
  };

  protected readonly offerLabel: Record<OutgoingOfferStatus, { text: string; tone: string }> = {
    sending: { text: '傳送中', tone: 'plain' },
    pending: { text: '等待賣方回覆', tone: 'plain' },
    accepted: { text: '已成交', tone: 'good' },
    rejected: { text: '賣方已拒絕', tone: 'bad' },
    cancelled: { text: '已取消', tone: 'warn' },
    withdrawn: { text: '已撤回', tone: 'plain' },
    failed: { text: '未送達', tone: 'bad' },
  };

  protected startReprice(l: MyListingView): void {
    this.editing.set({ id: l.id, mode: 'reprice' });
    this.amountText.set(String(l.buyoutPrice));
    this.startText.set(l.startPrice ? String(l.startPrice) : '');
    this.floorText.set(l.floorPrice ? String(l.floorPrice) : '');
    this.message.set(null);
  }

  protected startRaise(listingId: string, minimum: number): void {
    this.editing.set({ id: listingId, mode: 'raise' });
    this.amountText.set(String(minimum));
    this.message.set(null);
  }

  protected cancelEdit(): void {
    this.editing.set(null);
  }

  protected async saveEdit(): Promise<void> {
    const edit = this.editing();
    if (!edit) return;
    const amount = parseAmount(this.amountText());
    if (amount === null) {
      this.message.set({ ok: false, text: '請輸入金額，例如 195,000。' });
      return;
    }
    if (edit.mode === 'raise') {
      await this.run(this.store.bid(edit.id, amount), '已加價。');
      return;
    }
    const start = this.startText().trim() ? parseAmount(this.startText()) : null;
    const floor = this.floorText().trim() ? parseAmount(this.floorText()) : null;
    if (
      (this.startText().trim() && start === null) ||
      (this.floorText().trim() && floor === null)
    ) {
      this.message.set({ ok: false, text: '起標價或最低價的格式不對，不需要就留空。' });
      return;
    }
    await this.run(
      this.store.updateListing(edit.id, {
        buyoutPrice: amount,
        startPrice: start,
        floorPrice: floor,
      }),
      '價格已更新。',
    );
  }

  protected acceptBid(id: string) {
    return this.run(this.store.acceptBid(id), '已接受出價，零件轉給買方。');
  }
  protected delist(id: string) {
    return this.run(this.store.delist(id), '已下架，出價或提出購買的 Section 會收到通知。');
  }
  protected consume(serial: string) {
    return this.run(this.store.demoConsume(serial), `已模擬領用 ${serial}，拍賣自動下架。`);
  }
  protected withdrawBid(id: string) {
    return this.run(this.store.withdrawBid(id), '已撤回出價。');
  }
  protected acceptOffer(id: string) {
    return this.run(this.store.acceptOffer(id), '已接受跨國購買請求，其他出價和請求已自動取消。');
  }
  protected rejectOffer(id: string) {
    return this.run(this.store.rejectOffer(id), '已拒絕，對方會收到通知。');
  }
  protected withdrawOffer(id: string) {
    return this.run(this.store.withdrawOffer(id), '已撤回購買請求。');
  }

  protected value(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  private async run(action: Promise<Result>, okText: string): Promise<void> {
    this.busy.set(true);
    const r = await action;
    this.busy.set(false);
    if (r.ok) this.editing.set(null);
    this.message.set(r.ok ? { ok: true, text: okText } : { ok: false, text: r.message });
  }
}
