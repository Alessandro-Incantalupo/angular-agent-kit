import { User } from '@admin-dashboard-nx-monorepo/models';
import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { catchError, combineLatest, map, of, startWith, switchMap } from 'rxjs';
import { UsersService } from '../../services/user.service';

type State = { kind: 'idle' } | { kind: 'loading' } | { kind: 'error' } | { kind: 'loaded'; user: User };

@Component({
  selector: 'app-user-detail',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @switch (state().kind) {
      @case ('loading') {
        <p data-testid="user-detail-loading">Loading user…</p>
      }
      @case ('error') {
        <div data-testid="user-detail-error" role="alert">
          <p>The user could not be loaded.</p>
          <button type="button" data-testid="user-detail-retry" (click)="retry()">Try again</button>
        </div>
      }
      @case ('loaded') {
        <p data-testid="user-detail-name">{{ loaded()?.name }}</p>
        <p data-testid="user-detail-email">{{ loaded()?.email }}</p>
      }
    }
  `,
})
export class UserDetailComponent {
  private readonly usersService = inject(UsersService);
  readonly userId = input<string>();
  private readonly attempt = signal(0);

  protected readonly state = toSignal(
    combineLatest([toObservable(this.userId), toObservable(this.attempt)]).pipe(
      switchMap(([id]) =>
        !id
          ? of<State>({ kind: 'idle' })
          : this.usersService.getUserById(id).pipe(
              map((user): State => ({ kind: 'loaded', user })),
              catchError(() => of<State>({ kind: 'error' })),
              startWith<State>({ kind: 'loading' }),
            ),
      ),
    ),
    { initialValue: { kind: 'idle' } as State },
  );
  protected readonly loaded = computed(() => {
    const s = this.state();
    return s.kind === 'loaded' ? s.user : undefined;
  });

  protected retry() {
    this.attempt.update((n) => n + 1);
  }
}
