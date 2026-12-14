import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { App } from './app';
import { AuctionStore } from './core/auction-store';

describe('App', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideRouter([])],
    }).compileComponents();
  });

  it('shows the signed-in section path', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('台南 Fab 18 › 蝕刻工程部 › 乾蝕刻設備課');
  });

  it('switches the section when the demo user changes', async () => {
    const fixture = TestBed.createComponent(App);
    TestBed.inject(AuctionStore).switchUser('u3');
    await fixture.whenStable();
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('亞利桑那 Fab 21 › 蝕刻工程部 › 乾蝕刻設備課');
    expect(text).toContain('美元 US$');
  });
});
