FROM node:22-alpine AS build

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json tsup.config.ts vite.config.ts ./
COPY src ./src

RUN npm run build

FROM node:22-alpine AS runtime

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=7860

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY --from=build /app/dist ./dist
COPY --from=build /app/src/services/builtin-templates ./src/services/builtin-templates
COPY --from=build /app/src/mcp/defaults ./src/mcp/defaults

RUN mkdir -p /home/node/.roadmap-mcp && chown -R node:node /home/node/.roadmap-mcp

USER node

EXPOSE 7860

CMD ["node", "dist/index.js"]
