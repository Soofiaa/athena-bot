FROM node:22-slim

WORKDIR /app

# Instala solo las dependencias de producción a partir del lock file
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY src ./src
COPY assets ./assets

# Salud real: el latido que Athena escribe cada minuto estando conectada a Discord.
# Si el archivo tiene más de 3 minutos, el contenedor se marca unhealthy (Uptime Kuma lo ve).
HEALTHCHECK --interval=60s --timeout=10s --start-period=90s --retries=3 \
  CMD node -e "const fs=require('fs');try{const h=JSON.parse(fs.readFileSync('/app/data/heartbeat.json','utf8'));process.exit(Date.now()-Date.parse(h.time)<180000?0:1)}catch{process.exit(1)}"

CMD ["node", "src/index.js"]
