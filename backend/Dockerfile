# FormFlow Backend — Hardened Node.js 22 Alpine Dockerfile
# Zero secrets are hardcoded here or passed via Docker build ARG.
FROM node:22-alpine

WORKDIR /app

# Dependency caching layer: install dependencies before copying source code
COPY package*.json ./
RUN npm ci --omit=dev

# Application source code
COPY src ./src

# Run as non-root user for least privilege
USER node

# Zero-dependency inline Node HTTP health probe (no curl/wget needed on Alpine)
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
  CMD node -e "require('http').get('http://127.0.0.1:3000/api/health', (res) => { res.resume(); process.exit(res.statusCode === 200 ? 0 : 1); }).on('error', () => process.exit(1));"

# Documents internal listening port only (does NOT publish to the host/internet)
EXPOSE 3000

CMD ["node", "src/server.js"]
