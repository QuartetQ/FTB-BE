(() => {
  'use strict';

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const finePointer = window.matchMedia('(pointer: fine)');

  /* -------------------------------------------------------------------------
     Загрузочный экран
     ------------------------------------------------------------------------- */
  const boot = $('#boot');
  const bootEnter = $('#boot-enter');
  let bootDone = false;

  /* -------------------------------------------------------------------------
     Звук: фоновая дорожка с бесшовным закруглением и плавными фейдами
     ------------------------------------------------------------------------- */
  const SOUND_SRC = 'assets/audio/bunker_sound.mp3';

  class SoundManager {
    constructor(src) {
      this.src = src;
      this.ctx = null;
      this.buffer = null;
      this.source = null;
      this.gain = null;
      this.audioEl = null;
      this._playing = false;
      this._loading = false;
      this._ready = false;
      this._mode = null;
    }

    get playing() { return this._playing; }

    async start() {
      if (this._playing || this._loading) return;
      if (!this._ready) {
        this._loading = true;
        try { await this._load(); } catch (e) { this._loading = false; return; }
        this._loading = false;
      }
      if (this._playing) return;
      try {
        if (this._mode === 'webaudio') this._startWebAudio();
        else if (this._mode === 'element') this._startElement();
      } catch (e) { /* старт не удался — тихо игнорируем */ }
      this._playing = true;
      this._updateToggle();
    }

    stop() {
      if (!this._playing) return;
      try {
        if (this._mode === 'webaudio') this._stopWebAudio();
        else if (this._mode === 'element') this._stopElement();
      } catch (e) { /* ignore */ }
      this._playing = false;
      this._updateToggle();
    }

    toggle() {
      if (this._playing) this.stop();
      else this.start();
    }

    async _load() {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) {
        try {
          this.ctx = new Ctx();
          const resp = await fetch(this.src);
          const buf = await resp.arrayBuffer();
          this.buffer = await this.ctx.decodeAudioData(buf);
          this._mode = 'webaudio';
          this._ready = true;
          return;
        } catch (e) { /* фолбэк ниже */ }
      }
      try {
        this.audioEl = document.createElement('audio');
        this.audioEl.loop = true;
        this.audioEl.preload = 'auto';
        this.audioEl.volume = 0;
        this.audioEl.src = this.src;
        document.body.appendChild(this.audioEl);
        await this.audioEl.play();
        this._mode = 'element';
        this._ready = true;
      } catch (e) {
        this._ready = false;
        throw e;
      }
    }

    _startWebAudio() {
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
      const src = this.ctx.createBufferSource();
      src.loop = true;
      src.buffer = this.buffer;
      const gain = this.ctx.createGain();
      const now = this.ctx.currentTime;
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.6, now + 2.5);
      src.connect(gain).connect(this.ctx.destination);
      src.start(0);
      this.source = src;
      this.gain = gain;
    }

    _stopWebAudio() {
      if (!this.gain || !this.ctx) return;
      const now = this.ctx.currentTime;
      this.gain.gain.setValueAtTime(Math.max(this.gain.gain.value, 0.0001), now);
      this.gain.gain.linearRampToValueAtTime(0.0001, now + 1);
      if (this.source) {
        try { this.source.stop(now + 1.1); } catch (e) { /* уже остановлен */ }
        const src = this.source;
        src.onended = () => {
          try { src.disconnect(); this.gain.disconnect(); } catch (e) { /* ignore */ }
        };
      }
    }

    _startElement() {
      const el = this.audioEl;
      if (!el) return;
      const target = 0.6;
      const dur = 2500;
      const t0 = performance.now();
      const step = (now) => {
        const p = Math.min((now - t0) / dur, 1);
        el.volume = p * target;
        if (p < 1) window.requestAnimationFrame(step);
      };
      window.requestAnimationFrame(step);
    }

    _stopElement() {
      const el = this.audioEl;
      if (!el) return;
      const startVol = Math.max(el.volume, 0);
      const dur = 1000;
      const t0 = performance.now();
      const step = (now) => {
        const p = Math.min((now - t0) / dur, 1);
        el.volume = startVol * (1 - p);
        if (p >= 1) { try { el.pause(); } catch (e) { /* ignore */ } }
        else window.requestAnimationFrame(step);
      };
      window.requestAnimationFrame(step);
    }

    _updateToggle() {
      const btn = $('#sound-toggle');
      if (!btn) return;
      const on = this._playing;
      btn.setAttribute('aria-pressed', String(on));
      btn.setAttribute('aria-label', on ? 'Выключить звук' : 'Включить звук');
      btn.title = on ? 'Звук включён' : 'Звук выключен';
      const use = $('.icon--sound', btn);
      if (use) use.setAttribute('href', on ? '#i-sound-on' : '#i-sound-off');
    }
  }

  const sound = new SoundManager(SOUND_SRC);
  $('#sound-toggle')?.addEventListener('click', () => sound.toggle());

  const finishBoot = () => {
    if (bootDone) return;
    bootDone = true;
    document.body.classList.remove('is-booting');
    document.body.classList.add('is-ready');
    try {
      sessionStorage.setItem('ftb-boot-seen', '1');
    } catch (error) {
      /* приватный режим — просто пропускаем */
    }
    if (boot) {
      boot.removeEventListener('click', finishBoot);
      boot.setAttribute('aria-hidden', 'true');
    }
  };

  let bootSeen = false;
  try {
    bootSeen = sessionStorage.getItem('ftb-boot-seen') === '1';
  } catch (error) {
    bootSeen = false;
  }

  // Стадия «инициализация»: заставка не исчезает, пока пользователь
  // не нажмет «Вход». Этот клик одновременно запускает фоновый звук.
  if (boot && !bootSeen && !reduceMotion.matches) {
    document.body.classList.add('is-booting');
    bootEnter?.addEventListener('click', () => {
      sound.start();
      finishBoot();
    });
  } else {
    finishBoot();
  }

  /* -------------------------------------------------------------------------
     Шапка, параллакс, активная навигация
     ------------------------------------------------------------------------- */
  const header = $('#header');
  const hero = $('.hero');
  const heroImage = $('.hero__media img');
  const world = $('#world');
  const worldImage = $('.world__bg img');
  const navLinks = $$('[data-nav]');
  const navSections = navLinks
    .map((link) => $(link.getAttribute('href')))
    .filter(Boolean);

  let lastScrollY = window.scrollY;
  let scrollTicking = false;
  let menuOpen = false;

  const setActiveNav = () => {
    if (!navLinks.length) return;
    const probe = window.scrollY + window.innerHeight * 0.38;
    let current = null;

    navSections.forEach((section) => {
      const top = section.getBoundingClientRect().top + window.scrollY;
      if (top <= probe) current = section;
    });

    navLinks.forEach((link) => {
      const active = current && link.getAttribute('href') === `#${current.id}`;
      link.classList.toggle('is-active', Boolean(active));
      if (active) {
        link.setAttribute('aria-current', 'location');
      } else {
        link.removeAttribute('aria-current');
      }
    });
  };

  const updateOnScroll = () => {
    const y = window.scrollY;

    if (header) {
      header.classList.toggle('is-scrolled', y > 24);
      if (!menuOpen) {
        if (y > lastScrollY && y > 520) {
          header.classList.add('is-hidden');
        } else {
          header.classList.remove('is-hidden');
        }
      }
    }

    if (!reduceMotion.matches && window.innerWidth > 900) {
      if (heroImage && y < window.innerHeight * 1.35) {
        heroImage.style.transform = `translate3d(0, ${(y * 0.16).toFixed(2)}px, 0) scale(1.06)`;
      }
      if (world && worldImage) {
        const rect = world.getBoundingClientRect();
        if (rect.top < window.innerHeight && rect.bottom > 0) {
          const offset = (rect.top + rect.height / 2 - window.innerHeight / 2) * -0.055;
          worldImage.style.transform = `translate3d(0, ${offset.toFixed(2)}px, 0) scale(1.06)`;
        }
      }
    }

    setActiveNav();
    lastScrollY = y;
    scrollTicking = false;
  };

  const requestScrollUpdate = () => {
    if (scrollTicking) return;
    scrollTicking = true;
    window.requestAnimationFrame(updateOnScroll);
  };

  window.addEventListener('scroll', requestScrollUpdate, { passive: true });
  updateOnScroll();

  if (hero && finePointer.matches) {
    hero.addEventListener(
      'pointermove',
      (event) => {
        if (event.pointerType !== 'mouse' || reduceMotion.matches) return;
        const rect = hero.getBoundingClientRect();
        hero.style.setProperty('--mx', `${(event.clientX - rect.left).toFixed(0)}px`);
        hero.style.setProperty('--my', `${(event.clientY - rect.top).toFixed(0)}px`);
      },
      { passive: true }
    );
  }

  /* -------------------------------------------------------------------------
     Мобильное меню
     ------------------------------------------------------------------------- */
  const burger = $('#burger');
  const menu = $('#menu');

  const setMenu = (open, returnFocus = false) => {
    if (!burger || !menu) return;
    menuOpen = open;
    menu.classList.toggle('is-open', open);
    burger.classList.toggle('is-open', open);
    burger.setAttribute('aria-expanded', String(open));
    burger.setAttribute('aria-label', open ? 'Закрыть меню' : 'Открыть меню');
    menu.setAttribute('aria-hidden', String(!open));
    document.documentElement.classList.toggle('menu-open', open);

    if (open) {
      menu.removeAttribute('inert');
      header?.classList.remove('is-hidden');
      window.setTimeout(() => menu.querySelector('a')?.focus(), 60);
    } else {
      menu.setAttribute('inert', '');
      if (returnFocus) burger.focus();
    }
  };

  if (burger && menu) {
    setMenu(false);
    burger.addEventListener('click', () => setMenu(!menuOpen));
    $$('a', menu).forEach((link) => {
      link.addEventListener('click', () => setMenu(false));
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && menuOpen) setMenu(false, true);
    });
    window.addEventListener('resize', () => {
      if (window.innerWidth > 1080 && menuOpen) setMenu(false);
    });
  }

  /* -------------------------------------------------------------------------
     Появление блоков при скролле
     ------------------------------------------------------------------------- */
  const revealItems = $$('[data-reveal]');

  if (revealItems.length) {
    if ('IntersectionObserver' in window && !reduceMotion.matches) {
      document.documentElement.classList.add('reveal-ready');

      const revealObserver = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (!entry.isIntersecting) return;
            entry.target.classList.add('is-in');
            revealObserver.unobserve(entry.target);
          });
        },
        { rootMargin: '0px 0px -8% 0px', threshold: 0.08 }
      );

      revealItems.forEach((item) => revealObserver.observe(item));
    } else {
      revealItems.forEach((item) => item.classList.add('is-in'));
    }
  }

  /* -------------------------------------------------------------------------
     Сравнение «день / ночь»
     ------------------------------------------------------------------------- */
  const compare = $('.compare');
  const compareRange = $('#compare-range');

  if (compare && compareRange) {
    const updateCompare = () => {
      const value = Number(compareRange.value);
      compare.style.setProperty('--pos', `${value}%`);
      compareRange.setAttribute(
        'aria-valuetext',
        `День ${value}%, ночь ${100 - value}%`
      );
    };

    compareRange.addEventListener('input', updateCompare);
    updateCompare();
  }

  /* -------------------------------------------------------------------------
     Лайтбокс
     ------------------------------------------------------------------------- */
  const lightbox = $('#lightbox');
  const shots = $$('.shot');
  let currentShot = 0;

  if (lightbox && shots.length) {
    const lightboxImage = $('#lightbox-img');
    const lightboxCaption = $('#lightbox-caption');
    const lightboxCount = $('#lightbox-count');
    const closeButton = $('#lightbox-close');
    const prevButton = $('#lightbox-prev');
    const nextButton = $('#lightbox-next');

    const preloadShot = (index) => {
      const target = shots[(index + shots.length) % shots.length];
      const source = target?.dataset.full;
      if (!source) return;
      const image = new Image();
      image.src = source;
    };

    const showShot = (index) => {
      currentShot = (index + shots.length) % shots.length;
      const shot = shots[currentShot];
      const sourceImage = $('img', shot);
      if (!lightboxImage || !sourceImage) return;

      lightboxImage.src = shot.dataset.full || sourceImage.currentSrc || sourceImage.src;
      lightboxImage.alt = sourceImage.alt;
      if (lightboxCaption) {
        lightboxCaption.textContent = shot.dataset.caption || '';
      }
      if (lightboxCount) {
        lightboxCount.textContent = `${String(currentShot + 1).padStart(2, '0')} / ${String(
          shots.length
        ).padStart(2, '0')}`;
      }
      preloadShot(currentShot + 1);
      preloadShot(currentShot - 1);
    };

    const openLightbox = (index) => {
      showShot(index);
      if (typeof lightbox.showModal === 'function') {
        lightbox.showModal();
      } else {
        lightbox.setAttribute('open', '');
      }
      document.documentElement.classList.add('is-locked');
      window.setTimeout(() => closeButton?.focus(), 30);
    };

    const closeLightbox = () => {
      if (typeof lightbox.close === 'function') {
        lightbox.close();
      } else {
        lightbox.removeAttribute('open');
        document.documentElement.classList.remove('is-locked');
      }
    };

    shots.forEach((shot, index) => {
      shot.addEventListener('click', () => openLightbox(index));
    });

    closeButton?.addEventListener('click', closeLightbox);
    prevButton?.addEventListener('click', () => showShot(currentShot - 1));
    nextButton?.addEventListener('click', () => showShot(currentShot + 1));

    lightbox.addEventListener('click', (event) => {
      if (event.target === lightbox || event.target.classList.contains('lightbox__figure')) {
        closeLightbox();
      }
    });

    lightbox.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        showShot(currentShot - 1);
      }
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        showShot(currentShot + 1);
      }
    });

    lightbox.addEventListener('close', () => {
      document.documentElement.classList.remove('is-locked');
    });
  }

  /* -------------------------------------------------------------------------
     Ссылки-заглушки и тост
     ------------------------------------------------------------------------- */
  const toast = $('#toast');
  let toastTimer = 0;

  const showToast = (message) => {
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add('is-visible');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove('is-visible'), 3200);
  };

  $$('[data-launcher]').forEach((link) => {
    link.addEventListener('click', (event) => {
      event.preventDefault();
      showToast('Лаунчер ещё в сборке — ссылка появится здесь и в Discord.');
    });
  });

  /* -------------------------------------------------------------------------
     Наверх
     ------------------------------------------------------------------------- */
  const toTop = $('#to-top');
  toTop?.addEventListener('click', () => {
    window.scrollTo({ top: 0, behavior: reduceMotion.matches ? 'auto' : 'smooth' });
  });
})();
