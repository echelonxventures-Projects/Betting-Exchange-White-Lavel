FROM node:22-alpine AS base
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY packages/contracts/package.json packages/contracts/
COPY packages/db/package.json packages/db/
RUN npm ci --workspaces --include-workspace-root --if-present

FROM base AS build
COPY tsconfig.base.json ./
COPY packages packages
COPY apps/api apps/api
RUN npm run build -w @betx/api

FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
RUN addgroup -S betx && adduser -S betx -G betx
COPY --from=base /app/node_modules node_modules
COPY --from=base /app/package.json package.json
COPY --from=build /app/packages packages
COPY --from=build /app/apps/api apps/api
COPY --from=build /app/apps/api/src/scripts apps/api/src/scripts
USER betx
EXPOSE 4000
CMD ["npx", "tsx", "apps/api/src/server.ts"]