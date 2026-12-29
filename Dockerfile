FROM node:22-bookworm-slim
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json .npmrc ./
RUN npm ci
COPY . .
RUN npm run build && mkdir -p /data && chown -R node:node /data .next
ENV NODE_ENV=production ARCHIVE_DIR=/archive DATA_DIR=/data
USER node
EXPOSE 3000
CMD ["npx", "next", "start", "-H", "0.0.0.0"]
