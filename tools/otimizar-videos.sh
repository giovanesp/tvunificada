#!/usr/bin/env bash
# Analisa e otimiza os vídeos da TV para tocarem sem travar no Chromium do streamer.
#
# Uso:
#   ./otimizar-videos.sh /caminho/da/pasta/media/videos            # analisa e converte
#   ./otimizar-videos.sh /caminho/da/pasta/media/videos --so-analisar
#
# Resultado: pasta "<origem>_otimizados" com os MESMOS nomes de arquivo (a playlist não muda).
# Nada é apagado nem sobrescrito. Depois confira e troque a pasta.
#
# Regra por vídeo:
#  - já é H.264 ≤ 1080p ≤ 30 fps com áudio AAC  -> só reempacota (-c copy +faststart): ZERO perda
#  - HEVC/H.265, 4K, 60 fps, outros codecs      -> recodifica (H.264 CRF 19, máx. 1080p/30 fps)
# Requer: ffmpeg + ffprobe (apt install ffmpeg)
set -u

SRC="${1:?Informe a pasta dos vídeos}"
MODO="${2:-converter}"
DST="${SRC%/}_otimizados"
PRESET="${PRESET:-medium}"   # slow = mais qualidade/tamanho menor, porém mais demorado

command -v ffprobe >/dev/null || { echo "ffprobe não encontrado (apt install ffmpeg)"; exit 1; }
[ "$MODO" = "--so-analisar" ] || mkdir -p "$DST"

printf "%-38s %-6s %-9s %-5s %-8s %-6s %-9s %s\n" ARQUIVO VCODEC RESOL FPS KBPS ACODEC FASTSTART AÇÃO
shopt -s nullglob nocaseglob
for f in "$SRC"/*.mp4 "$SRC"/*.mov "$SRC"/*.m4v "$SRC"/*.mkv "$SRC"/*.avi "$SRC"/*.webm; do
  nome=$(basename "$f")
  # o ffprobe devolve nesta ordem: codec, largura, altura, pix_fmt, fps
  IFS=, read -r vcodec w h pix fps_raw <<< "$(ffprobe -v error -select_streams v:0 \
      -show_entries stream=codec_name,width,height,r_frame_rate,pix_fmt -of csv=p=0 "$f")"
  acodec=$(ffprobe -v error -select_streams a:0 -show_entries stream=codec_name -of csv=p=0 "$f")
  total_bps=$(ffprobe -v error -show_entries format=bit_rate -of csv=p=0 "$f")
  fps=$(awk -F/ '{ if ($2>0) printf "%.1f", $1/$2; else print $1 }' <<< "$fps_raw")
  kbps=$(( ${total_bps:-0} / 1000 ))
  if head -c 2097152 "$f" | grep -qa "moov"; then fast="sim"; else fast="NAO"; fi

  precisa_recodificar=0
  [ "$vcodec" != "h264" ] && precisa_recodificar=1
  [ "${h:-0}" -gt 1080 ] && precisa_recodificar=1
  [ "$pix" != "yuv420p" ] && precisa_recodificar=1
  awk "BEGIN{exit !($fps > 30.5)}" && precisa_recodificar=1
  [ -n "$acodec" ] && [ "$acodec" != "aac" ] && precisa_recodificar=1

  if [ "$precisa_recodificar" = 1 ]; then acao="recodificar"; else acao="reempacotar"; fi
  printf "%-38s %-6s %-9s %-5s %-8s %-6s %-9s %s\n" "${nome:0:38}" "$vcodec" "${w}x${h}" "$fps" "$kbps" "${acodec:--}" "$fast" "$acao"
  [ "$MODO" = "--so-analisar" ] && continue

  saida="$DST/$nome"
  if [ -s "$saida" ]; then echo "   (já existe em $DST, pulando)"; continue; fi

  if [ "$precisa_recodificar" = 0 ]; then
    ffmpeg -nostdin -loglevel error -y -i "$f" -map 0:v:0 -map '0:a:0?' -c copy -movflags +faststart -f mp4 "$saida"
  else
    extra=()
    awk "BEGIN{exit !($fps > 30.5)}" && extra+=(-r 30)
    ffmpeg -nostdin -loglevel error -y -i "$f" -map 0:v:0 -map '0:a:0?' \
      -vf "scale=-2:'min(1080,ih)'" "${extra[@]}" \
      -c:v libx264 -preset "$PRESET" -crf 19 -maxrate 7M -bufsize 14M -profile:v high -pix_fmt yuv420p \
      -force_key_frames "expr:gte(t,n_forced*2)" \
      -c:a aac -b:a 160k -ar 48000 -ac 2 \
      -movflags +faststart -f mp4 "$saida"
  fi
  [ -s "$saida" ] && echo "   -> ok: $(du -h "$saida" | cut -f1)" || echo "   -> FALHOU: $nome"
done
echo
[ "$MODO" = "--so-analisar" ] || echo "Pronto. Confira os arquivos em: $DST"
