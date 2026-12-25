# Project Guidelines

## Git Commit Messages

**All commit messages must be written in English.**

### Format

Follow [Conventional Commits](https://www.conventionalcommits.org/) specification:

```
<type>[optional scope]: <description>

[optional body]

[optional footer(s)]
```

### Types

- `feat`: A new feature
- `fix`: A bug fix
- `docs`: Documentation only changes
- `style`: Changes that do not affect the meaning of the code (white-space, formatting, etc)
- `refactor`: A code change that neither fixes a bug nor adds a feature
- `perf`: A code change that improves performance
- `test`: Adding missing tests or correcting existing tests
- `chore`: Changes to the build process or auxiliary tools

### Examples

```
feat: add task priority sorting to kanban board

fix: resolve CI build failure by switching from Taobao registry to npm official registry

docs: update README with installation instructions

refactor(storage): simplify task update logic
```

## Git Workflow (git flow)

This repository uses [git flow](https://github.com/nvie/gitflow) (AVH Edition). Every change must follow the branch model:

- `main` — production branch; only release and hotfix merges land here, and every release is tagged on `main`
- `develop` — integration branch for the next release; the default working branch
- `feature/<name>` — new features; started from and finished into `develop`
- `bugfix/<name>` — non-urgent fixes; started from and finished into `develop`
- `release/<version>` — release preparation; started from `develop` and finished into `main` and `develop`
- `hotfix/<version>` — urgent production fixes; started from `main` and finished into `main` and `develop`

Never commit directly to `main` or `develop`. Create a git flow branch, make commits there and finish the branch (or open a PR into `develop`) when done. Commit messages still follow Conventional Commits in English.

```bash
git flow feature start <name>      # start feature work from develop
git flow feature finish <name>     # merge back into develop and delete the branch
git flow bugfix start <name>
git flow bugfix finish <name>
git flow release start 0.5.1
git flow release finish 0.5.1
git flow hotfix start 0.5.1
git flow hotfix finish 0.5.1
```

## Build & Test Commands

```bash
# Development
npm run dev              # Rebuild the server bundle in watch mode
npm run dev:web          # Frontend dev server (port 7861, proxies /api to 7863)
npm run dev:server       # Backend server for development (port 7863)
npm run dev:full         # Build, then start both dev servers

# Building
npm run build            # Full build (server bundle + web app)
npm run build:web        # Build only web frontend

# Docker
docker compose up -d --build   # Build and start the app on port 7860
docker build -t roadmap-mcp .  # Build the image only

# Type checking
npm run typecheck        # Run TypeScript type checking without emitting

# Testing
npm run test             # Run tests in watch mode
npm run test:unit        # Run unit tests once
npm run test:e2e         # Frontend E2E tests (Playwright, builds and runs an isolated server on port 7870)
npm run test:e2e:ui      # Frontend E2E tests in Playwright UI mode
npx playwright install chromium  # Install the Playwright browser once (or use system Chromium)

# Run a single test file
npx vitest run tests/unit/storage.test.ts

# Run tests matching a pattern
npx vitest run --reporter=verbose --testNamePattern="createProject"
```

## Architecture & Layering

- `src/models/` — the only home of public data types: entities, inputs, read models, templates, backups, stats, workspace and next-task types.
- `src/storage/` — file and data persistence only: `saveProject`, `readProject`, `readAllProjects`, `mutateProject`, `deleteProject`, task description files, template files, backup primitives, paths and the project change watcher. No business rules; nothing outside this folder reads or writes storage files.
- `src/services/` — business logic only: `ProjectService`, `TaskService`, `GraphService`, `TagService`, `NextTaskService`, `TaskTemplateService`, `ProjectTemplateService`, `WorkspaceService`, `BackupService`, `ProjectEventsService`, `TaskDependencyService`, `task-description.ts`, `project-stats-service.ts`, `graph-layout.ts`. Services get data from storage and process it; only `WorkspaceService` touches the user's workspace marker files.
- `src/mcp/` — MCP interface over Streamable HTTP (`/mcp`): server and transport, tools (zod validation and response shaping), resources, prompts, built-in defaults. Tools and resources call services only; no storage or `fs` access (built-in default loaders excepted).
- `src/web/` — HTTP and UI interface: Express routes call services, SSE goes through `ProjectEventsService`, static web app is served from `dist/web/app`. No storage or `fs` access except `existsSync` for its own assets and `package.json` metadata.
- `src/app.ts` — composition root: `RoadmapApp` starts one `WebServer` (UI, `/api`, `/mcp`) and runs `TaskService.migrateDescriptions()` on startup.

## Code Style Guidelines

### TypeScript

- **Target**: ES2022 with NodeNext module resolution
- **Strict mode**: Enabled - all strict TypeScript options must pass
- **Unused code**: Not allowed (noUnusedLocals, noUnusedParameters)
- **Implicit returns**: Not allowed (noImplicitReturns)

### Imports & Modules

- Use ES modules (`"type": "module"` in package.json)
- Include `.js` extension in imports: `import { foo } from './bar.js'`
- Prefer named imports over default imports
- Group imports: built-ins → external → internal (separated by blank line)

Example:

```typescript
import { readFile } from 'fs/promises';
import { join } from 'path';

import { z } from 'zod';

import { Project } from '../models/index.js';
import { readJsonFile } from '../storage/file-helpers.js';
```

### Naming Conventions

- **Files**: kebab-case (e.g., `file-helpers.ts`, `project-tools.ts`)
- **Classes**: PascalCase (e.g., `ProjectStorage`, `TaskManager`)
- **Interfaces/Types**: PascalCase (e.g., `ProjectData`, `TaskStatus`)
- **Functions/Variables**: camelCase (e.g., `createProject`, `readProject`)
- **Constants**: UPPER_SNAKE_CASE for true constants only
- **Private class members**: Use `private` modifier (not `#` prefix)

### Types

- Always define explicit return types for public functions
- Use `interface` for object shapes that may be extended
- Use `type` for unions, intersections, and complex types
- Prefer `null` over `undefined` for optional values
- All dates are stored as ISO 8601 strings

Example:

```typescript
export interface Project {
  id: string;
  name: string;
  dueDate: string | null; // ISO 8601 date string or null
}

export type ProjectStatus = 'active' | 'completed' | 'archived';
```

### Error Handling

- Use explicit error checking instead of try-catch when possible
- Always check for `ENOENT` errors when reading files
- Log errors to `console.error` with descriptive messages
- Exit process with code 1 on fatal errors

Example:

```typescript
async readProject(projectId: string): Promise<ProjectData | null> {
  try {
    const filePath = this.getFilePath(projectId);
    return await readJsonFile<ProjectData>(filePath);
  } catch (error) {
    if (error instanceof Error && error.message.includes('ENOENT')) {
      return null;
    }
    throw error;
  }
}
```

### Comments & Documentation

- Use JSDoc for public methods and functions
- Keep comments concise and up-to-date
- Explain "why" not "what" (code should be self-documenting)

Example:

```typescript
/**
 * Create a new project with generated ID and timestamps
 * @param input - Project creation data (without ID/timestamps)
 * @returns Service result with the complete project data including generated fields
 */
async create(input: CreateProjectInput): Promise<ServiceResult<ProjectData>> {
  // Implementation...
}
```

### Testing

- Use Vitest with globals enabled
- Test file pattern: `tests/**/*.{test,spec}.{js,ts}`
- Use `describe`/`it` blocks for organizing tests
- Use `beforeEach`/`afterEach` for setup/teardown
- Tests should be independent and not rely on execution order
- Frontend E2E tests live in `tests/e2e/` and use Playwright (`playwright.config.ts`); `tests/e2e/server.mjs` starts the built app on port 7870 with an isolated temporary `HOME` storage, and `npm run test:e2e` builds before running
- Playwright uses a system Chromium when available (`PLAYWRIGHT_CHROMIUM_EXECUTABLE` overrides the path) or the browser installed with `npx playwright install chromium`
- Prefer stable role/label selectors; the web UI exposes dialog roles and labels for forms and kanban actions

Example:

```typescript
describe('ProjectStorage', () => {
  let storage: ProjectStorage;

  beforeEach(() => {
    storage = new ProjectStorage();
  });

  describe('createProject', () => {
    it('should create a project with valid input', async () => {
      // Test code...
    });
  });
});
```

## Dependencies

- **Always use npm official registry** (`https://registry.npmjs.org/`)
- Do not use Taobao mirror or other third-party registries
- The `.npmrc` file enforces this - do not override it
- Node.js version requirement: `>=20.0.0`

## Formatting

Prettier is configured in `.prettierrc.json` (two spaces, single quotes, semicolons, `printWidth: 140`, LF) and wired into npm scripts:

```bash
npm run format         # format the repository
npm run format:check   # verify formatting without writing
```

## Pre-commit Checklist

Before committing, ensure:

1. Changes are on a git flow branch (`feature/...`, `bugfix/...`, `release/...`, `hotfix/...`), not directly on `main`/`develop`
2. `npm run typecheck` passes
3. `npm run test:unit` passes
4. `npm run test:e2e` passes for frontend changes (requires Chromium; see Build & Test Commands)
5. `npm run format:check` passes
6. Code follows existing patterns in the codebase
7. Commit message follows Conventional Commits format (in English)

## Release Workflow

Roadmap-mcp is distributed as a Docker image built from this repository. The npm package is private and is not published.

### Version Numbering

Follow [Semantic Versioning](https://semver.org/):

- `MAJOR.MINOR.PATCH`
- **MAJOR**: Breaking changes
- **MINOR**: New features (backward compatible)
- **PATCH**: Bug fixes

### Pre-release Checklist

Before releasing a new version, ensure:

1. **Start a release branch** from `develop`:

   ```bash
   git flow release start 0.5.1
   ```

2. **Update CHANGELOG and version**
   - View changes since last tag: `git log v0.5.0..HEAD --oneline`
   - Add new version section at the TOP of CHANGELOG.md
   - Categorize changes: Added / Changed / Fixed / Removed
   - Format: `## [0.5.1] - 2026-02-26`
   - Bump the version: `npm version patch --no-git-tag-version` (or `minor` / `major`)

3. **Run checks**

   ```bash
   npm run format:check
   npm run typecheck
   npm run test:unit
   npm run test:e2e
   ```

4. **Build verification**

   ```bash
   npm run build
   docker build -t roadmap-mcp:ci .
   ```

5. **Commit the release preparation** on the release branch:
   ```bash
   git add CHANGELOG.md package.json package-lock.json
   git commit -m "chore(release): 0.5.1"
   ```

### How to Release

1. **Finish the release branch**:

   ```bash
   git flow release finish -m "Release 0.5.1" 0.5.1
   ```

   git flow merges the release into `main`, creates the `v0.5.1` tag on `main`, merges back into `develop` and deletes the release branch.

2. **Push production, develop and tags**:

   ```bash
   git push origin main
   git push origin develop
   git push origin --tags
   ```

3. **CI verifies and publishes the release**: GitHub Actions runs formatting, type checking, unit tests, E2E tests and the build on Node.js 20.x and 22.x; the `v<version>` tag triggers the `docker` job, which rebuilds the `node:22-alpine` image and pushes `blitz9/roadmap-mcp:<version>` and `blitz9/roadmap-mcp:latest` to Docker Hub.

### How to Hotfix

1. Start from `main`: `git flow hotfix start 0.5.1`
2. Fix the issue, run checks and commit on the hotfix branch
3. Finish with `git flow hotfix finish -m "Hotfix 0.5.1" 0.5.1` (merges into `main` and `develop`, creates the tag) and push `main`, `develop` and tags

### Docker Hub Publishing

- Images are published to Docker Hub by `.github/workflows/main-ci.yml` when a new release tag `v*` is pushed (tags are created on `main` by `git flow release finish` / `git flow hotfix finish`).
- Version rule: the git tag `v<version>`, the `package.json` version and the Docker image tag `<version>` must match; the workflow verifies both the version and that the tagged commit is on `main`. `:latest` points to the latest released image.
- Image names: `blitz9/roadmap-mcp:<version>` and `blitz9/roadmap-mcp:latest`; the runtime image is based on `node:22-alpine`.
- Required GitHub repository secrets: `DOCKERHUB_USERNAME` and `DOCKERHUB_TOKEN` (Docker Hub access token with Read & Write permissions). The published Docker Hub repository is `blitz9/roadmap-mcp`.

### CI/CD Flow

- Workflow `.github/workflows/main-ci.yml` is triggered only by new release tag pushes (`v*`), not by branch pushes or pull requests:
  1. `verify` checks that the tag commit is on `main` and that `v<version>` matches `package.json`
  2. `test` (`npm run format:check`, `npm run typecheck`, `npm run test:unit`, `npm run build` on Node.js 20.x and 22.x) and `e2e` (Playwright Chromium, `npm run test:e2e` on Node.js 22.x) run against the verified tag
  3. `docker` pushes `blitz9/roadmap-mcp:<version>` and `:latest` with `docker/build-push-action` after both checks pass
- Run checks locally before merging branches: branch pushes and pull requests are not tested automatically.
- Nothing is published to npm; users run the container from source (`docker compose up -d --build`) or pull the published Docker Hub image (`docker pull blitz9/roadmap-mcp:<version>` or `blitz9/roadmap-mcp:latest`).

### Development Commands

```bash
# Development
npm run dev:web        # Frontend dev server (port 7861, with HMR)
npm run dev:server     # Backend server (port 7863)
npm run dev:full       # Build, then start both dev servers

# Build & Test
npm run build          # Full build
npm run typecheck      # TypeScript check
npm run test:unit      # Unit tests
npm run test:e2e       # Frontend E2E tests (Playwright)
npm run format         # Format the repository
npm run format:check   # Verify formatting

# Docker
docker compose up -d --build   # Run the app on port 7860

# Git flow
git flow feature start <name>    # Start work from develop
git flow feature finish <name>   # Merge back into develop
```
