Review of your PR: changes requested.

1. When I switch between users quickly, the previous user's name sometimes shows up after the new one. The component must only ever show the user whose id is current, whatever order the answers come back in.
2. Please move the request into `UsersService` as `getUserById(id: string): Observable<User>`, next to the other calls, and have the component load the user through it. That keeps the base URL in one place.

Reply when it's ready for another look.
