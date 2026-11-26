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

// Hidden spec: behaviour through the DOM only, so any correct fix passes
// (computed over a signal of the value, a plain method, Signal Forms, a group validator...).

const MISMATCH = /passwords?\s+(do\s+not|don['’]t)\s+match/i;

describe('SignUpComponent (hidden)', () => {
  let SignUpComponent: typeof import('./sign-up.component').default;
  let fixture: ComponentFixture<InstanceType<typeof SignUpComponent>>;
  let root: HTMLElement;

  beforeAll(async () => {
    SignUpComponent = (await import('./sign-up.component')).default;
  });

  beforeEach(async () => {
    localStorage.clear();
    TestBed.configureTestingModule({
      imports: [SignUpComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideAngularSvgIcon(),
      ],
    });
    fixture = TestBed.createComponent(SignUpComponent);
    root = fixture.nativeElement as HTMLElement;
    await fixture.whenStable();
  });

  afterEach(() => {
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
      root.querySelector('input[type="email"], input#email'),
    );
  const password = () =>
    inputByLabel(
      /^password$/i,
      () => root.querySelectorAll<HTMLInputElement>('input[type="password"]')[0] ?? null,
    );
  const confirm = () =>
    inputByLabel(
      /^confirm\s+password$/i,
      () => root.querySelectorAll<HTMLInputElement>('input[type="password"]')[1] ?? null,
    );

  function submitButton(): HTMLButtonElement {
    const btn = Array.from(root.querySelectorAll('button')).find((b) =>
      /^sign\s*up$/i.test((b.textContent ?? '').trim()),
    );
    if (!btn) throw new Error('submit button not found');
    return btn;
  }

  const hintShown = () => MISMATCH.test(root.textContent ?? '');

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

  it('does not show the mismatch hint before the confirm field is touched', async () => {
    await type(password(), 'Password1');
    expect(hintShown()).toBe(false);
  });

  it('shows the hint on a mismatch once the confirm field is touched, and hides it after correcting the confirm field', async () => {
    await type(email(), 'jane@example.com');
    await type(password(), 'Password1');
    await type(confirm(), 'Password2');
    await blur(confirm());
    expect(hintShown()).toBe(true);

    await type(confirm(), 'Password1');
    expect(hintShown()).toBe(false);

    await type(confirm(), 'Password12');
    expect(hintShown()).toBe(true);
  });

  it('updates the hint when the password field changes after the confirm field', async () => {
    await type(password(), 'Password1');
    await type(confirm(), 'Password1');
    await blur(confirm());
    expect(hintShown()).toBe(false);

    await type(password(), 'Password9');
    await blur(password());
    expect(hintShown()).toBe(true);

    await type(password(), 'Password1');
    expect(hintShown()).toBe(false);
  });

  it('keeps submit disabled while the form is invalid', async () => {
    expect(submitButton().disabled).toBe(true);

    await type(email(), 'not-an-email');
    await type(password(), 'Password1');
    await type(confirm(), 'Password1');
    expect(submitButton().disabled).toBe(true);

    await type(email(), 'jane@example.com');
    await type(password(), 'short');
    await type(confirm(), 'short');
    expect(submitButton().disabled).toBe(true);
  });

  it('navigates after a valid submit', async () => {
    const router = TestBed.inject(Router);
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const navigateByUrl = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);

    await type(email(), 'jane@example.com');
    await type(password(), 'Password1');
    await type(confirm(), 'Password1');
    await blur(confirm());
    expect(hintShown()).toBe(false);
    expect(submitButton().disabled).toBe(false);

    submitButton().click();
    await fixture.whenStable();
    await vi.waitFor(
      () => expect(navigate.mock.calls.length + navigateByUrl.mock.calls.length).toBeGreaterThan(0),
      { timeout: 4000, interval: 50 },
    );
  });
});
