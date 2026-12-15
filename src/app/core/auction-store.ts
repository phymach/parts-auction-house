import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import type {
  ApiError,
  CreateListingRequest,
  ListingsResponse,
  MineResponse,
  SessionView,
  UpdateListingRequest,
} from '../../../shared/api';
import { DemoUser } from './demo-user';

export type Result = { ok: true } | { ok: false; message: string };

/**
 * Everything the screens show, loaded from this node's own backend.
 * The frontend never contacts another node: cross-border listings and offers go through our backend.
 */
@Injectable({ providedIn: 'root' })
export class AuctionStore {
  private readonly http = inject(HttpClient);
  private readonly demoUser = inject(DemoUser);
  private timer?: ReturnType<typeof setInterval>;

  readonly session = signal<SessionView | null>(null);
  readonly listings = signal<ListingsResponse>({ domestic: [], cross: [] });
  readonly mine = signal<MineResponse | null>(null);
  readonly loadError = signal<string | null>(null);

  readonly myFab = computed(() => this.session()?.fab ?? null);
  readonly unreadCount = computed(() => this.mine()?.notices.filter((n) => !n.read).length ?? 0);

  async refresh(): Promise<void> {
    try {
      const [session, listings, mine] = await Promise.all([
        firstValueFrom(this.http.get<SessionView>('/api/session')),
        firstValueFrom(this.http.get<ListingsResponse>('/api/listings')),
        firstValueFrom(this.http.get<MineResponse>('/api/mine')),
      ]);
      this.session.set(session);
      this.listings.set(listings);
      this.mine.set(mine);
      this.loadError.set(null);
      if (!this.demoUser.id()) this.demoUser.set(session.user.id);
    } catch (err) {
      this.loadError.set(message(err, '無法連線到本廠的拍賣場服務。'));
    }
  }

  /** Keeps the screens current: other Sections and other databases change things too. */
  startPolling(ms = 5000): void {
    void this.refresh();
    clearInterval(this.timer);
    this.timer = setInterval(() => void this.refresh(), ms);
  }

  switchUser(id: string): void {
    this.demoUser.set(id);
    void this.refresh();
  }

  // ---------------------------------------------------------------- commands

  createListing(req: CreateListingRequest) {
    return this.post('/api/listings', req);
  }
  updateListing(id: string, req: UpdateListingRequest) {
    return this.post(`/api/listings/${id}`, req);
  }
  delist(id: string) {
    return this.post(`/api/listings/${id}/delist`);
  }
  bid(listingId: string, amount: number) {
    return this.post(`/api/listings/${listingId}/bids`, { amount });
  }
  buyout(listingId: string) {
    return this.post(`/api/listings/${listingId}/buyout`);
  }
  acceptBid(listingId: string) {
    return this.post(`/api/listings/${listingId}/accept-bid`);
  }
  withdrawBid(bidId: string) {
    return this.post(`/api/bids/${bidId}/withdraw`);
  }
  /** Asks our backend to send a cross-border purchase request to the seller's backend. */
  offer(nodeId: string, listingId: string) {
    return this.post(
      `/api/cross/${encodeURIComponent(nodeId)}/${encodeURIComponent(listingId)}/offer`,
    );
  }
  withdrawOffer(id: string) {
    return this.post(`/api/outgoing-offers/${id}/withdraw`);
  }
  acceptOffer(id: string) {
    return this.post(`/api/offers/${id}/accept`);
  }
  rejectOffer(id: string) {
    return this.post(`/api/offers/${id}/reject`);
  }
  markAllRead() {
    return this.post('/api/notices/read');
  }
  /** DEMO ONLY: stands in for the inventory system reporting that a part was used. */
  demoConsume(serial: string) {
    return this.post('/api/demo/consume', { serial });
  }

  private async post(path: string, body: unknown = {}): Promise<Result> {
    try {
      await firstValueFrom(this.http.post(path, body));
      await this.refresh();
      return { ok: true };
    } catch (err) {
      await this.refresh();
      return { ok: false, message: message(err, '操作失敗，請稍後再試。') };
    }
  }
}

function message(err: unknown, fallback: string): string {
  if (err instanceof HttpErrorResponse) {
    const body = err.error as Partial<ApiError> | null;
    if (body && typeof body.message === 'string') return body.message;
    if (err.status === 0) return fallback;
  }
  return fallback;
}
