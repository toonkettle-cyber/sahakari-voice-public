# Stage 1: build the member app (React + Vite). Dev dependencies stay in this stage.
FROM node:22-alpine AS web
WORKDIR /app
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY seed/package.json seed/
COPY bridge/package.json bridge/
COPY cloud/package.json cloud/
COPY web/package.json web/
COPY apps/ledger/package.json apps/ledger/
RUN npm ci --workspace web --include-workspace-root=false
COPY lang lang
# web imports shared/*.js and cloud/derived.js (dependency-free) at build time
COPY shared shared
COPY cloud/derived.js cloud/derived.js
COPY web web
RUN npm run build -w web

# Stage 2: one light runtime image for every service; docker-compose.yml picks the command.
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production \
    NODE_OPTIONS=--disable-warning=ExperimentalWarning
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY seed/package.json seed/
COPY bridge/package.json bridge/
COPY cloud/package.json cloud/
COPY web/package.json web/
COPY apps/ledger/package.json apps/ledger/
RUN npm ci --omit=dev && npm cache clean --force
COPY lang lang
COPY shared shared
COPY seed seed
COPY bridge bridge
COPY cloud cloud
COPY apps apps
COPY --from=web /app/web/dist web/dist
RUN mkdir -p /data && chown node:node /data
USER node
CMD ["node", "cloud/server.js"]
