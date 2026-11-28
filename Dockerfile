FROM node:24-bookworm-slim
WORKDIR /app

RUN npm install --global bun@1.4.5
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

COPY . .
RUN npm run build

ENV NODE_ENV=production
USER node
CMD ["node", "server.ts"]
