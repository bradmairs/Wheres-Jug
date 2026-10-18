FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY VERSION ./
COPY server ./server
COPY public ./public
ENV NODE_ENV=production DATA_DIR=/app/data PORT=3000
VOLUME /app/data
EXPOSE 3000
CMD ["node", "--disable-warning=ExperimentalWarning", "server/index.js"]
