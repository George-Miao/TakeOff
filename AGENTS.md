# TakeOff

Use the default Nix devshell through direnv or `nix develop`. Run `bun install --frozen-lockfile` on first setup and after dependency changes.

Use Conventional Commits with a single imperative subject and optional scope, for example `fix(flights): prevent gate labels from wrapping`. Omit bodies and trailers.

Keep each external flight or tracking provider in its own module under `server/provider/`. Keep owner records separate from provider observations.

Use only design system components for UI changes. If a component needs to be added or updated, change the design system and its Storybook stories before using it in the app. In the final response, list each component added or updated and describe what changed in the design system and Storybook.

Keep UI copy brief. Prefer clear labels and add explanatory text only when users need it to act.

Show action status in the control that triggered it. Animate loading, success and the return to idle in place without resizing the control or adding a confirmation message below it.

Use smooth transitions or animations for every visual UI change, including elements entering or leaving, state changes, and layout shifts. Verify both directions for sudden jumps. Respect `prefers-reduced-motion`.

Keep the user's workspace and focus unchanged during UI checks and screenshots. Use headless checks when needed. In a visible browser, reuse the same window and tabs and leave them open.

## Finish every round

1. Run `bun run check` and verify the requested behavior with the relevant tests or browser flow.
2. Start `dev` from the project root, or restart the project's existing preview with `dev`. The command rebuilds the browser bundle before starting the server. Leave it running.
3. Open the served app and demonstrate the requested change. Report the working URL and the shortest steps to see it. For environment-only changes, show the command that exercises them. Point to the local password file if needed, never print the password.
