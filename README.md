# TV Institucional Cortezia — pacote unificado

Uma pasta, um `docker-compose.yml`, um `.env`.

```
                      ┌──────────── servidor ─────────────────────────────────────────┐
 OBS (curso) ─RTMP──► │ rtmp (nginx-rtmp) ──► HLS ──► página ao vivo  :8088            │ ◄── navegadores / apps
                      │      ▲                                                          │
 TV :3000 ──página──► │ streamer (Chromium + ffmpeg) ──RTMP──► canal2                   │
 (admin, playlist,    └─────────────────────────────────────────────────────────────────┘
  mídia)
```

* **curso** (OBS) tem preferência. Quando ele sai do ar, volta o **canal2** (TV institucional) sozinho.
* A página ao vivo (`http://IP:8088`) escolhe o canal e troca sem intervenção.
* Os vídeos grandes tocam no Chromium do servidor, então nada é carregado na memória da TV.

## O que este pacote substitui
| Antes | Agora |
|---|---|
| `fallback-auto.sh` + `tv-fallback-auto.service` (systemd) | **removidos**: o serviço `streamer` faz o mesmo e reinicia sozinho |
| duas pastas/composes (`stream-curso` e `tv-streamer`) | `docker-compose.yml` único |
| IPs fixos entre serviços | nomes internos (`rtmp`, `tv`) |
| ffmpeg recodificando duas vezes o canal2 | canal2 só é reempacotado (menos CPU, sem perda) |
| `/status` mostrava só um canal por vez | `/status` mostra `curso` e `canal2` independentes |

## Instalação
1. **Pare o que existe** (libera as portas 1935 e 8088):
   ```bash
   systemctl disable --now tv-fallback-auto.service
   (cd /opt/stream-curso && docker compose down)
   (cd <pasta-do-tv-streamer> && docker compose down)
   ```
2. Copie esta pasta para o servidor (ex.: `/opt/tv`) e crie o `.env`:
   ```bash
   cd /opt/tv && cp .env.example .env
   ```
   Se a TV (porta 3000) roda fora do Docker, deixe `TV_URL=http://host.docker.internal:3000/`.
   O app Node precisa escutar em `0.0.0.0` (não só em `127.0.0.1`).
3. Suba tudo:
   ```bash
   docker compose up -d --build
   ```
4. **Telas da TV (porta 3000):** copie os arquivos de `frontend-atualizado/` por cima dos atuais
   (`index.html`, `script.js`, `style.css`, `admin.html`). Eles trazem: modo `?stream=1`, vídeos tocando até o fim,
   pré-visualização no admin, sem balão de tradução e botão "Ver ao vivo".
5. **Vídeos grandes:** rode `tools/otimizar-videos.sh /caminho/media/videos --so-analisar`, depois sem `--so-analisar`,
   e troque a pasta pelos arquivos gerados em `..._otimizados`.

### Opcional: rodar o app Node dentro do mesmo compose
Coloque a pasta do app em `./tv-app` (com `package.json` e `server.js`), ajuste `TV_URL=http://tv:3000/` no `.env` e use:
```bash
docker compose --profile app up -d --build
```

## OBS (curso)
Servidor `rtmp://IP-DO-SERVIDOR:1935/stream`, chave `curso`. Codificador x264 + AAC (padrão do OBS).

## Endereços
| O quê | URL |
|---|---|
| Ao vivo (auto) | `http://IP:8088/` |
| HLS do canal2 (TV institucional) | `http://IP:8088/hls/canal2.m3u8` |
| HLS do curso | `http://IP:8088/hls/curso.m3u8` |
| Estado dos canais | `http://IP:8088/status` |

## Dia a dia
```bash
docker compose ps
docker compose logs -f streamer      # o que o Chromium/ffmpeg estão fazendo
docker compose restart streamer      # reabre a TV
docker compose up -d --build         # aplica mudanças
```
Trocar conteúdo no admin não exige reiniciar nada.

## Internet (apps e canais)
* **Direto para plataformas:** em `RTMP_TARGETS` acrescente o destino, separado por vírgula
  (`rtmp://rtmp:1935/stream/canal2,rtmp://a.rtmp.youtube.com/live2/SUA-CHAVE`).
* **Público externo via HLS:** publique a porta `VIEWER_PORT` por um proxy reverso com HTTPS.
  Chaves de transmissão ficam só no `.env`; não versione esse arquivo.

## Se algo travar
* **`Already publishing` no log do streamer:** outro programa já publica no mesmo canal. Confira se o `tv-fallback-auto.service`
  ou um container antigo ainda está ativo: `systemctl disable --now tv-fallback-auto.service`, `pkill -f "ffmpeg.*stream/canal2"`, `docker ps -a`.
* `docker stats` e `top`: ffmpeg/chromium perto de 100% de CPU → `FPS=25` e `X264_PRESET=superfast`.
* Vídeo preto ou pulado: rode `tools/otimizar-videos.sh` (HEVC, 4K e 60 fps são os suspeitos).
* Arquivos `.sh` editados no Windows precisam estar em **LF** (o Dockerfile do streamer já converte o dele).
