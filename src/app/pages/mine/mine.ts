import { Component, inject, signal } from '@angular/core';
import { AuctionStore, Result } from '../../core/auction-store';
import { ListingStatus } from '../../core/models';
import { CURRENCY_SYMBOL, parseAmount } from '../../core/money';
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
  /** Listing being repriced, or the listing my section is raising a bid on. */
  protected readonly editing = signal<{ id: string; mode: 'reprice' | 'raise' } | null>(null);
  protected readonly amountText = signal('');
  protected readonly startText = signal('');

  protected readonly statusLabel: Record<ListingStatus, { text: string; tone: string }> = {
    active: { text: '在架', tone: 'plain' },
    sold: { text: '已成交', tone: 'good' },
    delisted: { text: '已下架', tone: 'plain' },
    consumed: { text: '已被領用，自動下架', tone: 'bad' },
  };

  protected startEdit(id: string, mode: 'reprice' | 'raise', amount: number, start?: number): void {
    this.editing.set({ id, mode });
    this.amountText.set(String(amount));
    this.startText.set(start ? String(start) : '');
    this.message.set(null);
  }

  protected cancelEdit(): void {
    this.editing.set(null);
  }

  protected saveEdit(): void {
    const edit = this.editing();
    if (!edit) return;
    const amount = parseAmount(this.amountText());
    if (amount === null) {
      this.message.set({ ok: false, text: '請輸入金額，例如 195,000。' });
      return;
    }
    if (edit.mode === 'raise') {
      this.report(this.store.bid(edit.id, amount), '已加價。');
      return;
    }
    const startTrim = this.startText().trim();
    const start = startTrim ? parseAmount(startTrim) : undefined;
    if (start === null) {
      this.message.set({ ok: false, text: '起標價格式不對，可以留空。' });
      return;
    }
    this.report(this.store.reprice(edit.id, amount, start), '價格已更新。');
  }

  protected accept(id: string): void {
    this.report(this.store.accept(id), '已接受出價，零件轉給買方。');
  }

  protected delist(id: string): void {
    this.report(this.store.delist(id), '已下架，出價的 Section 會收到通知。');
  }

  protected consume(serial: string): void {
    this.report(this.store.consume(serial), `已模擬領用編號 ${serial}，拍賣自動下架。`);
  }

  protected withdraw(bidId: string): void {
    this.report(this.store.withdraw(bidId), '已撤回出價。');
  }

  protected value(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  private report(result: Result, okText: string): void {
    if (result.ok) {
      this.editing.set(null);
      this.message.set({ ok: true, text: okText });
    } else {
      this.message.set({ ok: false, text: result.message });
    }
  }
}
