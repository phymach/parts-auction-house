import { Component, computed, input } from '@angular/core';
import { LandedCost } from '../../../shared/money';
import { MoneyPipe } from './format';

/** A cross-border price in the seller's currency, plus what it costs the viewer with estimated duty. */
@Component({
  selector: 'app-landed-cost',
  imports: [MoneyPipe],
  template: `
    <span class="nowrap" [class.strong]="strong()">{{
      cost().price | money: cost().priceCurrency
    }}</span>
    @if (converted()) {
      <span class="sub">
        @if (cost().rate > 0) {
          含關稅約
        } @else {
          約
        }
        {{ cost().total | money: cost().buyerCurrency }}
      </span>
    }
    @if (cost().rate === 0) {
      <span class="sub">不加關稅</span>
    }
  `,
  styles: `
    :host {
      display: inline-flex;
      flex-direction: column;
      align-items: inherit;
    }
    .strong {
      font-weight: 700;
    }
  `,
})
export class LandedCostComponent {
  readonly cost = input.required<LandedCost>();
  readonly strong = input(false);
  protected readonly converted = computed(
    () => this.cost().priceCurrency !== this.cost().buyerCurrency || this.cost().rate > 0,
  );
}
