# Multi-stage production Dockerfile for FinCore Core Business API & Worker
FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json ./
COPY services/api/package.json ./services/api/
COPY apps/web/package.json ./apps/web/
RUN npm ci --workspace=services/api

COPY services/api ./services/api
RUN npm --workspace=services/api run prisma:generate && npm --workspace=services/api run build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

RUN addgroup -g 1001 -S fincore && adduser -S fincore -u 1001

COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/services/api/package.json ./services/api/
COPY --from=builder /app/services/api/dist ./services/api/dist
COPY --from=builder /app/services/api/prisma ./services/api/prisma

USER fincore
EXPOSE 4000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:4000/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "services/api/dist/src/server.js"]
