import { User } from '@admin-dashboard-nx-monorepo/models';
import { ChangeDetectionStrategy, Component, effect, inject, input, signal } from '@angular/core';
import { UsersService } from '../../services/user.service';

@Component({
  selector: 'app-user-detail',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (loading()) {
      <p data-testid="user-detail-loading">Loading user…</p>
    } @else if (failed()) {
      <div data-testid="user-detail-error" role="alert">
        <p>The user could not be loaded.</p>
        <button type="button" data-testid="user-detail-retry" (click)="load(userId())">Try again</button>
      </div>
    } @else if (user(); as u) {
      <p data-testid="user-detail-name">{{ u.name }}</p>
      <p data-testid="user-detail-email">{{ u.email }}</p>
    }
  `,
})
export class UserDetailComponent {
  private readonly usersService = inject(UsersService);
  readonly userId = input<string>();
  protected readonly user = signal<User | undefined>(undefined);
  protected readonly loading = signal(false);
  protected readonly failed = signal(false);

  constructor() {
    effect(() => this.load(this.userId()));
  }

  protected load(id: string | undefined) {
    if (!id) return;
    this.loading.set(true);
    this.failed.set(false);
    this.usersService.getUserById(id).subscribe({
      next: (u) => {
        this.user.set(u);
        this.loading.set(false);
      },
      error: () => {
        this.failed.set(true);
        this.loading.set(false);
      },
    });
  }
}
