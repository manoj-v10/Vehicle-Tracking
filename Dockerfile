FROM node:22-bookworm-slim AS build
WORKDIR /srv/fleet
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev
FROM node:22-bookworm-slim
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4317
WORKDIR /srv/fleet
COPY --from=build --chown=node:node /srv/fleet/dist dist
COPY --from=build --chown=node:node /srv/fleet/node_modules node_modules
COPY --from=build --chown=node:node /srv/fleet/db db
COPY --from=build --chown=node:node /srv/fleet/package.json .
USER node
EXPOSE 4317
CMD ["node","dist/server.js"]
