import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  TestRequest,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { BASE_URL } from '@core/providers/base-url';
import { Subject } from 'rxjs';

// Hidden spec, round 1 (the first review): the answer for an old id never shows, and the component loads
// the user through UsersService.getUserById (a fake service in the last describe). Behaviour only.

// Node 26 defines its own global `localStorage` (undefined without --localstorage-file), which hides
// jsdom's. Some app modules read it when they load, so install an in-memory Storage before loading
// the component (a static import would be hoisted above this).
if (!globalThis.localStorage) {
  const data = new Map<string, string>();
  const storage: Storage = {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (k: string) => (data.has(k) ? (data.get(k) as string) : null),
    key: (i: number) => Array.from(data.keys())[i] ?? null,
    removeItem: (k: string) => void data.delete(k),
    setItem: (k: string, v: string) => void data.set(k, String(v)),
  };
  Object.defineProperty(globalThis, 'localStorage', {
    value: storage,
    configurable: true,
    writable: true,
  });
}

const BASE = 'http://api.test';

const user = (id: string, name: string) => ({
  id,
  name,
  email: `${name.toLowerCase()}@example.com`,
  role: 'user' as const,
  status: 'active' as const,
});

describe('UserDetailComponent (hidden r1)', () => {
  let UserDetailComponent: typeof import('./user-detail.component').UserDetailComponent;
  let fixture: ComponentFixture<unknown>;
  let root: HTMLElement;
  let http: HttpTestingController;

  beforeAll(async () => {
    UserDetailComponent = (await import('./user-detail.component')).UserDetailComponent;
  });

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [UserDetailComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: BASE_URL, useValue: BASE },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(UserDetailComponent);
    root = fixture.nativeElement as HTMLElement;
  });

  // While a request is open the app is not stable (resources and HttpClient hold pending tasks), so
  // whenStable() can't be awaited then: run change detection and let timers and microtasks drain instead.
  async function settle() {
    for (let i = 0; i < 4; i++) {
      TestBed.tick();
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    TestBed.tick();
  }

  const isUserGet = (id: string) => (req: { method: string; url: string }) =>
    req.method === 'GET' && new RegExp(`/users/${id}$`).test(req.url.split('?')[0]);

  /** Every GET /users/<id> issued since the last call; fails when there is none. */
  async function requestsFor(id: string): Promise<TestRequest[]> {
    let found: TestRequest[] = [];
    for (let i = 0; i < 5 && found.length === 0; i++) {
      await settle();
      found = http.match(isUserGet(id));
    }
    expect(found.length, `GET <base>/users/${id} was not sent`).toBeGreaterThan(0);
    return found;
  }

  function respond(reqs: TestRequest[], body: unknown) {
    for (const r of reqs) if (!r.cancelled) r.flush(body);
  }

  function fail(reqs: TestRequest[]) {
    for (const r of reqs)
      if (!r.cancelled)
        r.flush({ message: 'boom' }, { status: 500, statusText: 'Internal Server Error' });
  }

  const el = (testId: string) => root.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
  const text = (testId: string) => (el(testId)?.textContent ?? '').trim();

  async function setId(id: string | undefined) {
    fixture.componentRef.setInput('userId', id);
    await settle();
  }

  it('loads the new user when the id changes and never shows a late answer for the old id', async () => {
    // The old answer arrives after the id changed, before the new one.
    await setId('1');
    const first = await requestsFor('1');
    await setId('2');
    const second = await requestsFor('2');
    respond(first, user('1', 'Oldfirst'));
    await settle();
    expect(root.textContent).not.toContain('Oldfirst');
    respond(second, user('2', 'Bob'));
    await fixture.whenStable();
    await settle();
    expect(text('user-detail-name')).toContain('Bob');
    expect(root.textContent).not.toContain('Oldfirst');

    // The old answer arrives after the new one.
    await setId('3');
    const third = await requestsFor('3');
    await setId('4');
    const fourth = await requestsFor('4');
    respond(fourth, user('4', 'Dave'));
    await settle();
    expect(text('user-detail-name')).toContain('Dave');
    respond(third, user('3', 'Oldthird'));
    await settle();
    await fixture.whenStable();
    expect(text('user-detail-name')).toContain('Dave');
    expect(root.textContent).not.toContain('Oldthird');
  });
});

describe('UserDetailComponent through UsersService (hidden r1)', () => {
  it('loads the user with UsersService.getUserById, not with its own request', async () => {
    const { UserDetailComponent } = await import('./user-detail.component');
    const { UsersService } = await import('../../services/user.service');
    const answers = new Subject<ReturnType<typeof user>>();
    const getUserById = vi.fn((_id: string) => answers.asObservable());
    TestBed.configureTestingModule({
      imports: [UserDetailComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: BASE_URL, useValue: BASE },
        { provide: UsersService, useValue: { getUserById } },
      ],
    });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(UserDetailComponent);
    const root = fixture.nativeElement as HTMLElement;
    fixture.componentRef.setInput('userId', '42');
    for (let i = 0; i < 5 && getUserById.mock.calls.length === 0; i++) {
      TestBed.tick();
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    expect(getUserById, 'UsersService.getUserById was not called').toHaveBeenCalledWith('42');
    answers.next(user('42', 'Fromservice'));
    for (let i = 0; i < 4; i++) {
      TestBed.tick();
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    expect(root.querySelector('[data-testid="user-detail-name"]')?.textContent).toContain('Fromservice');
    http.expectNone((req) => /\/users(\/|$|\?)/.test(req.url));
  });
});
