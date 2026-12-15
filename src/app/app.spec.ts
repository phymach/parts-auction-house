import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { ListingsResponse, MineResponse, SessionView } from '../../shared/api';
import { App } from './app';
import { AuctionStore } from './core/auction-store';
import { DemoUser, demoUserInterceptor } from './core/demo-user';

const TW: SessionView['fab'] = { id: 'F18', name: '台南 Fab 18', country: 'TW', currency: 'TWD' };

const session: SessionView = {
  nodeId: 'tw18',
  user: { id: 'wang', name: '王小明', sectionId: 'F18-ETCH-DRY' },
  sectionLabel: '台南 Fab 18 › 蝕刻工程部 › 乾蝕刻設備課',
  fab: TW,
  database: {
    id: 'db-1',
    fabs: [TW, { id: 'F12', name: '新竹 Fab 12', country: 'TW', currency: 'TWD' }],
  },
  users: [
    {
      id: 'wang',
      name: '王小明',
      sectionId: 'F18-ETCH-DRY',
      label: '台南 Fab 18 › 蝕刻工程部 › 乾蝕刻設備課',
    },
  ],
  rates: { TWD: 1, USD: 32, JPY: 0.21, CNY: 4.4, EUR: 35 },
  tariffs: { defaultRate: 0.05, byRoute: {}, byCategory: {} },
  peers: [
    {
      nodeId: 'us',
      url: 'http://us',
      sameDatabase: false,
      lastSeq: 3,
      lastOkAt: null,
      lastError: 'down',
    },
  ],
};
const listings: ListingsResponse = { domestic: [], cross: [] };
const mine: MineResponse = {
  listings: [],
  incomingOffers: [],
  bids: [],
  outgoingOffers: [],
  listableParts: [],
  notices: [],
};

describe('App talking to its own backend', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    try {
      localStorage.clear();
    } catch {
      // ignore
    }
    TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([demoUserInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  function answer(): void {
    http.expectOne('/api/session').flush(session);
    http.expectOne('/api/listings').flush(listings);
    http.expectOne('/api/mine').flush(mine);
  }

  it('only calls relative /api paths and shows the signed-in section and database', async () => {
    const store = TestBed.inject(AuctionStore);
    const done = store.refresh();
    answer();
    await done;
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('台南 Fab 18 › 蝕刻工程部 › 乾蝕刻設備課');
    expect(text).toContain('台南 Fab 18、新竹 Fab 12');
    expect(text).toContain('us');
    expect(text).toContain('無法連線');
    http.match(() => true);
  });

  it('sends the demo user to the backend after one is chosen', async () => {
    TestBed.inject(DemoUser).set('lin');
    const store = TestBed.inject(AuctionStore);
    const done = store.refresh();
    const req = http.expectOne('/api/session');
    expect(req.request.headers.get('X-Demo-User')).toBe('lin');
    req.flush(session);
    http.expectOne('/api/listings').flush(listings);
    http.expectOne('/api/mine').flush(mine);
    await done;
  });

  it('shows the backend message when an action is refused', async () => {
    const store = TestBed.inject(AuctionStore);
    const result = store.bid('L-1', 10);
    http
      .expectOne('/api/listings/L-1/bids')
      .flush(
        { error: 'rule', message: '出價至少要 NT$ 150,000。' },
        { status: 409, statusText: 'Conflict' },
      );
    await new Promise((r) => setTimeout(r));
    answer();
    expect(await result).toEqual({ ok: false, message: '出價至少要 NT$ 150,000。' });
  });
});
