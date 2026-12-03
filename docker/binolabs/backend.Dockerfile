# typo API: the Monkeytype backend with binolabs SSO in place of Firebase.
# Built from the repo root:
#   docker build -f docker/binolabs/backend.Dockerfile -t typo-api .
# It trusts the identity header the binolabs gateway sets, so it must only
# be reachable through that gateway (see NOTICE.md).
FROM node:24.22.1-alpine3.23 AS node-base
RUN npm install --global npm@latest

FROM node-base AS builder
WORKDIR /app

RUN npm i -g pnpm@11.21.0

# Dependency download depends only on the lockfile (cached across edits).
COPY ["pnpm-lock.yaml", "pnpm-workspace.yaml", "./"]
RUN pnpm fetch --frozen-lockfile

COPY ["package.json", "turbo.json", "./"]
COPY packages packages
COPY backend backend

# deploy with injected workspace packages: a --legacy deploy leaves
# @monkeytype/* as symlinks into /app/packages, which the runtime stage
# does not have.
RUN pnpm i --offline --frozen-lockfile && \
    npx turbo run build --filter=@monkeytype/backend... && \
    pnpm --config.inject-workspace-packages=true \
      deploy --filter backend --prod /prod/backend

FROM node-base
COPY --from=builder /prod/backend/node_modules /app/backend/node_modules
COPY --from=builder /prod/backend/dist /app/backend/dist
COPY --from=builder /prod/backend/email-templates /app/backend/email-templates
COPY --from=builder /prod/backend/redis-scripts /app/backend/redis-scripts
COPY --from=builder /prod/backend/private /app/backend/private
COPY docker/binolabs/backend-configuration.json /app/backend/dist/backend-configuration.json
WORKDIR /app/backend/dist
# Baked in: the root filesystem is read-only at runtime, and the backend
# would otherwise write this file on first boot.
ARG server_version=binolabs
RUN mkdir -p /app/backend/dist/logs && chown node /app/backend/dist/logs && \
    echo "${server_version}" > /app/backend/dist/server.version

# prod mode without Firebase, email or anticheat; identity comes from SSO.
ENV MODE=prod \
    BYPASS_ANTICHEAT=true \
    BYPASS_EMAILCLIENT=true \
    BYPASS_FIREBASE=true \
    BINOLABS_SSO_EMAIL_HEADER=X-Binolabs-SSO-Email \
    FRONTEND_URL=https://typo.binolabs.com

EXPOSE 5005
USER node
HEALTHCHECK --interval=30s --timeout=3s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:5005/ || exit 1
CMD ["node", "server.js"]
