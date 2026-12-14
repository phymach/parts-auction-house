import { Component, input } from '@angular/core';
import { LandedCost } from '../core/money';
import { MoneyPipe } from './format';

/** A price in the seller's currency, plus what it costs the viewer once converted and duty is added. */
@Component({
  selector: 'app-landed-cost',
  imports: [MoneyPipe],
  template: `
    <span [class.strong]="strong()">{{ cost().price | money: cost().priceCurrency }}</span>
    @if (cost().crossBorder) {
      <span class="sub">含關稅約 {{ cost().total | money: cost().buyerCurrency }}</span>
    } @else if (showDomestic()) {
      <span class="sub">同國，無關稅</span>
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
  readonly showDomestic = input(false);
}
