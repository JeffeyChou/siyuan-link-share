FROM node:24-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY server ./server
USER node
ENV HOST=0.0.0.0
EXPOSE 6817
CMD ["node","server/index.mjs"]
