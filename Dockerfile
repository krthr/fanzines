# syntax=docker/dockerfile:1

FROM node:26-alpine AS base
WORKDIR /app

# Install all dependencies for building assets and TypeScript
FROM base AS deps
COPY package.json package-lock.json .npmrc ./
RUN --mount=type=secret,id=ADONISJS_PLUS_TOKEN \
    printf '\n//plus.adonisjs.com/registry/:_authToken=%s\n' "$(cat /run/secrets/ADONISJS_PLUS_TOKEN)" >> .npmrc \
    && npm ci \
    && rm -f .npmrc

# Install production-only dependencies
FROM base AS production-deps
COPY package.json package-lock.json .npmrc ./
RUN --mount=type=secret,id=ADONISJS_PLUS_TOKEN \
    printf '\n//plus.adonisjs.com/registry/:_authToken=%s\n' "$(cat /run/secrets/ADONISJS_PLUS_TOKEN)" >> .npmrc \
    && npm ci --omit=dev \
    && rm -f .npmrc

# Build Vite assets and compile TypeScript via AdonisJS
FROM base AS build
ARG POSTHOG_PROJECT_ID
ARG POSTHOG_HOST
ARG SOURCE_COMMIT
ARG APP_VERSION
ARG GIT_SHA
ENV POSTHOG_PROJECT_ID=${POSTHOG_PROJECT_ID} \
    POSTHOG_HOST=${POSTHOG_HOST} \
    APP_VERSION=${APP_VERSION:-$SOURCE_COMMIT} \
    GIT_SHA=${GIT_SHA:-$SOURCE_COMMIT}
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN --mount=type=secret,id=POSTHOG_API_KEY,required=false \
    --mount=type=secret,id=SOURCE_COMMIT,required=false \
    if [ -s /run/secrets/POSTHOG_API_KEY ]; then \
      export POSTHOG_API_KEY="$(cat /run/secrets/POSTHOG_API_KEY)"; \
    fi \
    && if [ -z "$SOURCE_COMMIT" ] && [ -s /run/secrets/SOURCE_COMMIT ]; then \
      export SOURCE_COMMIT="$(cat /run/secrets/SOURCE_COMMIT)"; \
    fi \
    && node ace build \
    && if [ -d /app/build/public ]; then find /app/build/public -type f -name '*.map' -delete; fi

# Minimal production runtime image
FROM base AS runner
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3333

COPY --from=production-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/build ./

# Ensure the mounted SQLite data and Drive storage directories exist and are writable by the non-root user
RUN mkdir -p /data /storage && chown -R node:node /data /storage

ARG SOURCE_COMMIT
ARG APP_VERSION
ENV APP_VERSION=${APP_VERSION:-$SOURCE_COMMIT}

USER node

EXPOSE 3333

CMD ["sh", "-c", "node ace.js migration:run --force && exec node bin/server.js"]
