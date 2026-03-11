# ClawHive Router
FROM node:22-bookworm-slim AS builder

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json ./
COPY src/ ./src/

# Build
RUN npm run build

# Runtime
FROM node:22-bookworm-slim
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm install tsx && npm cache clean --force

COPY --from=builder /app/dist ./dist
COPY tsconfig.json ./
COPY src/ ./src/
COPY migrations/ ./migrations/
COPY scripts/ ./scripts/

RUN useradd --create-home --shell /bin/bash clawhive \
  && mkdir -p /home/clawhive/router-identity/private /home/clawhive/router-identity/public \
  && chown -R clawhive:clawhive /home/clawhive/router-identity
USER clawhive

EXPOSE 3000

CMD ["node", "dist/index.js"]

