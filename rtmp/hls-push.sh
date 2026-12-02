#!/bin/sh
# Chamado pelo nginx-rtmp: sh /etc/nginx/hls-push.sh <nome-do-stream>
PATH="$PATH:/usr/local/bin:/usr/bin:/bin"
export PATH
name="$1"

# Limpeza ao fim da publicação (chamado por exec_publish_done)
if [ "${2:-}" = "clean" ]; then
  rm -f "/tmp/hls/${name}.m3u8" /tmp/hls/${name}_*.ts
  exit 0
fi

IN="rtmp://127.0.0.1:1935/stream/${name}"
LOW="-fflags +genpts+discardcorrupt -analyzeduration 2500000 -probesize 2500000"
HLS="-f hls -hls_time 2 -hls_list_size 6 -hls_flags delete_segments+append_list+omit_endlist+independent_segments -hls_segment_filename /tmp/hls/${name}_%03d.ts /tmp/hls/${name}.m3u8"

if [ "$name" = "canal2" ]; then
  exec ffmpeg -hide_banner -loglevel error $LOW -i "$IN" -map 0:v:0 -map 0:a:0 -c copy $HLS
else
  exec ffmpeg -hide_banner -loglevel error $LOW -i "$IN" \
    -map 0:v:0 -map 0:a:0 \
    -c:v libx264 -preset veryfast -tune zerolatency -profile:v high -level 4.0 -pix_fmt yuv420p \
    -b:v 2500k -maxrate 3000k -bufsize 5000k \
    -force_key_frames "expr:gte(t,n_forced*2)" -sc_threshold 0 \
    -c:a aac -b:a 128k -ar 48000 -ac 2 -af aresample=async=1 \
    $HLS
fi