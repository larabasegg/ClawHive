# Contributing

Thanks for your interest in contributing to ClawGate.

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
