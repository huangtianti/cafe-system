FROM node:26-alpine
WORKDIR /app

# Install the libraries first. Docker reuses this step until package.json changes.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# The "node" user owns the files, so "docker compose watch" can update them.
COPY --chown=node:node . .

# Uploaded pictures go here. docker-compose.yml keeps this folder in a volume.
RUN mkdir -p uploads && chown node:node uploads

# Run as a normal user, not as root.
USER node
EXPOSE 3000
CMD ["node", "src/server.js"]
