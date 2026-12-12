# ANIMATRIXX-MD — single-stage image, no build step for the panel.
FROM node:20-slim

# ffmpeg for stickers/audio, python for yt-dlp
RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg python3 python3-pip zip ca-certificates \
 && pip3 install --no-cache-dir --break-system-packages -U yt-dlp \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package*.json ./
RUN npm install --omit=dev

COPY . .

# auth/ and data/ are volumes — never baked into the image
ENV NODE_ENV=production \
    PANEL_HOST=0.0.0.0 \
    PANEL_PORT=3000

EXPOSE 3000
CMD ["node", "index.js"]
