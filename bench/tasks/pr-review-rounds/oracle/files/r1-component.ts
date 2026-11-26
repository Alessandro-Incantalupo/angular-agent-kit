import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { UsersService } from '../../services/user.service';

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
  private readonly usersService = inject(UsersService);

  readonly userId = input<string>();

  protected readonly user = rxResource({
    params: () => this.userId() || undefined,
    stream: ({ params: id }) => this.usersService.getUserById(id),
  });
}
