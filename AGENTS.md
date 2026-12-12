# Repository Guidelines

## Project Structure & Module Organization

This repository is an initial workspace: no application source, tests, assets, or build manifests are present. Establish a minimal directory layout when adding the first implementation. Prefer `src/` for source code, `tests/` for automated tests, `assets/` for static resources, and `docs/` for supporting documentation, where applicable. Organize modules by responsibility and keep related code together.

## Build, Test, and Development Commands

No build, test, or local development commands are currently configured. When selecting the project toolchain, document its prerequisites and exact setup, run, build, and test commands in `README.md`. Define repeatable commands in the toolchain’s standard manifest or a task runner. Do not assume commands such as `npm test` or `make build` work until their configuration exists.

## Coding Style & Naming Conventions

No language or formatter has been selected. Once established, use the language’s standard formatter and linter, commit their configuration, and follow their indentation rules consistently. Choose descriptive names, keep functions focused, and use the ecosystem’s normal file and identifier conventions. Avoid mixing unrelated formatting changes into functional changes.

## Testing Guidelines

No testing framework or coverage threshold exists yet. Add tests alongside new behavior using the selected framework’s discovery and naming conventions. Cover expected behavior, boundary conditions, and meaningful failure cases. Document how to run the full suite and individual tests when introducing the framework.

## Commit & Pull Request Guidelines

No readable Git history is available to establish existing commit conventions. Until a convention is adopted, use short, imperative commit subjects, such as `Add initial application scaffold`. Keep commits focused. Pull requests should explain the purpose, summarize changes, link relevant issues, and report validation performed. Include screenshots for visible interface changes and disclose checks that could not be run.

## Security & Configuration

Never commit credentials, tokens, or local secrets. When configuration is introduced, document required variables and provide example values without sensitive data.
