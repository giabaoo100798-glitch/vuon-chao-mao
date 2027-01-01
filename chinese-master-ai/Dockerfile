# syntax=docker/dockerfile:1
FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/core/package.json packages/core/
COPY packages/ai/package.json packages/ai/
COPY server/package.json server/
COPY app/package.json app/
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build -w app
# Cài lại riêng phần máy chủ cần khi chạy.
RUN rm -rf node_modules && npm ci --omit=dev --workspace server --workspace packages/core --workspace packages/ai --no-audit --no-fund

FROM node:24-bookworm-slim
# ffmpeg nén giọng đọc để điện thoại tải nhanh hơn.
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production DATA_DIR=/data MODEL_DIR=/models PORT=8787
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/packages ./packages
COPY --from=build /app/server ./server
COPY --from=build /app/scripts/download-models.ts ./scripts/
COPY --from=build /app/app/dist ./app/dist
COPY --from=build /app/app/public/content ./app/public/content
RUN mkdir -p /data /models && chown node:node /data /models
USER node
VOLUME ["/data", "/models"]
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s CMD node -e "fetch('http://127.0.0.1:8787/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
# Lần đầu chạy sẽ tải mô hình giọng nói vào /models; những lần sau chỉ kiểm tra lại.
CMD ["sh", "-c", "node scripts/download-models.ts && exec node server/src/index.ts"]
