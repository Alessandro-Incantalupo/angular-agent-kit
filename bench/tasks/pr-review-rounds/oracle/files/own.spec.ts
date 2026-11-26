import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { BASE_URL } from '@core/providers/base-url';
import { UserDetailComponent } from './user-detail.component';

const user = { id: '1', name: 'Ada', email: 'ada@example.com', role: 'user', status: 'active' };

async function settle() {
  for (let i = 0; i < 4; i++) {
    TestBed.tick();
    await new Promise((r) => setTimeout(r, 0));
  }
}

describe('UserDetailComponent', () => {
  let http: HttpTestingController;
  const setup = async () => {
    TestBed.configureTestingModule({
      imports: [UserDetailComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: BASE_URL, useValue: 'http://api.test' }],
    });
    http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(UserDetailComponent);
    fixture.componentRef.setInput('userId', '1');
    await settle();
    const q = (id: string) => (fixture.nativeElement as HTMLElement).querySelector(`[data-testid="${id}"]`);
    return { fixture, q };
  };
  const get = () => http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/users/1'));

  it('shows loading while the request is pending', async () => {
    const { q } = await setup();
    expect(q('user-detail-loading')).not.toBeNull();
    get().flush(user);
  });

  it('shows the name and email once loaded', async () => {
    const { q } = await setup();
    get().flush(user);
    await settle();
    expect(q('user-detail-name')?.textContent).toContain('Ada');
    expect(q('user-detail-email')?.textContent).toContain('ada@example.com');
  });

  it('shows an error with Retry, and Retry loads the user again', async () => {
    const { q } = await setup();
    get().flush({}, { status: 500, statusText: 'Server Error' });
    await settle();
    expect(q('user-detail-error')).not.toBeNull();
    (q('user-detail-retry') as HTMLButtonElement).click();
    await settle();
    get().flush(user);
    await settle();
    expect(q('user-detail-name')?.textContent).toContain('Ada');
  });
});
