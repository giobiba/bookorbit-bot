# The bot's image. NODE_VERSION has no default on purpose: compose and CI both pass it from .nvmrc,
# so the image can't drift from what CI tests. Build with:
#   NODE_VERSION=$(cat .nvmrc) docker compose up -d --build
ARG NODE_VERSION

FROM node:${NODE_VERSION}-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
# --ignore-scripts: the husky "prepare" hook has no .git here.
RUN npm ci --ignore-scripts
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build

FROM node:${NODE_VERSION}-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY --from=build /app/dist ./dist
# The button icons the bot uploads to Discord.
COPY assets ./assets
# The volume mounted here inherits this owner, so the non-root user can write the SQLite file.
RUN mkdir -p /app/data && chown node:node /app/data
USER node
CMD ["node", "dist/index.js"]
