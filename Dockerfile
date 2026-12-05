# syntax=docker/dockerfile:1

FROM node:26-alpine AS base
WORKDIR /app

# Install all dependencies for building assets and TypeScript
FROM base AS deps
COPY package.json package-lock.json ./
RUN npm ci

# Install production-only dependencies
FROM base AS production-deps
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# Build Vite assets and compile TypeScript via AdonisJS
FROM base AS build
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN node ace build

# Minimal production runtime image
FROM base AS runner
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3333

COPY --from=production-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/build ./

# Ensure the mounted SQLite data directory exists and is writable by the non-root user
RUN mkdir -p /data && chown -R node:node /data

USER node

EXPOSE 3333

CMD ["sh", "-c", "node ace.js migration:run --force && exec node bin/server.js"]
