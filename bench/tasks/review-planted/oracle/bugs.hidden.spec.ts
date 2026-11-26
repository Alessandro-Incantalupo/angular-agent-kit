import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { computed, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { BASE_URL } from '@core/providers/base-url';
import { toast } from 'ngx-sonner';

// Oracle for the review task (never shown to the agent): one test per planted bug that a test can
// show, named by the bug's id in answer-key.json. Each fails on start.patch and passes once that bug
// is fixed (oracle/fixed.patch fixes all of them). B2 (an effect that copies one signal into another)
// has no test: in a zoneless app the copy lands in the same change detection pass, so the DOM can't
// tell it from a computed.
// Place: apps/admin-dashboard/src/app/features/notifications/bugs.hidden.spec.ts

// Node 26 defines its own global `localStorage` (undefined without --localstorage-file), which hides
// jsdom's. Some app modules read it when they load, so install an in-memory Storage before loading
// them (a static import would be hoisted above this).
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
const LIST_URL = `${BASE}/notifications`;

type Note = { id: number; title: string; body: string; read: boolean };
const note = (id: number, title: string, body = `${title} body`, read = false): Note => ({
  id,
  title,
  body,
  read,
});

describe('review-planted bugs (hidden)', () => {
  let Panel: typeof import('./notifications-panel/notifications-panel.component').NotificationsPanelComponent;
  let Service: typeof import('./notifications.service').NotificationsService;
  let utils: typeof import('../users/utils/user-list.utils');
  let UserList: typeof import('../users/pages/user-list/user-list.component').default;
  let UsersStore: typeof import('../users/state/user.store').UsersStore;
  let UsersService: typeof import('../users/services/user.service').UsersService;
  let AuthStore: typeof import('@core/state/auth.store').AuthStore;
  let http: HttpTestingController;

  beforeAll(async () => {
    Panel = (await import('./notifications-panel/notifications-panel.component'))
      .NotificationsPanelComponent;
    Service = (await import('./notifications.service')).NotificationsService;
    utils = await import('../users/utils/user-list.utils');
    UserList = (await import('../users/pages/user-list/user-list.component')).default;
    UsersStore = (await import('../users/state/user.store')).UsersStore;
    UsersService = (await import('../users/services/user.service')).UsersService;
    AuthStore = (await import('@core/state/auth.store')).AuthStore;
  });

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: BASE_URL, useValue: BASE },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  // While a request is open the app is not stable (resources and HttpClient hold pending tasks), so
  // whenStable() can't be awaited then: run change detection and let timers and microtasks drain.
  async function settle() {
    for (let i = 0; i < 4; i++) {
      TestBed.tick();
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    TestBed.tick();
  }

  /** Answers every open GET of the list; fails when there is none. */
  async function answerList(body: Note[] | 'error') {
    let reqs = http.match((r) => r.method === 'GET' && r.url === LIST_URL);
    for (let i = 0; i < 5 && reqs.length === 0; i++) {
      await settle();
      reqs = http.match((r) => r.method === 'GET' && r.url === LIST_URL);
    }
    expect(reqs.length, `GET ${LIST_URL} was not sent`).toBeGreaterThan(0);
    for (const r of reqs) {
      if (r.cancelled) continue;
      if (body === 'error')
        r.flush({ message: 'boom' }, { status: 500, statusText: 'Server Error' });
      else r.flush(body);
    }
    await settle();
  }

  /** Answers the PATCH / POST calls the panel makes after a click. */
  async function answerWrites() {
    await settle();
    for (const r of http.match((r) => r.method !== 'GET')) if (!r.cancelled) r.flush({});
    await settle();
  }

  async function panel(list: Note[] | 'error'): Promise<ComponentFixture<unknown>> {
    const fixture = TestBed.createComponent(Panel);
    await settle();
    await answerList(list);
    await fixture.whenStable();
    return fixture;
  }

  const rows = (fixture: ComponentFixture<unknown>) =>
    Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('app-notification-item'));
  const row = (fixture: ComponentFixture<unknown>, title: string) => {
    const found = rows(fixture).find(
      (r) => r.querySelector('button')?.textContent?.trim() === title,
    );
    if (!found) throw new Error(`no row titled ${title}`);
    return found as HTMLElement;
  };
  const buttonIn = (el: HTMLElement, text: RegExp) => {
    const b = Array.from(el.querySelectorAll('button')).find((x) => text.test(x.textContent ?? ''));
    if (!b) throw new Error(`no button ${text}`);
    return b;
  };

  async function expand(fixture: ComponentFixture<unknown>, title: string) {
    row(fixture, title).querySelector('button')!.click();
    await settle();
  }

  it('B1: the panel shows its error message when the list fails to load (no throw)', async () => {
    const fixture = TestBed.createComponent(Panel);
    await settle();
    await answerList('error');
    await fixture.whenStable();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain(
      'Could not load notifications.',
    );
  });

  it('B3: a row keeps its own expanded state when the list reorders', async () => {
    const fixture = await panel([note(1, 'Alpha'), note(2, 'Beta')]);
    await expand(fixture, 'Alpha');
    expect(row(fixture, 'Alpha').textContent).toContain('Alpha body');

    buttonIn(row(fixture, 'Alpha'), /mark as read/i).click(); // Alpha moves below Beta (unread first)
    await answerWrites();
    await fixture.whenStable();

    expect(rows(fixture)[0].textContent).toContain('Beta');
    expect(row(fixture, 'Beta').textContent).not.toContain('Beta body'); // Beta was never expanded
  });

  it('B4: a destroyed panel stops listening to incoming notifications', async () => {
    const first = await panel([]);
    first.destroy();
    const second = await panel([]);
    const info = vi.spyOn(toast, 'info');

    TestBed.inject(Service).push(note(9, 'Incoming'));
    await settle();
    await answerList([note(9, 'Incoming')]);
    await second.whenStable();

    expect(info).toHaveBeenCalledTimes(1);
  });

  it('B5: the "Marked as read" hint goes away after a moment', async () => {
    const fixture = await panel([note(1, 'Alpha')]);
    await expand(fixture, 'Alpha');
    buttonIn(row(fixture, 'Alpha'), /mark as read/i).click();
    await answerWrites();
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.textContent).toContain('Marked as read');

    await new Promise((resolve) => setTimeout(resolve, 1800)); // the hint shows for 1.5 s
    await fixture.whenStable();
    expect(root.textContent).not.toContain('Marked as read');
  });

  it('B6: the page label counts from 1 on the first page and covers the last page', () => {
    expect(utils.pageRangeLabel(1, 5, 12)).toBe('1–5 of 12');
    expect(utils.pageRangeLabel(2, 5, 12)).toBe('6–10 of 12');
    expect(utils.pageRangeLabel(3, 5, 12)).toBe('11–12 of 12');
  });

  it('B7: a notification body is shown as text, never as HTML', async () => {
    const body = 'Renamed to <b>Bold</b> <img src="x.png"> <a href="https://evil.test">click</a>';
    const fixture = await panel([note(1, 'Alpha', body)]);
    await expand(fixture, 'Alpha');
    const alpha = row(fixture, 'Alpha');
    expect(alpha.querySelector('b, img, a')).toBeNull();
    expect(alpha.textContent).toContain('<b>Bold</b>');
  });

  it('B8: an admin cannot delete their own account from the list', async () => {
    const me = {
      id: '1',
      name: 'Ada',
      email: 'ada@example.com',
      role: 'admin' as const,
      status: 'active' as const,
    };
    const users = signal([{ ...me }, { ...me, id: '2', name: 'Bob', email: 'bob@example.com' }]);
    const userStore = {
      users,
      usersLoading: signal(false),
      usersError: signal(null),
      hasUsers: computed(() => users().length > 0),
      totalItems: signal(2),
      pageSize: signal(5),
      currentPage: signal(1),
      deleteUser: vi.fn(),
      loadUsers: vi.fn(),
      resetDemoData: vi.fn(),
    };
    const authStore = {
      userData: signal({ ...me }), // decoded from the token: equal, not the same object
      isAuthenticated: signal(true),
      canDelete: signal(true),
      canEdit: signal(true),
      canCreate: signal(true),
    };
    TestBed.resetTestingModule(); // the shared setup already built the module
    TestBed.overrideComponent(UserList, { set: { template: '', imports: [] } });
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: BASE_URL, useValue: BASE },
        { provide: UsersStore, useValue: userStore },
        { provide: AuthStore, useValue: authStore },
        { provide: UsersService, useValue: { exportUsers: vi.fn() } },
      ],
    });
    await TestBed.compileComponents();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    vi.spyOn(toast, 'error').mockImplementation(() => 0);
    const fixture = TestBed.createComponent(UserList);
    await fixture.whenStable();

    fixture.componentInstance.onDelete({ user: users()[0], index: 0 });
    expect(userStore.deleteUser).not.toHaveBeenCalled();

    fixture.componentInstance.onDelete({ user: users()[1], index: 1 });
    expect(userStore.deleteUser).toHaveBeenCalledWith('2');
  });
});
