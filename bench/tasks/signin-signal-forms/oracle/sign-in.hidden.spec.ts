import { computed, signal } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { provideAngularSvgIcon } from 'angular-svg-icon';

// Node 26 defines its own global `localStorage` (undefined without --localstorage-file), which hides
// jsdom's. The app reads localStorage when AuthStore's module loads, so install an in-memory Storage
// first and load the component afterwards (a static import would be hoisted above this).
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

// Hidden spec: behaviour through the DOM and the AuthStore it calls, so any correct migration passes
// (one model object or separate fields, a helper or inline checks, submit() or a manual validity check,
// [formRoot] or a (submit) handler). It checks only what the start state does too: no message before
// any interaction; after a submit attempt, a touched field shows its message; an invalid form never
// calls login; a valid one calls it once with { email, password }; the browser never does a native
// form submission (a page reload); the password eye toggle; the redirect once the store has a user.
// It leaves open whether messages show on blur before the first submit, and whether a submit marks
// untouched fields as touched (Signal Forms' submit() does; the start state doesn't).

const REQUIRED = /required field/gi;
const EMAIL_FORMAT = /email must be a valid email address/gi;

function makeStore() {
  const userData = signal<{ id: string; role: 'guest' | 'user' | 'admin' } | null>(null);
  const isAuthenticated = signal(false);
  const error = signal<string | null>(null);
  return {
    userData,
    isAuthenticated,
    error,
    isGuest: computed(() => userData()?.role === 'guest'),
    isUser: computed(() => userData()?.role === 'user'),
    isAdmin: computed(() => userData()?.role === 'admin'),
    canView: computed(() => isAuthenticated()),
    canEdit: computed(() => false),
    canDelete: computed(() => false),
    canCreate: computed(() => false),
    roleDescription: computed(() => ''),
    login: vi.fn(),
    logout: vi.fn(),
    setError: vi.fn(),
    setRole: vi.fn(),
  };
}

