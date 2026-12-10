FROM node:22-bookworm-slim AS base

ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable

WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
# pnpm-workspace.yaml lists patchedDependencies; a frozen install fails without their files.
COPY patches ./patches

RUN corepack prepare --activate

FROM base AS prod-deps

RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --prod --frozen-lockfile --ignore-scripts

FROM base AS builder

RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile

COPY . .

RUN pnpm build

FROM node:22-bookworm-slim AS runtime

ENV NODE_ENV=production
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
# adapter-node freezes this at module load, before any application configuration is
# hydrated, so it can only be set here. Diagram-heavy document exports post the
# browser-rendered rasters inline and blow straight past the 512K default.
ENV BODY_SIZE_LIMIT=52428800
WORKDIR /app

COPY --from=prod-deps /app/node_modules ./node_modules
# Regeneration and agent exports render current diagram sources without a user browser.
RUN ./node_modules/.bin/playwright install --with-deps chromium --only-shell \
    && rm -rf /var/lib/apt/lists/*
COPY --from=builder /app/build ./build
# The worker sidecar runs from this same image with a different command.
COPY --from=builder /app/build-worker ./build-worker
COPY --from=builder /app/package.json ./package.json

COPY --from=builder /app/drizzle ./drizzle
COPY --from=builder /app/scripts ./scripts
# Embedded fonts for PDF export (resolved from the working directory).
COPY --from=builder /app/assets ./assets

EXPOSE 3000

CMD ["node", "--import", "./scripts/otel-instrumentation.js", "scripts/start-web.js"]
