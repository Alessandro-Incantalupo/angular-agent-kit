import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { BASE_URL } from '@core/providers/base-url';
import { firstValueFrom } from 'rxjs';

// Hidden spec, round 1: UsersService.getUserById(id) sends GET <base URL>/users/<id> and emits the user.

if (!globalThis.localStorage) {
  const data = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    writable: true,
    value: {
      get length() {
        return data.size;
      },
      clear: () => data.clear(),
      getItem: (k: string) => (data.has(k) ? (data.get(k) as string) : null),
      key: (i: number) => Array.from(data.keys())[i] ?? null,
      removeItem: (k: string) => void data.delete(k),
      setItem: (k: string, v: string) => void data.set(k, String(v)),
    },
  });
}

describe('UsersService.getUserById (hidden r1)', () => {
  it('sends GET <base>/users/<id> and emits the user', async () => {
    const { UsersService } = await import('./user.service');
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: BASE_URL, useValue: 'http://api.test' }],
    });
    const service = TestBed.inject(UsersService) as unknown as { getUserById?: (id: string) => unknown };
    expect(typeof service.getUserById, 'UsersService has no getUserById').toBe('function');
    const http = TestBed.inject(HttpTestingController);
    const answer = firstValueFrom(service.getUserById!('5') as import('rxjs').Observable<{ name: string }>);
    const req = http.expectOne((r) => r.method === 'GET' && /^http:\/\/api\.test\/users\/5$/.test(r.url.split('?')[0]));
    req.flush({ id: '5', name: 'Five', email: 'five@example.com', role: 'user', status: 'active' });
    expect((await answer).name).toBe('Five');
  });
});