describe('SignInComponent (hidden)', () => {
  let SignInComponent: typeof import('./sign-in.component').default;
  let AuthStore: typeof import('@core/state/auth.store').AuthStore;
  let fixture: ComponentFixture<unknown>;
  let root: HTMLElement;
  let store: ReturnType<typeof makeStore>;
  let nativeSubmits: number;
  const countNativeSubmit = (e: Event) => {
    if (!e.defaultPrevented) nativeSubmits++;
    e.preventDefault(); // jsdom can't navigate; count it instead
  };

  beforeAll(async () => {
    SignInComponent = (await import('./sign-in.component')).default;
    AuthStore = (await import('@core/state/auth.store')).AuthStore;
  });

  beforeEach(async () => {
    localStorage.clear();
    store = makeStore();
    nativeSubmits = 0;
    document.addEventListener('submit', countNativeSubmit);
    TestBed.configureTestingModule({
      imports: [SignInComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideAngularSvgIcon(),
        { provide: AuthStore, useValue: store },
      ],
    });
    fixture = TestBed.createComponent(SignInComponent);
    root = fixture.nativeElement as HTMLElement;
    await fixture.whenStable();
  });

  afterEach(() => {
    document.removeEventListener('submit', countNativeSubmit);
    vi.restoreAllMocks();
    localStorage.clear();
  });

  function inputByLabel(text: RegExp, fallback: () => HTMLInputElement | null): HTMLInputElement {
    const label = Array.from(root.querySelectorAll('label')).find((l) =>
      text.test((l.textContent ?? '').trim()),
    );
    const byLabel = label?.htmlFor
      ? (root.querySelector(`[id="${label.htmlFor}"]`) as HTMLInputElement | null)
      : null;
    const el = byLabel ?? fallback();
    if (!el) throw new Error(`input not found: ${text}`);
    return el;
  }

  const email = () =>
    inputByLabel(/^email( address)?$/i, () =>
      root.querySelector('input#email, input[type="email"]'),
    );
  const password = () => inputByLabel(/^password$/i, () => root.querySelector('input#password'));

  function signInButton(): HTMLButtonElement {
    const btn = Array.from(root.querySelectorAll('button')).find((b) =>
      /^sign\s*in$/i.test((b.textContent ?? '').trim()),
    );
    if (!btn) throw new Error('"Sign in" button not found');
    return btn;
  }

  const count = (re: RegExp) => (root.textContent ?? '').match(re)?.length ?? 0;

  async function type(el: HTMLInputElement, value: string) {
    el.focus();
    el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    await fixture.whenStable();
  }

  async function blur(el: HTMLInputElement) {
    el.dispatchEvent(new Event('focusout', { bubbles: true }));
    el.dispatchEvent(new Event('blur'));
    el.blur();
    await fixture.whenStable();
  }

  /** Clicks "Sign in" and lets any async submit action and change detection finish. */
  async function submit() {
    signInButton().click();
    await fixture.whenStable();
    for (let i = 0; i < 3; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      await fixture.whenStable();
    }
  }

  it('shows no error message before any interaction, nor while typing an invalid email', async () => {
    expect(count(REQUIRED)).toBe(0);
    expect(count(EMAIL_FORMAT)).toBe(0);

    await type(email(), 'not-an-email');
    expect(count(REQUIRED)).toBe(0);
    expect(count(EMAIL_FORMAT)).toBe(0);
  });

  it('shows "Required field" for each touched empty field after a submit attempt, and does not log in', async () => {
    await blur(email());
    await blur(password());
    await submit();

    expect(count(REQUIRED)).toBe(2);
    expect(count(EMAIL_FORMAT)).toBe(0);
    expect(store.login).not.toHaveBeenCalled();

    await type(password(), 'Secret123');
    expect(count(REQUIRED)).toBe(1);
    await type(email(), 'jane@example.com');
    expect(count(REQUIRED)).toBe(0);
  });

  it('shows the email-format message for a touched invalid email after a submit attempt, and clears it once corrected', async () => {
    await type(email(), 'not-an-email');
    await blur(email());
    await type(password(), 'Secret123');
    await blur(password());
    await submit();

    expect(count(EMAIL_FORMAT)).toBe(1);
    expect(count(REQUIRED)).toBe(0);
    expect(store.login).not.toHaveBeenCalled();

    await type(email(), 'jane@example.com');
    await blur(email());
    expect(count(EMAIL_FORMAT)).toBe(0);
  });

  it('never calls login while the form is invalid', async () => {
    await submit();
    expect(store.login).not.toHaveBeenCalled();

    await type(email(), 'jane@example.com');
    await blur(email());
    await submit();
    expect(store.login).not.toHaveBeenCalled();

    await type(password(), 'Secret123');
    await type(email(), 'jane@');
    await blur(email());
    await submit();
    expect(store.login).not.toHaveBeenCalled();
  });

  it('calls login once with { email, password } on a valid submit', async () => {
    await type(email(), 'jane@example.com');
    await blur(email());
    await type(password(), 'Secret123');
    await blur(password());
    await submit();

    await vi.waitFor(() => expect(store.login).toHaveBeenCalledTimes(1), {
      timeout: 2000,
      interval: 20,
    });
    expect(store.login).toHaveBeenCalledWith({
      email: 'jane@example.com',
      password: 'Secret123',
    });
    expect(count(REQUIRED) + count(EMAIL_FORMAT)).toBe(0);
  });

  it('never lets the browser submit the form natively (no page reload)', async () => {
    await submit();
    await type(email(), 'jane@example.com');
    await type(password(), 'Secret123');
    await submit();
    expect(nativeSubmits).toBe(0);
  });

  it('toggles the password between hidden and shown with the eye icon', async () => {
    const pw = password();
    expect(pw.type).toBe('password');
    const toggle = pw.parentElement?.querySelector<HTMLElement>('span, button');
    expect(toggle, 'eye toggle next to the password input').toBeTruthy();

    toggle!.click();
    await fixture.whenStable();
    expect(password().type).toBe('text');

    toggle!.click();
    await fixture.whenStable();
    expect(password().type).toBe('password');
  });

  it('navigates to the dashboard once the store has a user', async () => {
    const router = TestBed.inject(Router);
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const navigateByUrl = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);

    store.userData.set({ id: '1', role: 'user' });
    await fixture.whenStable();

    await vi.waitFor(
      () => {
        const targets = [
          ...navigate.mock.calls.map((c) => JSON.stringify(c[0])),
          ...navigateByUrl.mock.calls.map((c) => JSON.stringify(String(c[0]))),
        ];
        expect(targets).toContainEqual(expect.stringMatching(/^(\["\/"\]|"\/")$/));
      },
      { timeout: 2000, interval: 20 },
    );
  });
});
