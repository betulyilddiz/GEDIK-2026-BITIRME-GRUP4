FROM node:22-alpine AS app
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
CMD ["npm", "run", "dev"]

FROM app AS verify
RUN npm run build && npm run build:live

FROM app AS runtime
