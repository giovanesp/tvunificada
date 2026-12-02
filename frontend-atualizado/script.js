(function() {
    // Modo transmissão: abra a página com ?stream=1 (usado pelo servidor de stream)
    var STREAM_MODE = /[?&]stream=1(&|$)/.test(window.location.search || '');
    if (STREAM_MODE && document.body) document.body.className += ' stream-mode';

    function pickEl(ids) {
        for (var i = 0; i < ids.length; i++) {
            var el = document.getElementById(ids[i]);
            if (el) return el;
        }
        return null;
    }

    function normDuration(v, fallback) {
        var n = parseInt(v, 10);
        return (!isNaN(n) && n > 0) ? n : (fallback || 8000);
    }

    function itemKey(item) {
        if (!item) return '';
        if (item.type === 'image' || item.type === 'video') return item.type + ':' + (item.src || '');
        if (item.type === 'youtube' || item.type === 'website') return item.type + ':' + (item.url || '');
        if (item.type === 'text') return item.type + ':' + (item.message || '');
        return JSON.stringify(item);
    }

    function getYoutubeId(url) {
        if (!url) return '';
        var m = url.match(/(?:youtu\.be\/|watch\?v=|embed\/)([^#&?]{11})/);
        return m ? m[1] : '';
    }

    function fetchConfig(callback) {
        var xhr = new XMLHttpRequest();
        xhr.open('GET', '/config.json?ts=' + new Date().getTime(), true);
        xhr.onreadystatechange = function() {
            if (xhr.readyState === 4) {
                if (xhr.status === 200) {
                    try {
                        var data = JSON.parse(xhr.responseText);
                        if (data instanceof Array) {
                            callback(null, data);
                        } else {
                            callback(new Error('config.json precisa ser um array'));
                        }
                    } catch (e) {
                        callback(e);
                    }
                } else {
                    callback(new Error('config.json HTTP ' + xhr.status));
                }
            }
        };
        xhr.send();
    }

    function splitZones(allItems) {
        var mainItems = [];
        var footerItems = [];
        for (var i = 0; i < allItems.length; i++) {
            var it = allItems[i];
            var zone = it.position || it.zone || 'main';
            if (zone === 'main' || zone === 'side') {
                mainItems.push(it);
            } else if (zone === 'footer') {
                footerItems.push(it);
            }
        }
        return { main: mainItems, footer: footerItems };
    }

    function ZoneCarousel(options) {
        this.name = options.name;
        this.el = options.el;
        this.role = options.role;
        this.items = [];
        this.current = 0;
        this.timeoutId = null;
        this.currentKey = '';
        this.running = false;
        this.advanceGuard = 0;
        this.watchId = null;
        this.msgHandler = null;
    }

    ZoneCarousel.prototype.setItems = function(newItems) {
        this.items = (newItems instanceof Array) ? newItems : [];
        if (this.currentKey) {
            var idx = -1;
            for (var i = 0; i < this.items.length; i++) {
                if (itemKey(this.items[i]) === this.currentKey) {
                    idx = i;
                    break;
                }
            }
            this.current = (idx >= 0) ? idx : 0;
        } else {
            this.current = 0;
        }
        if (this.running) this.show();
    };

    ZoneCarousel.prototype.stop = function() {
        this.running = false;
        if (this.timeoutId) clearTimeout(this.timeoutId);
        this.timeoutId = null;
        this.clearWatch();
        try {
            var v = this.el.querySelector('video');
            if (v) { v.pause(); v.removeAttribute('src'); if (v.load) v.load(); }
        } catch (e) {}
        this.el.innerHTML = '';
    };

    ZoneCarousel.prototype.start = function() {
        this.running = true;
        this.show();
    };

    ZoneCarousel.prototype.clearTimer = function() {
        if (this.timeoutId) clearTimeout(this.timeoutId);
        this.timeoutId = null;
    };

    // Para o vigia de travamento do vídeo e o listener do YouTube
    ZoneCarousel.prototype.clearWatch = function() {
        if (this.watchId) clearInterval(this.watchId);
        this.watchId = null;
        if (this.msgHandler) {
            if (window.removeEventListener) window.removeEventListener('message', this.msgHandler, false);
            this.msgHandler = null;
        }
    };

    ZoneCarousel.prototype.next = function() {
        this.clearTimer();
        if (!this.items.length) return;
        this.current = (this.current + 1) % this.items.length;
        this.show();
    };

    ZoneCarousel.prototype.show = function() {
        this.clearTimer();
        this.clearWatch();
        this.advanceGuard++;   // invalida handlers do item anterior
        try {
            var oldVideo = this.el ? this.el.querySelector('video') : null;
            if (oldVideo) { oldVideo.pause(); oldVideo.removeAttribute('src'); if (oldVideo.load) oldVideo.load(); }
        } catch (e) {}
        if (!this.el) return;

        if (!this.items.length) {
            this.el.innerHTML = '';
            this.el.style.display = 'none';
            return;
        }

        this.el.style.display = 'flex';
        this.el.innerHTML = '';

        var item = this.items[this.current];
        this.currentKey = itemKey(item);
        var duration = normDuration(item.duration, this.role === 'footer' ? 10000 : 8000);

        switch (item.type) {
            case 'image':
                this.renderImage(item, duration);
                break;
            case 'video':
                this.renderVideo(item, duration);
                break;
            case 'youtube':
                this.renderYoutube(item, duration);
                break;
            case 'website':
                this.renderWebsite(item, duration);
                break;
            case 'text':
                this.renderText(item, duration);
                break;
            case 'feed':
                this.renderFeed(item, duration);
                break;
            default:
                this.renderFallback('Tipo desconhecido: ' + item.type, duration);
        }
    };

    ZoneCarousel.prototype.renderFallback = function(msg, duration) {
        var self = this;
        var div = document.createElement('div');
        div.style.cssText = 'color:#fff;background:#111;width:100%;height:100%;display:flex;align-items:center;justify-content:center;font:700 20px Segoe UI, sans-serif;';
        div.textContent = msg;
        this.el.appendChild(div);
        this.timeoutId = setTimeout(function() { self.next(); }, duration);
    };

    ZoneCarousel.prototype.renderImage = function(item, duration) {
        var self = this;
        var img = document.createElement('img');
        img.src = item.src;
        this.el.style.backgroundColor = '#000';
        this.el.appendChild(img);
        this.timeoutId = setTimeout(function() { self.next(); }, duration);
    };

    ZoneCarousel.prototype.renderVideo = function(item, duration) {
        var self = this;
        var token = ++this.advanceGuard;
        var video = document.createElement('video');
        video.src = item.src;
        video.autoplay = true;
        video.preload = 'auto';
        video.muted = !!item.muted;
        video.playsInline = true;

        var advanceOnce = function() {
            if (token !== self.advanceGuard) return;
            self.advanceGuard++;
            self.next();
        };

        // O vídeo toca ATÉ O FIM. A duração cadastrada só serve de limite de
        // segurança caso o arquivo não carregue ou trave.
        // Vídeos grandes podem demorar para começar: até 60s de tolerância antes de tocar
        var started = false;
        video.onplaying = function() { started = true; };
        video.onended = advanceOnce;
        video.onerror = function() {
            try { console.log('Erro no vídeo', item.src, video.error && video.error.code); } catch (e) {}
            setTimeout(advanceOnce, 1500);
        };
        video.onloadedmetadata = function() {
            if (token !== self.advanceGuard) return;
            if (isFinite(video.duration) && video.duration > 0) {
                self.clearTimer();
                self.timeoutId = setTimeout(advanceOnce, Math.round(video.duration * 1000) + 5000);
            }
        };

        // Enquanto os metadados não chegam, usa o maior entre a duração cadastrada e 60s
        this.timeoutId = setTimeout(advanceOnce, Math.max(duration, 60000));

        // Vigia: se o vídeo ficar parado por 15s, segue para o próximo
        var lastT = -1;
        var lastMove = new Date().getTime();
        this.watchId = setInterval(function() {
            if (token !== self.advanceGuard) return;
            var now = new Date().getTime();
            if (video.currentTime !== lastT) {
                lastT = video.currentTime;
                lastMove = now;
                return;
            }
            if (video.paused && !video.ended) {
                try {
                    var pr = video.play();
                    if (pr && pr.catch) pr.catch(function() { video.muted = true; try { video.play(); } catch (e3) {} });
                } catch (e2) {}
            }
            if (now - lastMove > (started ? 15000 : 60000)) advanceOnce();
        }, 3000);

        this.el.appendChild(video);
        try {
            var pr = video.play();
            if (pr && pr.catch) {
                pr.catch(function() {
                    video.muted = true;
                    try { video.play(); } catch (e2) {}
                });
            }
        } catch (e) {}
    };

    ZoneCarousel.prototype.renderYoutube = function(item, duration) {
        var self = this;
        var id = getYoutubeId(item.url);
        if (!id) {
            this.renderFallback('YouTube URL inválida', duration);
            return;
        }

        var iframe = document.createElement('iframe');
        var token = ++this.advanceGuard;
        var origin = (window.location && window.location.origin && window.location.origin !== 'null')
            ? '&origin=' + encodeURIComponent(window.location.origin) : '';
        iframe.src = 'https://www.youtube.com/embed/' + id + '?autoplay=1&mute=' + (STREAM_MODE ? '0' : '1') +
            '&controls=0&rel=0&playsinline=1&enablejsapi=1' + origin;
        iframe.setAttribute('allow', 'autoplay; fullscreen; encrypted-media; picture-in-picture');
        iframe.allowFullscreen = true;

        var advanceOnce = function() {
            if (token !== self.advanceGuard) return;
            self.advanceGuard++;
            self.next();
        };

        // Segue quando o YouTube avisa que o vídeo terminou (ou deu erro).
        // Se o aviso nunca chegar, vale a duração cadastrada.
        var gotDuration = false;
        this.msgHandler = function(ev) {
            if (!ev || ev.source !== iframe.contentWindow || typeof ev.data !== 'string') return;
            var d;
            try { d = JSON.parse(ev.data); } catch (e) { return; }
            if (!d) return;
            if (d.event === 'onError') { advanceOnce(); return; }
            var state = (d.event === 'onStateChange') ? d.info
                      : (d.info && typeof d.info.playerState !== 'undefined' ? d.info.playerState : null);
            if (state === 0) { advanceOnce(); return; }
            if (!gotDuration && d.info && d.info.duration > 0) {
                gotDuration = true;
                self.clearTimer();
                self.timeoutId = setTimeout(advanceOnce, Math.round(d.info.duration * 1000) + 4000);
            }
        };
        if (window.addEventListener) window.addEventListener('message', this.msgHandler, false);

        iframe.onload = function() {
            try {
                var w = iframe.contentWindow;
                w.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), '*');
                w.postMessage(JSON.stringify({ event: 'command', func: 'addEventListener', args: ['onStateChange'] }), '*');
                w.postMessage(JSON.stringify({ event: 'command', func: 'addEventListener', args: ['onError'] }), '*');
            } catch (e) {}
        };

        this.el.appendChild(iframe);
        this.timeoutId = setTimeout(advanceOnce, duration);
    };

    ZoneCarousel.prototype.renderWebsite = function(item, duration) {
        var self = this;
        var iframe = document.createElement('iframe');
        iframe.allowFullscreen = true;
        iframe.style.width = '100%';
        iframe.style.height = '100%';
        iframe.style.border = '0';
        iframe.style.backgroundColor = item.bgColor || '#002d4b';
        iframe.style.color = item.textColor || '#fff';
        iframe.style.position = 'absolute';
        
        this.timeoutId = setTimeout(function() { self.next(); }, duration);
        try {
            iframe.src = item.url;
            this.el.appendChild(iframe);
        } catch (e) {
            this.renderFallback('Link indisponível nesta TV', duration);
        }
    };

    ZoneCarousel.prototype.renderText = function(item, duration) {
        var self = this;
        var div = document.createElement('div');

        if (this.role === 'footer') {
            div.className = 'ticker-text';
            div.style.color = item.textColor || '#fff';
            this.el.style.backgroundColor = item.bgColor || '#111';
            div.innerHTML = item.message || '';
        } else {
            div.className = 'text-main';
            div.style.backgroundColor = item.bgColor || '#000';
            div.style.color = item.textColor || '#fff';
            div.textContent = item.message || '';
        }

        this.el.appendChild(div);
        this.timeoutId = setTimeout(function() { self.next(); }, duration);
    };

    ZoneCarousel.prototype.renderFeed = function(item, duration) {
        var self = this;
        var token = ++this.advanceGuard;
        this.el.innerHTML = '';
        var headerBg = item.bgColor || '#002d4b';
        this.el.style.backgroundColor = headerBg;

        var xhr = new XMLHttpRequest();
        xhr.open('GET', '/api/proxy-feed?url=' + encodeURIComponent(item.url), true);
        xhr.onreadystatechange = function() {
            if (xhr.readyState === 4) {
                if (xhr.status === 200) {
                    try {
                        var parser = new DOMParser();
                        var xmlDoc = parser.parseFromString(xhr.responseText, 'text/xml');
                        var titleEl = xmlDoc.querySelector('channel > title');
                        var feedTitle = titleEl ? titleEl.textContent : 'NOTÍCIAS';
                        var items = xmlDoc.querySelectorAll('item');
                        
                        if (!items || items.length === 0) {
                            throw new Error('Sem notícias');
                        }

                        var showNotice = function(index) {
                            if (token !== self.advanceGuard) return;
                            if (index >= items.length) {
                                self.next();
                                return;
                            }
                            var itemTitleEl = items[index].querySelector('title');
                            var title = itemTitleEl ? itemTitleEl.textContent : '';

                            self.el.innerHTML = '<div style="display: flex; flex-direction: column; height: 100%; width: 100%; font-family: Segoe UI, Tahoma, sans-serif; box-sizing: border-box; overflow: hidden;">' +
                                '<div style="display: flex; justify-content: space-between; align-items: center; padding: 6px 16px; color: #fff; font-weight: 700; background-color: ' + headerBg + '; flex-shrink: 0;">' +
                                '<span style="text-transform: uppercase; letter-spacing: 1px;">' + feedTitle + '</span>' +
                                '<span style="opacity: 0.85;">' + (index + 1) + '/' + items.length + '</span>' +
                                '</div>' +
                                '<div style="flex: 1; background: #fff; color: #1a1a1a; padding: 12px 20px; display: flex; align-items: center; overflow: hidden;">' +
                                '<h2 style="margin: 0; font-size: 2rem; font-weight: 600; line-height: 1.25; color: #111;">' + title + '</h2>' +
                                '</div>' +
                                '</div>';
                            
                            self.timeoutId = setTimeout(function() {
                                showNotice(index + 1);
                            }, duration);
                        };
                        showNotice(0);
                    } catch (err) {
                        self.renderFallback('Atualizando Notícias...', duration);
                    }
                } else {
                    self.renderFallback('Erro ao buscar feed', duration);
                }
            }
        };
        xhr.send();
    };

    var state = { main: null, footer: null, started: false };

    function fetchLogs() {
        try {
            var ua = navigator.userAgent;
            var browserName = 'Desconhecido';
            
            if (ua.indexOf('Firefox') > -1) browserName = 'Mozilla Firefox';
            else if (ua.indexOf('SamsungBrowser') > -1) browserName = 'Samsung Internet';
            else if (ua.indexOf('Opera') > -1 || ua.indexOf('OPR') > -1) browserName = 'Opera';
            else if (ua.indexOf('Trident') > -1) browserName = 'Internet Explorer';
            else if (ua.indexOf('Edge') > -1) browserName = 'Microsoft Edge (Legacy)';
            else if (ua.indexOf('Edg') > -1) browserName = 'Microsoft Edge';
            else if (ua.indexOf('Chrome') > -1) browserName = 'Google Chrome';
            else if (ua.indexOf('Safari') > -1) browserName = 'Apple Safari';

            var deviceOS = 'Desconhecido';
            if (ua.indexOf('Android') > -1) deviceOS = 'Android / Android TV';
            else if (ua.indexOf('Tizen') > -1) browserName = 'Samsung Tizen TV';
            else if (ua.indexOf('WebOS') > -1 || ua.indexOf('webOS') > -1) deviceOS = 'LG webOS TV';
            else if (ua.indexOf('Windows') > -1) deviceOS = 'Windows';
            else if (ua.indexOf('Mac') > -1) deviceOS = 'MacOS';
            else if (ua.indexOf('Linux') > -1) deviceOS = 'Linux';

            var clientInfo = {
                status: 'processado',
                mode: STREAM_MODE ? 'stream' : 'browser',
                equipment: {
                    userAgent: ua,
                    os: deviceOS,
                    browser: browserName,
                    resolution: (window.screen ? window.screen.width + 'x' + window.screen.height : 'unknown'),
                    language: navigator.language || navigator.userLanguage || '',
                    platform: navigator.platform || ''
                },
                timestamp: new Date().toISOString()
            };

            var xhr = new XMLHttpRequest();
            xhr.open('POST', 'http://192.168.1.71:5002/api/logs/tv_institucional', true);
            xhr.setRequestHeader('Content-Type', 'application/json');
            xhr.send(JSON.stringify(clientInfo));
        } catch (err) {}
    }

    function initOrReloadZones() {
        fetchLogs();
        fetchConfig(function(err, allItems) {
            if (err) return;
            var zones = splitZones(allItems);

            if (!state.started) {
                var mainEl = pickEl(['main-zone', 'zone-main']);
                var footerEl = pickEl(['footer-zone', 'zone-footer']);

                if (!mainEl) return;

                state.main = new ZoneCarousel({ name: 'main', el: mainEl, role: 'main' });
                state.footer = new ZoneCarousel({ name: 'footer', el: footerEl, role: 'footer' });

                state.main.setItems(zones.main);
                state.footer.setItems(zones.footer);

                state.main.start();
                if (zones.footer.length > 0) state.footer.start();

                state.started = true;
                return;
            }

            state.main.setItems(zones.main);
            state.footer.setItems(zones.footer);
            if (zones.footer.length > 0) state.footer.start();
            else state.footer.stop();
        });
    }

    function boot() {
        try {
            initOrReloadZones();
        } catch (e) {
            setTimeout(boot, 2000);
        }
    }

    if (document.readyState !== 'loading') {
        boot();
    } else if (document.addEventListener) {
        document.addEventListener('DOMContentLoaded', boot, false);
    } else {
        window.onload = boot;
    }
})();

setTimeout(function() {
    window.location.reload();
}, 7300000);