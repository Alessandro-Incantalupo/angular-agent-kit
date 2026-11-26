import { User } from '@admin-dashboard-nx-monorepo/models';
import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { injectBaseUrl } from '@core/CIF/inject-base-url';

@Component({
  selector: 'app-user-detail',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (user.isLoading()) {
      <p data-testid="user-detail-loading">Loading user…</p>
    } @else if (user.error()) {
      <div data-testid="user-detail-error" role="alert">
        <p>The user could not be loaded.</p>
        <button type="button" data-testid="user-detail-retry" (click)="user.reload()">Try again</button>
      </div>
    } @else if (user.hasValue()) {
      <p data-testid="user-detail-name">{{ user.value().name }}</p>
      <p data-testid="user-detail-email">{{ user.value().email }}</p>
    }
  `,
})
export class UserDetailComponent {
  private readonly http = inject(HttpClient);
  private readonly usersUrl = injectBaseUrl()('/users', () => '/users');

  readonly userId = input<string>();

  protected readonly user = rxResource({
    params: () => this.userId() || undefined,
    stream: ({ params: id }) => this.http.get<User>(`${this.usersUrl}/${id}`),
  });
}
