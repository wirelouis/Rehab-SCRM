FROM node:20-alpine

WORKDIR /app

COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

COPY backend/ ./

RUN mkdir -p data/logs data/snapshots

ENV NODE_ENV=production
ENV PORT=3030
ENV HOST=0.0.0.0

EXPOSE 3030

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -q --spider http://127.0.0.1:3030/health || exit 1

CMD ["node", "server.js"]
