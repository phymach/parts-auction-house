import { Routes } from '@angular/router';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'browse' },
  {
    path: 'browse',
    title: '瀏覽・零件拍賣場',
    loadComponent: () => import('./pages/browse/browse').then((m) => m.BrowsePage),
  },
  {
    path: 'sell',
    title: '上架・零件拍賣場',
    loadComponent: () => import('./pages/sell/sell').then((m) => m.SellPage),
  },
  {
    path: 'mine',
    title: '我的上架與出價・零件拍賣場',
    loadComponent: () => import('./pages/mine/mine').then((m) => m.MinePage),
  },
  { path: '**', redirectTo: 'browse' },
];
