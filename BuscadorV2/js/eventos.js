(() => {
  'use strict';

  const body = document.body;
  const layer = document.getElementById('eventLayer');
  const panel = document.getElementById('devPanel');
  const backdrop = document.getElementById('devBackdrop');
  const search = document.getElementById('searchInput');
  const ufo = document.getElementById('ufoEasterEgg');
  const eventStatus = document.getElementById('eventStatus');

  // Elementos do Livro 3D festivo (Natal 24/25 e Ano Novo 31/01/02)
  const holidayBackdrop = document.getElementById('holidayBackdrop');
  const book3d = document.getElementById('book3d');
  const book3dSheets = document.getElementById('book3dSheets');
  const book3dBaseRight = document.getElementById('book3dBaseRight');
  const holidayKicker = document.getElementById('holidayKicker');
  const bookletCounter = document.getElementById('bookletCounter');
  const bookletDots = document.getElementById('bookletDots');
  const bookletPrevBtn = document.getElementById('bookletPrevBtn');
  const bookletNextBtn = document.getElementById('bookletNextBtn');
  const bookletNextLabel = document.getElementById('bookletNextLabel');
  const holidayMusicLabel = document.getElementById('holidayMusicLabel');
  const bookletMusicBtn = document.getElementById('bookletMusicBtn');
  const bookletMusicBtnText = document.getElementById('bookletMusicBtnText');
  const holidayClose = document.getElementById('holidayClose');

  const holidayPlayer = document.getElementById('holidayPlayer');
  const holidayTrackName = document.getElementById('holidayTrackName');
  const holidayAudio = document.getElementById('holidayAudio');
  const playerToggleBtn = document.getElementById('playerToggleBtn');
  const playerMuteBtn = document.getElementById('playerMuteBtn');
  const playerCloseBtn = document.getElementById('playerCloseBtn');

  const eventClasses = ['event-junina', 'event-halloween', 'event-christmas', 'event-newyear', 'event-love', 'event-brasil'];
  const themeClasses = ['dev-purple', 'dev-matrix'];
  const names = {
    none: 'Nenhum',
    junina: 'Festa Junina',
    halloween: 'Halloween',
    christmas: 'Natal',
    newyear: 'Ano Novo',
    love: 'Dia dos Namorados',
    brasil: 'Brasil'
  };
  const themeNames = { default: 'Padrão', purple: 'Roxo', matrix: 'Matrix' };

  const TARGET_VOLUME = 0.36;
  const TOTAL_SHEETS = 3; // 3 folhas físicas giratórias = Capa + 3 aberturas duplas (6 páginas internas)

  let activeEvent = 'none';
  let activeTheme = 'default';
  let activeSpecialHoliday = null;
  let currentBooklet = null;
  let flippedCount = 0; // 0 = Capa fechada, 1 = Págs 1-2, 2 = Págs 3-4, 3 = Págs 5-6 (Final com imagem)
  let sheetElements = [];
  let loadedTrackSrc = '';
  let userSilencedMusic = false;
  let musicBlockedByBrowser = false;
  let previousFocus = null;
  let audioContext = null;
  let fadeTimer = null;
  let fireworkInterval = null;

  function log(message) {
    const element = document.getElementById('devLog');
    if (!element) return;
    element.textContent += `[${new Date().toLocaleTimeString('pt-BR')}] ${message}\n`;
    element.scrollTop = element.scrollHeight;
  }

  function autoEvent(date = new Date()) {
    const month = date.getMonth() + 1;
    const day = date.getDate();
    if ((month === 12 && day >= 28) || (month === 1 && day <= 7)) return 'newyear';
    if (month === 12) return 'christmas';
    if (month === 10) return 'halloween';
    if (month === 6 && day >= 8 && day <= 14) return 'love';
    if (month === 6) return 'junina';
    if (month === 9 && day >= 1 && day <= 10) return 'brasil';
    return 'none';
  }

  // Datas especiais com livro 3D + música programada (24/12, 25/12, 31/12, 01/01 e 02/01).
  function detectSpecialHoliday(date = new Date()) {
    const year = date.getFullYear();
    const month = date.getMonth() + 1;
    const day = date.getDate();
    if (month === 12 && day === 24) return { kind: 'christmas-eve', key: `${year}-12-24`, year };
    if (month === 12 && day === 25) return { kind: 'christmas-day', key: `${year}-12-25`, year };
    if (month === 12 && day === 31) return { kind: 'newyear-eve', key: `${year}-12-31`, year: year + 1 };
    if (month === 1 && day === 1) return { kind: 'newyear-day', key: `${year}-01-01`, year, day: 1 };
    if (month === 1 && day === 2) return { kind: 'newyear-day', key: `${year}-01-02`, year, day: 2 };
    return null;
  }

  function getHolidayBooklet(holiday) {
    const isChristmas = holiday.kind === 'christmas-eve' || holiday.kind === 'christmas-day';
    if (isChristmas) {
      const kicker = holiday.kind === 'christmas-eve'
        ? '24 de Dezembro • Véspera de Natal'
        : '25 de Dezembro • Feliz Natal';
      return {
        theme: 'christmas',
        kicker,
        audioSrc: 'audio/natal.mp3',
        trackShort: 'Last Christmas',
        trackFull: 'Last Christmas — Wham!',
        cover: {
          badge: 'Edição Especial • Atendentes',
          emblem: '🎄',
          title: 'Feliz Natal!',
          subtitle: 'Um livro especial preparado com gratidão para quem ajudou tantas pessoas este ano.'
        },
        // 3 folhas duplas (frente/verso) + base direita final
        sheets: [
          {
            // Sheet 0: Front = Capa (renderizada especialmente), Back = Página 1 (esquerda)
            back: {
              headerLeft: 'Dedicatória',
              pageNum: '1',
              icon: '✨',
              heading: 'Para você, atendente',
              text: 'Antes de mais um dia começar, queremos fazer uma pequena pausa para agradecer por tudo o que você entregou ao longo deste ano.',
              quote: '“Cada atendimento feito com calma e atenção leva alívio para alguém do outro lado.”'
            }
          },
          {
            // Sheet 1: Front = Página 2 (direita), Back = Página 3 (esquerda)
            front: {
              headerLeft: 'Gratidão',
              pageNum: '2',
              icon: '🌟',
              heading: 'Obrigado por cada atendimento',
              text: 'Foram milhares de buscas, dúvidas resolvidas e endereços passados com cuidado. Mesmo nos dias mais corridos e desafiadores, a sua paciência fez toda a diferença.',
              cue: 'Virar página →'
            },
            back: {
              headerLeft: 'Nossos desejos',
              pageNum: '3',
              icon: '🎁',
              heading: 'Que este Natal seja leve',
              text: 'Que os dias 24 e 25 tragam descanso merecido, mesa farta, abraços sinceros e muita paz ao lado das pessoas que você ama.',
              quote: 'Que as energias se renovem com saúde, leveza e alegria.'
            }
          },
          {
            // Sheet 2: Front = Página 4 (direita), Back = Página 5 (esquerda: IMAGEM FINAL!)
            front: {
              headerLeft: 'Reconhecimento',
              pageNum: '4',
              icon: '❤️',
              heading: 'Você faz a diferença',
              text: 'O Buscador só faz sentido porque existe uma equipe incrível usando ele todos os dias para orientar e cuidar dos clientes.',
              quote: 'Vire a última página para ver sua lembrança especial de Natal.',
              cue: 'Última página →'
            },
            back: {
              headerLeft: 'Lembrança de Natal',
              pageNum: '5',
              artImage: 'img/natal-final.jpg',
              artAlt: 'Ilustração natalina com árvore iluminada em dourado e neve suave',
              artCaption: 'Que a luz deste Natal ilumine o seu lar.'
            }
          }
        ],
        finalRight: {
          headerLeft: 'Boas Festas',
          pageNum: '6',
          icon: '🎄',
          heading: 'Feliz Natal!',
          text: 'Desejamos um Natal inesquecível para você e toda a sua família. Muito obrigado por caminhar conosco neste ano!'
        }
      };
    }

    const kicker = holiday.kind === 'newyear-eve'
      ? `31 de Dezembro • Rumo a ${holiday.year}`
      : holiday.day === 2
        ? `2 de Janeiro • Feliz ${holiday.year}`
        : `1º de Janeiro • Feliz ${holiday.year}`;

    return {
      theme: 'newyear',
      kicker,
      audioSrc: 'audio/anonovo.mp3',
      trackShort: 'We Are the Champions',
      trackFull: 'We Are the Champions — Queen',
      cover: {
        badge: `Edição Especial • ${holiday.year}`,
        emblem: '🎆',
        title: `Feliz ${holiday.year}!`,
        subtitle: 'Chegamos ao fim de mais um ciclo — abra este livro e celebre com a equipe!'
      },
      sheets: [
        {
          back: {
            headerLeft: 'Virada de ciclo',
            pageNum: '1',
            icon: '🥂',
            heading: 'Missão cumprida!',
            text: `Mais um ano se encerra e ${holiday.year} chega trazendo páginas em branco para novas conquistas. Antes de começar, queremos celebrar você.`,
            quote: '“We are the champions” — cada vitória deste ano tem a sua marca.'
          }
        },
        {
          front: {
            headerLeft: 'Orgulho da equipe',
            pageNum: '2',
            icon: '🏆',
            heading: 'Vocês foram campeões!',
            text: 'Foram incontáveis atendimentos, metas superadas, dúvidas esclarecidas e clientes bem orientados. Nos dias tranquilos e nos mais intensos, vocês deram show!',
            cue: 'Virar página →'
          },
          back: {
            headerLeft: `Para ${holiday.year}`,
            pageNum: '3',
            icon: '✨',
            heading: 'Um novo capítulo incrível',
            text: `Desejamos que ${holiday.year} chegue leve, com muita saúde, realizações pessoais e profissionais, boas notícias e novos motivos para comemorar.`,
            quote: 'Que cada mês traga crescimento, paz e boas surpresas.'
          }
        },
        {
          front: {
            headerLeft: 'Juntos sempre',
            pageNum: '4',
            icon: '🚀',
            heading: 'Prontos para brilhar',
            text: 'Seguimos juntos para fazer do novo ano o melhor de todos — com ainda mais parceria, leveza e excelência no atendimento.',
            quote: 'Vire a última página para abrir o brinde final de Ano Novo!',
            cue: 'Última página →'
          },
          back: {
            headerLeft: `Feliz ${holiday.year}`,
            pageNum: '5',
            artImage: 'img/anonovo-final.jpg',
            artAlt: 'Ilustração de Ano Novo com fogos de artifício dourados sobre o horizonte',
            artCaption: `Brindemos a tudo o que vem em ${holiday.year}!`
          }
        }
      ],
      finalRight: {
        headerLeft: 'Novo Ano',
        pageNum: '6',
        icon: '🎆',
        heading: `Feliz ${holiday.year}!`,
        text: 'Obrigado por fazer parte dessa jornada. Que seja um ano iluminado, cheio de sucesso e alegrias!'
      }
    };
  }

  function addElement(parent, tag, className, text = '', styles = {}) {
    const element = document.createElement(tag);
    element.className = className;
    if (text) element.textContent = text;
    Object.assign(element.style, styles);
    parent.append(element);
    return element;
  }

  function clearEvent() {
    body.classList.remove(...eventClasses);
    layer.replaceChildren();
    document.getElementById('seasonLayer')?.replaceChildren();
    if (fireworkInterval) {
      clearInterval(fireworkInterval);
      fireworkInterval = null;
    }
    if (eventStatus) {
      eventStatus.textContent = '';
      eventStatus.classList.remove('show', 'interactive');
      eventStatus.removeAttribute('title');
      eventStatus.removeAttribute('role');
      eventStatus.removeAttribute('tabindex');
    }
  }

  function createGarland() {
    const garland = addElement(layer, 'div', 'xmas-garland');
    const colors = ['#f3d078', '#4ade80', '#f87171', '#fde68a', '#38bdf8'];
    const count = Math.min(20, Math.max(10, Math.floor(window.innerWidth / 85)));
    for (let i = 0; i < count; i += 1) {
      addElement(garland, 'span', 'xmas-bulb', '', {
        '--bulb-color': colors[i % colors.length],
        animationDelay: `${(i * 0.35) % 3.2}s`
      });
    }
  }

  function createSnow(count = 18) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    for (let i = 0; i < count; i += 1) {
      addElement(layer, 'span', 'snowflake', i % 4 === 0 ? '❄' : '•', {
        left: `${Math.random() * 100}vw`,
        fontSize: `${7 + Math.random() * 8}px`,
        animationDuration: `${11 + Math.random() * 10}s`,
        animationDelay: `${Math.random() * 9}s`
      });
    }
  }

  function createAmbientMotes(colors, count = 14) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    for (let i = 0; i < count; i += 1) {
      const size = 3 + Math.random() * 4;
      addElement(layer, 'span', 'ambient-mote', '', {
        left: `${5 + Math.random() * 90}vw`,
        top: `${8 + Math.random() * 78}vh`,
        width: `${size}px`,
        height: `${size}px`,
        '--mote-color': colors[i % colors.length],
        animationDuration: `${6 + Math.random() * 7}s`,
        animationDelay: `${Math.random() * 6}s`
      });
    }
  }

  function launchSoftFirework() {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const ring = addElement(layer, 'span', 'firework-ring', '', {
      left: `${12 + Math.random() * 76}vw`,
      top: `${10 + Math.random() * 26}vh`
    });
    setTimeout(() => ring.remove(), 2000);
  }

  function decorateEvent(event) {
    const banners = {
      christmas: '🎄 Clima de Natal',
      newyear: '🎆 Feliz Ano Novo',
      junina: '🌽 Clima Junino',
      halloween: '🎃 Especial Halloween',
      love: '💗 Dia dos Namorados',
      brasil: '🇧🇷 Semana da Pátria'
    };

    if (eventStatus && banners[event]) {
      eventStatus.textContent = banners[event];
      eventStatus.classList.add('show');
      if (activeSpecialHoliday && (event === 'christmas' || event === 'newyear')) {
        eventStatus.textContent = event === 'christmas'
          ? '🎄 Feliz Natal! • Abrir livro e música'
          : '🎆 Feliz Ano Novo! • Abrir livro e música';
        eventStatus.classList.add('interactive');
        eventStatus.title = 'Clique para abrir novamente o livro especial e a música';
        eventStatus.setAttribute('role', 'button');
        eventStatus.setAttribute('tabindex', '0');
      }
    }

    if (event === 'christmas') {
      createGarland();
      createSnow(18);
    } else if (event === 'newyear') {
      createAmbientMotes(['rgba(253,230,138,.65)', 'rgba(192,132,252,.55)', 'rgba(125,211,252,.55)'], 16);
      launchSoftFirework();
      setTimeout(launchSoftFirework, 900);
      fireworkInterval = setInterval(launchSoftFirework, 7500);
    } else if (event === 'junina') {
      addElement(layer, 'div', 'event-flags');
      createAmbientMotes(['rgba(229,194,103,.55)', 'rgba(74,222,128,.45)'], 10);
    } else if (event === 'halloween') {
      createAmbientMotes(['rgba(251,146,60,.55)', 'rgba(168,85,247,.55)'], 12);
    } else if (event === 'love') {
      createAmbientMotes(['rgba(249,168,212,.58)', 'rgba(251,113,133,.50)'], 12);
    } else if (event === 'brasil') {
      createAmbientMotes(['rgba(250,204,21,.55)', 'rgba(74,222,128,.50)', 'rgba(56,189,248,.45)'], 12);
    }
  }

  // --- Controle de música (Natal vs Ano Novo) ---
  function updatePlayerUI() {
    if (!holidayAudio || !holidayPlayer) return;
    const isPlaying = !holidayAudio.paused && !holidayAudio.ended;
    holidayPlayer.classList.toggle('playing', isPlaying);

    if (playerToggleBtn) {
      playerToggleBtn.innerHTML = isPlaying
        ? '<i class="bi bi-pause-fill" aria-hidden="true"></i>'
        : '<i class="bi bi-play-fill" aria-hidden="true"></i>';
    }
    if (playerMuteBtn) {
      playerMuteBtn.innerHTML = holidayAudio.muted
        ? '<i class="bi bi-volume-mute-fill" aria-hidden="true"></i>'
        : '<i class="bi bi-volume-up-fill" aria-hidden="true"></i>';
    }

    if (currentBooklet) {
      if (holidayTrackName) holidayTrackName.textContent = currentBooklet.trackShort;
      if (holidayMusicLabel) {
        if (isPlaying) holidayMusicLabel.textContent = `Tocando: ${currentBooklet.trackFull}`;
        else if (musicBlockedByBrowser) holidayMusicLabel.textContent = `Clique em "Tocar" ou abra o livro para ouvir ${currentBooklet.trackShort}`;
        else holidayMusicLabel.textContent = `Pausada: ${currentBooklet.trackFull}`;
      }
      if (bookletMusicBtn && bookletMusicBtnText) {
        const icon = bookletMusicBtn.querySelector('i');
        if (icon) icon.className = isPlaying ? 'bi bi-pause-fill' : 'bi bi-play-fill';
        bookletMusicBtnText.textContent = isPlaying ? 'Pausar' : 'Tocar';
      }
    }
  }

  function fadeInVolume(audioEl, target = TARGET_VOLUME, durationMs = 1100) {
    if (fadeTimer) clearInterval(fadeTimer);
    audioEl.volume = 0;
    const steps = 16;
    const stepTime = Math.max(30, Math.floor(durationMs / steps));
    let currentStep = 0;
    fadeTimer = setInterval(() => {
      currentStep += 1;
      const ratio = Math.min(1, currentStep / steps);
      audioEl.volume = Number((target * ratio).toFixed(3));
      if (ratio >= 1) {
        clearInterval(fadeTimer);
        fadeTimer = null;
      }
    }, stepTime);
  }

  function ensureTrackLoaded(src) {
    if (!holidayAudio || !src) return;
    if (loadedTrackSrc !== src) {
      if (fadeTimer) { clearInterval(fadeTimer); fadeTimer = null; }
      holidayAudio.pause();
      holidayAudio.src = src;
      holidayAudio.load();
      loadedTrackSrc = src;
    }
  }

  async function startHolidayMusic(booklet = currentBooklet) {
    if (!holidayAudio || !booklet) return false;
    ensureTrackLoaded(booklet.audioSrc);
    try {
      userSilencedMusic = false;
      holidayAudio.muted = false;
      holidayAudio.volume = 0;
      await holidayAudio.play();
      fadeInVolume(holidayAudio, TARGET_VOLUME, 1100);
      musicBlockedByBrowser = false;
      holidayPlayer?.classList.add('show');
      updatePlayerUI();
      log(`Música iniciada: ${booklet.trackFull}`);
      return true;
    } catch {
      musicBlockedByBrowser = true;
      updatePlayerUI();
      log('Autoplay bloqueado pelo navegador; música pronta para iniciar ao abrir o livro.');
      return false;
    }
  }

  function stopHolidayMusic(hidePlayer = true) {
    if (fadeTimer) {
      clearInterval(fadeTimer);
      fadeTimer = null;
    }
    if (holidayAudio) {
      holidayAudio.pause();
      try { holidayAudio.currentTime = 0; } catch {}
    }
    if (hidePlayer) holidayPlayer?.classList.remove('show');
    updatePlayerUI();
  }

  // --- Construtor do Livro 3D com virada real de folhas ---
  function buildPaperPage(data, isBackSide = false, isFinalClosing = false) {
    const inner = document.createElement('div');
    inner.className = 'page-inner';

    const header = document.createElement('div');
    header.className = 'page-header-meta';
    const hLeft = document.createElement('span');
    hLeft.textContent = data.headerLeft || '';
    const hRight = document.createElement('span');
    hRight.textContent = `Pág. ${data.pageNum}`;
    header.append(hLeft, hRight);
    inner.append(header);

    if (data.artImage) {
      const wrap = document.createElement('div');
      wrap.className = 'page-art-wrap';
      const frame = document.createElement('div');
      frame.className = 'page-art-frame';
      const img = document.createElement('img');
      img.src = data.artImage;
      img.alt = data.artAlt || 'Ilustração festiva';
      frame.append(img);
      const cap = document.createElement('div');
      cap.className = 'page-art-caption';
      cap.textContent = data.artCaption || '';
      wrap.append(frame, cap);
      inner.append(wrap);
    } else {
      const content = document.createElement('div');
      content.className = 'page-body';

      if (data.icon) {
        const ic = document.createElement('div');
        ic.className = 'page-icon';
        ic.setAttribute('aria-hidden', 'true');
        ic.textContent = data.icon;
        content.append(ic);
      }

      const h = document.createElement('h3');
      h.className = 'page-heading';
      h.textContent = data.heading || '';
      content.append(h);

      if (data.text) {
        const p = document.createElement('p');
        p.className = 'page-text';
        p.textContent = data.text;
        content.append(p);
      }

      if (data.quote) {
        const q = document.createElement('div');
        q.className = 'page-quote';
        q.textContent = data.quote;
        content.append(q);
      }

      if (isFinalClosing) {
        const sig = document.createElement('div');
        sig.className = 'page-signature';
        sig.innerHTML = 'Com carinho,<br><strong>Samuel da Silva</strong> &amp; <strong>Victor Cesar</strong>';
        content.append(sig);

        const enterBtn = document.createElement('button');
        enterBtn.type = 'button';
        enterBtn.className = 'book-enter-btn';
        enterBtn.innerHTML = '<i class="bi bi-check2-circle" aria-hidden="true"></i> Entrar no Buscador';
        enterBtn.addEventListener('click', event => {
          event.stopPropagation();
          closeHolidayCelebration(!holidayAudio?.paused);
        });
        content.append(enterBtn);
      }

      inner.append(content);
    }

    const footer = document.createElement('div');
    footer.className = 'page-footer-meta';
    const fLeft = document.createElement('span');
    fLeft.textContent = isBackSide ? '← Clique para voltar' : '';
    const fRight = document.createElement('span');
    fRight.className = 'page-turn-cue';
    fRight.textContent = data.cue || '';
    footer.append(fLeft, fRight);
    inner.append(footer);

    return inner;
  }

  function buildBookDOM(booklet) {
    if (!book3d || !book3dSheets || !book3dBaseRight) return;

    book3d.classList.toggle('theme-newyear', booklet.theme === 'newyear');
    book3dSheets.replaceChildren();
    book3dBaseRight.replaceChildren();
    sheetElements = [];

    // Página 6 fixa (contracapa interna direita)
    const baseFace = document.createElement('div');
    baseFace.className = 'sheet-face';
    baseFace.append(buildPaperPage(booklet.finalRight, false, true));
    book3dBaseRight.append(baseFace);

    // 3 folhas 3D físicas
    booklet.sheets.forEach((sheetData, idx) => {
      const sheet = document.createElement('div');
      sheet.className = 'book3d-sheet';
      sheet.dataset.sheetIndex = String(idx);

      // Frente da folha (página direita antes de virar)
      const front = document.createElement('div');
      if (idx === 0) {
        front.className = 'sheet-face sheet-front book-cover';
        front.innerHTML = `
          <div class="cover-badge">${booklet.cover.badge}</div>
          <div class="cover-emblem" aria-hidden="true">${booklet.cover.emblem}</div>
          <h2 class="cover-title">${booklet.cover.title}</h2>
          <p class="cover-subtitle">${booklet.cover.subtitle}</p>
          <span class="cover-open-hint">Clique para abrir <i class="bi bi-arrow-right" aria-hidden="true"></i></span>
        `;
      } else {
        front.className = 'sheet-face sheet-front';
        front.append(buildPaperPage(sheetData.front, false, false));
      }
      front.addEventListener('click', () => flipForward());

      // Verso da folha (página esquerda depois de virar 180°)
      const back = document.createElement('div');
      back.className = 'sheet-face sheet-back';
      back.append(buildPaperPage(sheetData.back, true, false));
      back.addEventListener('click', () => flipBackward());

      sheet.append(front, back);
      book3dSheets.append(sheet);
      sheetElements.push(sheet);
    });
  }

  function applyRestingZIndices() {
    sheetElements.forEach((sheet, idx) => {
      sheet.classList.remove('turning');
      if (idx < flippedCount) {
        sheet.style.zIndex = String(10 + idx);
      } else {
        sheet.style.zIndex = String(20 - idx);
      }
    });
  }

  function updateBookControls() {
    if (!book3d) return;
    book3d.classList.toggle('is-closed', flippedCount === 0);

    const spreadLabels = ['Capa', 'Páginas 1 e 2', 'Páginas 3 e 4', 'Páginas 5 e 6 • Final'];
    if (bookletCounter) {
      bookletCounter.textContent = spreadLabels[flippedCount] || '';
    }

    if (bookletPrevBtn) {
      bookletPrevBtn.disabled = flippedCount === 0;
    }

    const isLast = flippedCount === TOTAL_SHEETS;
    if (bookletNextLabel) {
      bookletNextLabel.textContent = flippedCount === 0
        ? 'Abrir livro'
        : isLast ? 'Entrar no Buscador' : 'Virar página';
    }
    if (bookletNextBtn) {
      const icon = bookletNextBtn.querySelector('i');
      if (icon) icon.className = isLast ? 'bi bi-check-lg' : 'bi bi-chevron-right';
    }

    if (bookletDots) {
      bookletDots.replaceChildren();
      for (let i = 0; i <= TOTAL_SHEETS; i += 1) {
        const dot = document.createElement('button');
        dot.type = 'button';
        dot.className = `booklet-dot${i === flippedCount ? ' active' : ''}`;
        dot.setAttribute('aria-label', spreadLabels[i]);
        dot.setAttribute('aria-selected', String(i === flippedCount));
        dot.addEventListener('click', () => goToSpread(i));
        bookletDots.append(dot);
      }
    }

    if (isLast && currentBooklet?.theme === 'newyear') {
      launchSoftFirework();
      setTimeout(launchSoftFirework, 550);
    }
  }

  function flipForward() {
    if (musicBlockedByBrowser && !userSilencedMusic) {
      startHolidayMusic(currentBooklet);
    }
    if (flippedCount >= TOTAL_SHEETS) {
      closeHolidayCelebration(!holidayAudio?.paused);
      return;
    }
    const targetSheet = sheetElements[flippedCount];
    if (!targetSheet) return;
    targetSheet.style.zIndex = '50';
    targetSheet.classList.add('turning', 'flipped');
    flippedCount += 1;
    updateBookControls();
    setTimeout(applyRestingZIndices, 880);
  }

  function flipBackward() {
    if (flippedCount <= 0) return;
    flippedCount -= 1;
    const targetSheet = sheetElements[flippedCount];
    if (!targetSheet) return;
    targetSheet.style.zIndex = '50';
    targetSheet.classList.add('turning');
    targetSheet.classList.remove('flipped');
    updateBookControls();
    setTimeout(applyRestingZIndices, 880);
  }

  function goToSpread(targetSpread) {
    const clamped = Math.max(0, Math.min(TOTAL_SHEETS, targetSpread));
    if (clamped === flippedCount) return;
    if (clamped > flippedCount && musicBlockedByBrowser && !userSilencedMusic) {
      startHolidayMusic(currentBooklet);
    }
    const step = () => {
      if (flippedCount < clamped) {
        flipForward();
        if (flippedCount < clamped) setTimeout(step, 180);
      } else if (flippedCount > clamped) {
        flipBackward();
        if (flippedCount > clamped) setTimeout(step, 180);
      }
    };
    step();
  }

  function openHolidayCelebration(holiday, options = {}) {
    const { autoPlayMusic = true, markSeen = true } = options;
    if (!holidayBackdrop || !book3d) return;

    currentBooklet = getHolidayBooklet(holiday);
    flippedCount = 0;
    userSilencedMusic = false;

    if (holidayKicker) holidayKicker.textContent = currentBooklet.kicker;
    buildBookDOM(currentBooklet);
    applyRestingZIndices();
    updateBookControls();

    holidayBackdrop.classList.add('show');
    holidayBackdrop.setAttribute('aria-hidden', 'false');
    body.style.overflow = 'hidden';

    if (markSeen && holiday.key) {
      try {
        localStorage.setItem(`agencias-holiday-seen-${holiday.key}`, '1');
      } catch {}
    }

    ensureTrackLoaded(currentBooklet.audioSrc);
    updatePlayerUI();

    if (autoPlayMusic) {
      startHolidayMusic(currentBooklet);
    }
  }

  function closeHolidayCelebration(keepMusic = true) {
    if (!holidayBackdrop) return;
    holidayBackdrop.classList.remove('show');
    holidayBackdrop.setAttribute('aria-hidden', 'true');
    body.style.overflow = '';
    if (!keepMusic) {
      stopHolidayMusic(true);
    }
  }

  function applyEvent(value, save = true) {
    const event = value === 'auto' ? autoEvent() : value;
    clearEvent();
    activeEvent = event;
    if (event !== 'none') {
      body.classList.add(`event-${event}`);
      decorateEvent(event);
    }
    document.getElementById('devEvent').textContent = names[event] || event;
    document.querySelectorAll('[data-event]').forEach(button => button.classList.toggle('active', button.dataset.event === value));
    if (save) localStorage.setItem('agencias-event-mode', value);
    log(`Evento aplicado: ${names[event] || event}`);
    window.dispatchEvent(new CustomEvent('buscador:event-changed', {
      detail: getEventPublicState()
    }));
  }

  function getEventPublicState() {
    const scheduled = autoEvent();
    return {
      activeEvent,
      activeName: names[activeEvent] || activeEvent,
      scheduledEvent: scheduled,
      scheduledName: names[scheduled] || scheduled,
      mode: localStorage.getItem('agencias-event-mode') || 'auto'
    };
  }

  window.BuscadorEventos = {
    getState: getEventPublicState,
    setEventEnabled(enabled) {
      applyEvent(enabled ? 'auto' : 'none', true);
    }
  };

  function applyTheme(value, save = true) {
    body.classList.remove(...themeClasses);
    activeTheme = value;
    if (value === 'purple') body.classList.add('dev-purple');
    if (value === 'matrix') body.classList.add('dev-matrix');
    document.querySelectorAll('[data-theme]').forEach(button => button.classList.toggle('active', button.dataset.theme === value));
    document.getElementById('devTheme').textContent = themeNames[value] || value;
    if (save) localStorage.setItem('agencias-dev-theme', value);
    log(`Tema técnico: ${themeNames[value] || value}`);
  }

  function browserName() {
    const ua = navigator.userAgent;
    if (ua.includes('Edg')) return 'Edge';
    if (ua.includes('Firefox')) return 'Firefox';
    if (ua.includes('Chrome')) return 'Chrome';
    if (ua.includes('Safari')) return 'Safari';
    return 'Outro';
  }

  function updateInfo() {
    const raw = document.getElementById('agencias_txt')?.textContent || '';
    document.getElementById('devRecords').textContent = document.getElementById('totalCount')?.textContent || '0';
    document.getElementById('devVisible').textContent = document.getElementById('filteredCount')?.textContent || '0';
    document.getElementById('devSize').textContent = `${(new Blob([raw]).size / 1024).toFixed(1)} KB`;
    document.getElementById('devBrowser').textContent = browserName();
    document.getElementById('devViewport').textContent = `${innerWidth} × ${innerHeight}`;
    document.getElementById('devPlatform').textContent = navigator.platform || '—';
    document.getElementById('devEvent').textContent = names[activeEvent] || activeEvent;
    document.getElementById('devTheme').textContent = themeNames[activeTheme] || activeTheme;
  }

  function openPanel() {
    previousFocus = document.activeElement;
    updateInfo();
    backdrop.classList.add('show');
    panel.classList.add('show');
    panel.focus();
    body.style.overflow = 'hidden';
    log('Painel aberto.');
  }

  function closePanel() {
    backdrop.classList.remove('show');
    panel.classList.remove('show');
    body.style.overflow = '';
    previousFocus?.focus?.();
  }

  function playUfoSound() {
    try {
      audioContext = audioContext || new (window.AudioContext || window.webkitAudioContext)();
      const now = audioContext.currentTime;
      const master = audioContext.createGain();
      master.gain.setValueAtTime(0.0001, now);
      master.gain.exponentialRampToValueAtTime(0.16, now + 0.05);
      master.gain.exponentialRampToValueAtTime(0.0001, now + 2.5);
      master.connect(audioContext.destination);
      [220, 330, 440].forEach((frequency, index) => {
        const oscillator = audioContext.createOscillator();
        const gain = audioContext.createGain();
        oscillator.type = index === 0 ? 'sine' : 'triangle';
        oscillator.frequency.setValueAtTime(frequency, now);
        oscillator.frequency.exponentialRampToValueAtTime(frequency * 2.2, now + 1.15);
        oscillator.frequency.exponentialRampToValueAtTime(frequency * 0.72, now + 2.4);
        gain.gain.value = 0.22 / (index + 1);
        oscillator.connect(gain);
        gain.connect(master);
        oscillator.start(now + index * 0.04);
        oscillator.stop(now + 2.55);
      });
    } catch {
      log('Áudio do OVNI indisponível neste navegador.');
    }
  }

  function launchUfo() {
    if (ufo.classList.contains('fly')) return;
    playUfoSound();
    ufo.classList.add('fly');
    const beam = document.createElement('div');
    beam.className = 'ufo-beam';
    beam.style.left = '43vw';
    beam.style.top = '88px';
    document.body.append(beam);
    setTimeout(() => beam.remove(), 1200);
    setTimeout(() => ufo.classList.remove('fly'), 4800);
    log('OVNI lançado com efeito sonoro.');
  }

  // Navegação do livro 3D e controles de áudio
  bookletPrevBtn?.addEventListener('click', flipBackward);
  bookletNextBtn?.addEventListener('click', flipForward);

  bookletMusicBtn?.addEventListener('click', async () => {
    if (!holidayAudio || !currentBooklet) return;
    if (holidayAudio.paused) {
      await startHolidayMusic(currentBooklet);
    } else {
      userSilencedMusic = true;
      holidayAudio.pause();
      updatePlayerUI();
    }
  });

  holidayClose?.addEventListener('click', () => {
    closeHolidayCelebration(!musicBlockedByBrowser && !holidayAudio?.paused);
  });

  holidayBackdrop?.addEventListener('click', event => {
    if (event.target === holidayBackdrop) {
      closeHolidayCelebration(!musicBlockedByBrowser && !holidayAudio?.paused);
    }
  });

  playerToggleBtn?.addEventListener('click', async () => {
    if (!holidayAudio) return;
    if (holidayAudio.paused) {
      userSilencedMusic = false;
      try {
        await holidayAudio.play();
        if (holidayAudio.volume < 0.05) fadeInVolume(holidayAudio, TARGET_VOLUME, 600);
      } catch {}
    } else {
      userSilencedMusic = true;
      holidayAudio.pause();
    }
    updatePlayerUI();
  });

  playerMuteBtn?.addEventListener('click', () => {
    if (!holidayAudio) return;
    holidayAudio.muted = !holidayAudio.muted;
    updatePlayerUI();
  });

  playerCloseBtn?.addEventListener('click', () => {
    userSilencedMusic = true;
    stopHolidayMusic(true);
  });

  holidayAudio?.addEventListener('play', updatePlayerUI);
  holidayAudio?.addEventListener('pause', updatePlayerUI);

  eventStatus?.addEventListener('click', () => {
    if (activeSpecialHoliday) {
      openHolidayCelebration(activeSpecialHoliday, { autoPlayMusic: true, markSeen: false });
    }
  });

  eventStatus?.addEventListener('keydown', event => {
    if ((event.key === 'Enter' || event.key === ' ') && activeSpecialHoliday) {
      event.preventDefault();
      openHolidayCelebration(activeSpecialHoliday, { autoPlayMusic: true, markSeen: false });
    }
  });

  // Ações do Painel Dev
  document.getElementById('devClose').addEventListener('click', closePanel);
  backdrop.addEventListener('click', closePanel);
  document.getElementById('devEventButtons').addEventListener('click', event => {
    const button = event.target.closest('[data-event]');
    if (button) applyEvent(button.dataset.event);
  });
  document.getElementById('devThemeButtons').addEventListener('click', event => {
    const button = event.target.closest('[data-theme]');
    if (button) applyTheme(button.dataset.theme);
  });
  document.getElementById('devCopyAll').addEventListener('click', async () => {
    const text = document.getElementById('agencias_txt').textContent.trim();
    try { await navigator.clipboard.writeText(text); log('Base copiada para a área de transferência.'); }
    catch { log('Falha ao copiar a base.'); }
  });
  document.getElementById('devExport').addEventListener('click', () => {
    const text = document.getElementById('agencias_txt').textContent.trim();
    const anchor = document.createElement('a');
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    anchor.href = url;
    anchor.download = `agencias-${new Date().toISOString().slice(0, 10)}.txt`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    log('Base exportada em TXT.');
  });
  document.getElementById('devTestNatal')?.addEventListener('click', () => {
    closePanel();
    const simHoliday = { kind: 'christmas-day', key: null, year: new Date().getFullYear() };
    activeSpecialHoliday = simHoliday;
    applyEvent('christmas', false);
    openHolidayCelebration(simHoliday, { autoPlayMusic: true, markSeen: false });
    log('Livro 3D de Natal (Last Christmas) aberto.');
  });
  document.getElementById('devTestAnoNovo')?.addEventListener('click', () => {
    closePanel();
    const simHoliday = { kind: 'newyear-day', key: null, year: new Date().getFullYear() + 1 };
    activeSpecialHoliday = simHoliday;
    applyEvent('newyear', false);
    openHolidayCelebration(simHoliday, { autoPlayMusic: true, markSeen: false });
    log('Livro 3D de Ano Novo (We Are the Champions) aberto.');
  });
  document.getElementById('devTestOvni').addEventListener('click', launchUfo);
  document.getElementById('devFocusSearch').addEventListener('click', () => {
    closePanel();
    search.focus();
    log('Foco enviado para a pesquisa.');
  });
  document.getElementById('devReload').addEventListener('click', () => location.reload());
  document.getElementById('devReset').addEventListener('click', () => {
    localStorage.removeItem('agencias-event-mode');
    localStorage.removeItem('agencias-dev-theme');
    localStorage.removeItem('agencias-custom-color-v1');
    Object.keys(localStorage).forEach(key => {
      if (key.startsWith('agencias-holiday-seen-')) localStorage.removeItem(key);
    });
    stopHolidayMusic(true);
    document.body.classList.remove('user-color-active');
    ['--user-color', '--user-color-soft', '--user-color-border', '--user-color-border-strong', '--user-color-glow', '--user-color-readable'].forEach(property => {
      document.documentElement.style.removeProperty(property);
    });
    const colorPicker = document.getElementById('siteColorPicker');
    const colorPreview = document.getElementById('colorPreview');
    const resetColorButton = document.getElementById('resetColorButton');
    if (colorPicker) colorPicker.value = '#7dd3fc';
    if (colorPreview) colorPreview.style.backgroundColor = '#7dd3fc';
    resetColorButton?.classList.add('d-none');
    applyEvent('auto', false);
    applyTheme('default', false);
    log('Preferências visuais e celebrações restauradas.');
  });

  const konami = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'b', 'a'];
  let position = 0;
  document.addEventListener('keydown', event => {
    if (holidayBackdrop?.classList.contains('show')) {
      if (event.key === 'Escape') {
        closeHolidayCelebration(!musicBlockedByBrowser && !holidayAudio?.paused);
        return;
      }
      if (event.key === 'ArrowRight') {
        flipForward();
        return;
      }
      if (event.key === 'ArrowLeft') {
        flipBackward();
        return;
      }
    }
    if (panel.classList.contains('show') && event.key === 'Escape') { closePanel(); return; }
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    position = key === konami[position] ? position + 1 : (key === konami[0] ? 1 : 0);
    if (position === konami.length) { openPanel(); position = 0; }
  });

  search.addEventListener('input', event => {
    const secret = event.target.value.trim().toLowerCase();
    if (secret === 'developer') {
      openPanel();
      event.target.value = '';
      event.target.dispatchEvent(new Event('input'));
    } else if (secret === 'ovni') {
      launchUfo();
      event.target.value = '';
      event.target.dispatchEvent(new Event('input'));
    }
  });

  document.getElementById('results').addEventListener('click', event => {
    const button = event.target.closest('[data-copy-id]');
    if (!button || activeEvent === 'none') return;
    const emojis = { junina: '🌽', halloween: '🎃', christmas: '🎄', newyear: '✨', love: '💗', brasil: '🇧🇷' };
    const pop = document.createElement('span');
    const rect = button.getBoundingClientRect();
    pop.className = 'copy-event-pop';
    pop.textContent = emojis[activeEvent] || '✨';
    pop.style.left = `${rect.left + rect.width / 2}px`;
    pop.style.top = `${rect.top}px`;
    document.body.append(pop);
    setTimeout(() => pop.remove(), 1000);
  });

  // Inicialização dos eventos e datas especiais (24/12, 25/12, 31/12, 01/01, 02/01)
  addEventListener('resize', updateInfo);
  const params = new URLSearchParams(location.search);
  const testeParam = (params.get('teste') || '').toLowerCase();

  if (testeParam === 'natal24') {
    activeSpecialHoliday = { kind: 'christmas-eve', key: null, year: new Date().getFullYear() };
  } else if (testeParam === 'natal25' || testeParam === 'natal') {
    activeSpecialHoliday = { kind: 'christmas-day', key: null, year: new Date().getFullYear() };
  } else if (testeParam === 'anonovo') {
    activeSpecialHoliday = { kind: 'newyear-day', key: null, year: new Date().getFullYear() + 1 };
  } else {
    activeSpecialHoliday = detectSpecialHoliday();
  }

  let requested = params.get('evento') || localStorage.getItem('agencias-event-mode') || 'auto';
  ['junina', 'halloween', 'christmas', 'newyear', 'love', 'brasil', 'none', 'auto'].forEach(value => {
    if (params.get(value) === '1') requested = value;
  });

  if (testeParam === 'natal24' || testeParam === 'natal25' || testeParam === 'natal') requested = 'christmas';
  if (testeParam === 'anonovo') requested = 'newyear';

  applyEvent(requested, false);
  applyTheme(localStorage.getItem('agencias-dev-theme') || 'default', false);
  updateInfo();

  if (activeSpecialHoliday && requested !== 'none') {
    let alreadySeen = false;
    if (activeSpecialHoliday.key) {
      try {
        alreadySeen = localStorage.getItem(`agencias-holiday-seen-${activeSpecialHoliday.key}`) === '1';
      } catch {}
    }
    if (!alreadySeen) {
      setTimeout(() => {
        openHolidayCelebration(activeSpecialHoliday, {
          autoPlayMusic: true,
          markSeen: Boolean(activeSpecialHoliday.key)
        });
      }, 450);
    }
  }

  log('Central de eventos e livro 3D iniciada.');
})();
