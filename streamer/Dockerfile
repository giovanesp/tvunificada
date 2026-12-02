FROM debian:12-slim

ENV DEBIAN_FRONTEND=noninteractive \
    TZ=America/Cuiaba \
    LANG=C.UTF-8

RUN apt-get update && apt-get install -y --no-install-recommends \
        chromium xvfb x11-utils ffmpeg \
        pulseaudio pulseaudio-utils \
        fonts-liberation fonts-dejavu-core fonts-noto-color-emoji \
        ca-certificates tini tzdata curl procps \
    && rm -rf /var/lib/apt/lists/*

# Usuário comum (o PulseAudio não roda como root)
RUN useradd -m -u 1000 -G audio,video streamer

COPY stream.sh /usr/local/bin/stream.sh
RUN sed -i 's/\r$//' /usr/local/bin/stream.sh && chmod +x /usr/local/bin/stream.sh

USER streamer
WORKDIR /home/streamer

ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["/usr/local/bin/stream.sh"]
