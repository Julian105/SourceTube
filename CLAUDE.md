# Working on SourceTube

## Tests

- Every new feature comes with unit tests in `tests/unit`, in the same commit, without being asked.
- Every bug fix starts with a test that fails because of the bug.
- Unit tests need no internet. Use stand-ins, like the fake `yt-dlp` in `tests/unit/ytdlp.test.ts`.
- Check that a new test can fail: break the code briefly and see whether the test notices.
- Screens (`.vue` files) have no unit tests. Put logic worth testing in a `.ts` file instead.
- Before committing, `npm run typecheck` and `npm test` must pass. Also run `npm run test:vpn` after changes in `src/main/network`.

## Drawing of the code

- `architecture.svg` is updated with every change, in the same commit: run `npm run architecture`. A unit test fails if it is out of date.
- List new files in `scripts/architecture.mjs`, with a few words on what they do. If files change their role or how they are connected, change the texts, groups and arrows there too, and look at the result.
