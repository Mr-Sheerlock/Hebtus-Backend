FROM node:14-alpine

WORKDIR /app

# Install production dependencies only (pm2 is the process manager used below)
COPY package*.json ./
RUN npm install --production && npm install -g pm2

COPY . .

EXPOSE 3001

CMD ["pm2-runtime", "start", "server.js"]
