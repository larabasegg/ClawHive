# Contributing

Thanks for your interest in contributing to ClawHive. By contributing to this project,
you agree to the terms of the Contributor License Agreement below.

## Contributor License Agreement (CLA)

By submitting code contributions (pull requests, patches, or any other form of code
submission) to this project, you agree that:

1. **Copyright Assignment**: You assign all copyright and related rights in your
   contributions to **MIH AI B.V.**

2. **Licensing**: Your contributions will be licensed under the same license as this
   project (the **MIT License**).

3. **Originality**: You represent that your contributions are your original work and that
   you have the right to assign the copyright to MIH AI B.V.

4. **No Conflicting Obligations**: You are not subject to any agreement or obligation that
   would prevent you from making these contributions.

## Development setup

1. Install dependencies:
   - `npm ci`
2. Create env file:
   - `cp env.example .env`
3. Start local services:
   - `docker compose up -d postgres openclaw`
4. Run migrations:
   - `npm run migrate`
5. Start the router:
   - `npm run dev`

## Validation commands

Before opening a pull request, run:

- `npm run format:check`
- `npm run lint`
- `npm test`
- `npm run build`

## Pull request guidelines

- Keep PRs focused and small where possible.
- Add or update tests for behavioral changes.
- Update docs when changing setup, APIs, or operational behavior.
- Include a short description of:
  - what changed
  - why it changed
  - how you validated it

## Commit messages

Use clear, imperative messages (for example: `fix audit table escaping`).

## Reporting bugs

Please open an issue with:

- reproduction steps
- expected behavior
- actual behavior
- relevant logs (redacted)
