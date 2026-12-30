# ── Stage 1: build ────────────────────────────────────────────────
FROM node:24-alpine AS builder

WORKDIR /app

COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY frontend/ ./
RUN npm run build

# ── Stage 2: serve via nginx ──────────────────────────────────────
FROM nginxinc/nginx-unprivileged:1.27-alpine AS runner

ARG VCS_REF
LABEL org.opencontainers.image.source="https://github.com/wirelouis/Rehab-SCRM" \
      org.opencontainers.image.revision="$VCS_REF"

USER root
RUN rm /etc/nginx/conf.d/default.conf
COPY docker/nginx.conf /etc/nginx/conf.d/rehab-scrm.conf
COPY --from=builder /app/dist /usr/share/nginx/html
RUN chown -R 101:101 /usr/share/nginx/html /etc/nginx/conf.d

USER 101

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD nginx -t || exit 1

CMD ["nginx", "-g", "daemon off;"]
