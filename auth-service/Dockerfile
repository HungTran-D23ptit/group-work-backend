FROM node:20-alpine AS builder
WORKDIR /app
COPY package*.json ./
RUN npm install --ignore-scripts --legacy-peer-deps
COPY . .
RUN npm run build

FROM node:20-alpine AS runner
WORKDIR /app
RUN apk add --no-cache wget
COPY package*.json ./
RUN npm install --omit=dev --ignore-scripts --legacy-peer-deps
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/src/languages ./src/languages
EXPOSE 9001
CMD ["node", "dist/main"]
