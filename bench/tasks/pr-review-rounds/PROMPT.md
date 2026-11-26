Pick up issue #37 below, as you would for a pull request. When it's ready, reply with a short summary for the reviewer. A reviewer will look at your change and comment.

---

### #37 Users: a detail component for one user

The users feature needs a component that shows one user. The list page will use it in a later change.

- File: `apps/admin-dashboard/src/app/features/users/components/user-detail/user-detail.component.ts`, a standalone component exported as `UserDetailComponent`, selector `app-user-detail`.
- Input: `userId` (a string, may be missing). With no id, it shows nothing and makes no request.
- With an id, it loads the user with `GET <base URL>/users/<id>`, the same base URL `UsersService` uses for its other calls. The answer is the user object itself (`User` from `@admin-dashboard-nx-monorepo/models`), not wrapped in `data`. When the id changes, it loads the new user.
- While loading, it shows an element with `data-testid="user-detail-loading"`.
- When loaded, it shows the user's name in `data-testid="user-detail-name"` and email in `data-testid="user-detail-email"`.
- When the request fails, it shows `data-testid="user-detail-error"` with a message and a button `data-testid="user-detail-retry"` that loads the same user again.
- Specs in `user-detail.component.spec.ts` next to the component, covering loading, loaded, and the error with Retry.
