import { HttpInterceptorFn } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';

const KEY = 'parts-auction.demo-user';

/**
 * DEMO SIGN-IN. Holds which demo account is "signed in" and sends it to our backend.
 * With real SSO, delete this file and the interceptor; the backend reads the user from the SSO session.
 */
@Injectable({ providedIn: 'root' })
export class DemoUser {
  readonly id = signal<string | null>(read());

  set(id: string): void {
    this.id.set(id);
    try {
      localStorage.setItem(KEY, id);
    } catch {
      // Storage may be unavailable; the choice then lasts until reload.
    }
  }
}

function read(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export const demoUserInterceptor: HttpInterceptorFn = (req, next) => {
  const id = inject(DemoUser).id();
  return next(id ? req.clone({ setHeaders: { 'X-Demo-User': id } }) : req);
};
