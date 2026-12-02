#!/usr/bin/env bash
# TV Institucional -> RTMP
# Abre a tela pública da TV num Chromium (tela virtual) e envia imagem + áudio via ffmpeg.
set -u

TV_URL="${TV_URL:?Defina TV_URL (ex.: http://192.168.1.71/)}"
RTMP_TARGETS="${RTMP_TARGETS:?Defina RTMP_TARGETS (ex.: rtmp://192.168.1.68:1935/stream/curso)}"
WIDTH="${WIDTH:-1280}"
HEIGHT="${HEIGHT:-720}"
FPS="${FPS:-30}"
VIDEO_KBPS="${VIDEO_KBPS:-3000}"
AUDIO_KBPS="${AUDIO_KBPS:-128}"
X264_PRESET="${X264_PRESET:-veryfast}"
X264_TUNE="${X264_TUNE:-zerolatency}"   # use "none" para melhor compressão (um pouco mais de atraso)

export DISPLAY=:99
export XDG_RUNTIME_DIR="/tmp/runtime-$(id -u)"
mkdir -p "$XDG_RUNTIME_DIR" && chmod 700 "$XDG_RUNTIME_DIR"

log() { echo "[$(date '+%F %T')] $*"; }

# Garante ?stream=1 na URL (liga áudio no YouTube e esconde o cursor)
case "$TV_URL" in
  *stream=1*) ;;
  *\?*) TV_URL="${TV_URL}&stream=1" ;;
  *)    TV_URL="${TV_URL}?stream=1" ;;
esac

cleanup() { kill $(jobs -p) 2>/dev/null; }
trap cleanup EXIT INT TERM

# 1) Tela virtual
Xvfb "$DISPLAY" -screen 0 "${WIDTH}x${HEIGHT}x24" -nolisten tcp >/dev/null 2>&1 &
for _ in $(seq 1 50); do xdpyinfo -display "$DISPLAY" >/dev/null 2>&1 && break; sleep 0.2; done
log "Tela virtual ${WIDTH}x${HEIGHT} pronta"

# 2) Áudio virtual (o Chromium toca aqui; o ffmpeg captura o "monitor")
pulseaudio -D --exit-idle-time=-1 --log-target=stderr 2>/dev/null
for _ in $(seq 1 50); do pactl info >/dev/null 2>&1 && break; sleep 0.2; done
pactl load-module module-null-sink sink_name=tvout rate=44100 channels=2 sink_properties=device.description=tvout >/dev/null
pactl set-default-sink tvout
log "Áudio virtual pronto"

# Garante Xvfb :99 ativo
iniciar_xvfb() {
  if ! xdpyinfo -display "$DISPLAY" >/dev/null 2>&1; then
    pkill -x Xvfb 2>/dev/null || true
    rm -f /tmp/.X99-lock /tmp/.X11-unix/X99
    Xvfb "$DISPLAY" -screen 0 "${WIDTH}x${HEIGHT}x24" -nolisten tcp >/tmp/xvfb.log 2>&1 &
    for _ in $(seq 1 50); do
      xdpyinfo -display "$DISPLAY" >/dev/null 2>&1 && break
      sleep 0.2
    done
  fi
}

iniciar_xvfb
log "Tela virtual ${WIDTH}x${HEIGHT} pronta"

# 3) Chromium em tela cheia. Só abre quando a TV responde; se ela cair e voltar, reabre sozinho.
aguardar_tv() {
  until curl -fsS -o /dev/null --max-time 3 "$TV_URL"; do
    log "Aguardando a TV responder em $TV_URL ..."
    sleep 3
  done
}

(
  while true; do
    aguardar_tv
    iniciar_xvfb
    rm -rf /tmp/chromium-profile/Singleton*
    log "Abrindo $TV_URL"
    chromium \
   --no-sandbox --disable-dev-shm-usage --disable-gpu \
   --kiosk --start-fullscreen \
   --window-position=0,0 --window-size="${WIDTH},${HEIGHT}" \
   --force-device-scale-factor=1 --hide-scrollbars \
   --user-data-dir=/tmp/chromium-profile \
   --autoplay-policy=no-user-gesture-required \
   --noerrdialogs --disable-infobars --disable-session-crashed-bubble \
   --no-first-run --no-default-browser-check \
   --lang=pt-BR --disable-features=Translate,TranslateUI,MediaRouter,Vulkan \
   --disable-background-timer-throttling --disable-renderer-backgrounding \
   ${CHROMIUM_FLAGS:-} \
   "$TV_URL" >>/tmp/chromium.log 2>&1
    log "Chromium encerrou. Reabrindo em 3s..."
    sleep 3
  done
) &

# Vigia da TV: se o serviço cair e voltar, reinicia o Chromium (a página de erro não recarrega sozinha)
(
  estava_ok=1
  while true; do
    sleep 10
    if curl -fsS -o /dev/null --max-time 5 "$TV_URL"; then
      if [ "$estava_ok" = 0 ]; then
        log "A TV voltou; reiniciando o Chromium"
        pkill -x chromium 2>/dev/null
      fi
      estava_ok=1
    else
      estava_ok=0
    fi
  done
) &

sleep 6   # dá tempo da página carregar antes do primeiro quadro

# 4) Destinos: um ou vários, separados por vírgula
IFS=',' read -ra TARGETS <<< "$RTMP_TARGETS"
if [ "${#TARGETS[@]}" -eq 1 ]; then
  OUT=(-f flv "${TARGETS[0]}")
else
  TEE=""
  for t in "${TARGETS[@]}"; do TEE+="[f=flv:onfail=ignore]${t}|"; done
  OUT=(-f tee "${TEE%|}")   # se um destino cair, os outros continuam
fi

GOP=$((FPS * 2))
TUNE=()
[ "$X264_TUNE" != "none" ] && TUNE=(-tune "$X264_TUNE")

# 5) ffmpeg (reinicia sozinho se a conexão RTMP cair)
while true; do
  log "Iniciando transmissão para ${#TARGETS[@]} destino(s)"
  ffmpeg -hide_banner -loglevel warning -nostdin \
  -thread_queue_size 4096 -f x11grab -framerate "$FPS" -video_size "${WIDTH}x${HEIGHT}" -draw_mouse 0 -i "${DISPLAY}.0" \
  -thread_queue_size 4096 -f pulse -i tvout.monitor \
  -map 0:v:0 -map 1:a:0 \
  -af "aresample=async=1:first_pts=0" \
  -c:v libx264 -preset "$X264_PRESET" "${TUNE[@]}" -profile:v high -pix_fmt yuv420p \
  -b:v "${VIDEO_KBPS}k" -maxrate "${VIDEO_KBPS}k" -bufsize "$((VIDEO_KBPS * 2))k" \
  -g "$GOP" -keyint_min "$GOP" -sc_threshold 0 \
  -c:a aac -b:a "${AUDIO_KBPS}k" -ar 44100 -ac 2 \
  "${OUT[@]}"
  log "ffmpeg encerrou (código $?). Nova tentativa em 5s..."
  sleep 5
done