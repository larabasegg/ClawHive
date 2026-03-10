# ClawGate Router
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

RUN useradd --create-home --shell /bin/bash clawgate \
  && mkdir -p /home/clawgate/router-identity/private /home/clawgate/router-identity/public \
  && chown -R clawgate:clawgate /home/clawgate/router-identity
USER clawgate

EXPOSE 3000

CMD ["node", "dist/index.js"]

