(() => {
  globalThis.initializeMagazineShelf = function () {
    if (!globalThis.St?.PageFlip || !globalThis.HTMLDialogElement?.prototype.showModal) { generateMagazinesFallback(); return; }
    const container = document.getElementById('container-cover');
    const magazines = (globalThis.EDEN_MAGAZINES || []).filter(m => m.pages?.length).slice().sort((a, b) => b.volume - a.volume);
    if (!container || !magazines.length) return;
    const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
    const mediaUrl = (mag, file) => `${mag.path}${encodeURIComponent(file)}`;
    const previewUrl = source => source.replace(/^images\/works\//, 'images/previews/works/').replace(/\.[^.]+$/, '.webp');
    const videoFile = file => /\.(mp4|webm|mov|m4v)$/i.test(file);
    const makeButton = (label, text, action) => {
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'shelf-button'; button.textContent = text;
      button.title = label; button.setAttribute('aria-label', label); button.addEventListener('click', action);
      return button;
    };
    const makeCover = mag => {
      const img = document.createElement('img');
      const file = mag.pages.find(file => !videoFile(file));
      img.className = 'shelf-cover'; img.alt = mag.title; img.loading = 'lazy'; img.decoding = 'async';
      if (file) {
        const source = mediaUrl(mag, file); img.src = previewUrl(source);
        img.addEventListener('error', () => { img.src = source; }, { once: true });
      }
      return img;
    };

    let shelfPage = 0;
    const pageSize = 12;
    let selected = null;
    let opener = null;
    let flip = null;
    let pageElements = [];
    let pageFiles = [];
    const progress = new Map();
    const shell = document.createElement('div'); shell.className = 'shelf-index';
    const head = document.createElement('div'); head.className = 'shelf-index-head';
    const count = document.createElement('span'); count.textContent = `${magazines.length} ISSUES / 雜誌作品`;
    const hint = document.createElement('span'); hint.textContent = '點選翻閱'; head.append(count, hint);
    const grid = document.createElement('div'); grid.className = 'shelf-grid'; grid.setAttribute('aria-label', '雜誌書櫃');
    const pagination = document.createElement('div'); pagination.className = 'shelf-pagination';
    const shelfStatus = document.createElement('span'); shelfStatus.setAttribute('aria-live', 'polite');
    const shelfPrev = makeButton('上一頁書櫃', '‹', () => { shelfPage--; renderGrid(true); });
    const shelfNext = makeButton('下一頁書櫃', '›', () => { shelfPage++; renderGrid(true); });
    pagination.append(shelfPrev, shelfStatus, shelfNext); shell.append(head, grid, pagination); container.replaceChildren(shell);

    const dialog = document.createElement('dialog'); dialog.className = 'shelf-dialog'; dialog.setAttribute('aria-labelledby', 'shelf-dialog-title');
    const room = document.createElement('div'); room.className = 'shelf-room'; dialog.append(room);
    const header = document.createElement('header'); header.className = 'shelf-header';
    const title = document.createElement('h4'); title.className = 'shelf-heading'; title.id = 'shelf-dialog-title';
    const actions = document.createElement('div'); actions.className = 'shelf-header-actions';
    const zoomButton = makeButton('放大目前頁面', '＋', openZoom);
    const modeButton = makeButton('切換跨頁檢視', '跨頁', () => {
      if (!flip) return;
      flip.getRender().finishAnimation();
      const single = flip.getOrientation() === 'landscape';
      flip.getSettings().usePortrait = single;
      host.style.maxWidth = single ? '600px' : 'none';
      flip.update(); updateReader();
    });
    const closeButton = makeButton('返回書櫃', '← 書櫃', () => dialog.close());
    actions.append(zoomButton, modeButton, closeButton); header.append(title, actions);
    const sidebar = document.createElement('nav'); sidebar.className = 'shelf-other-issues'; sidebar.setAttribute('aria-label', '其他雜誌');
    const stage = document.createElement('div'); stage.className = 'shelf-stage';
    const host = document.createElement('div'); host.className = 'shelf-book'; stage.append(host);
    let gesture = null;
    host.addEventListener('pointerdown', event => {
      if ((event.button !== undefined && event.button !== 0) || event.target.closest('video, a, button')) return;
      gesture = { id: event.pointerId, x: event.clientX, y: event.clientY, time: performance.now() };
      host.setPointerCapture(event.pointerId);
    });
    host.addEventListener('pointerup', event => {
      if (!gesture || gesture.id !== event.pointerId) return;
      const start = gesture; gesture = null;
      if (host.hasPointerCapture(event.pointerId)) host.releasePointerCapture(event.pointerId);
      const dx = event.clientX - start.x;
      const dy = event.clientY - start.y;
      if (performance.now() - start.time > 1500) return;
      if (Math.abs(dx) > 35 && Math.abs(dx) > Math.abs(dy) * 1.25) turn(dx < 0 ? 1 : -1);
      else if (Math.hypot(dx, dy) < 10) {
        const bounds = host.getBoundingClientRect();
        turn(flip?.getCurrentPageIndex() === 0 || event.clientX >= bounds.left + bounds.width / 2 ? 1 : -1);
      }
    });
    ['pointercancel', 'lostpointercapture'].forEach(type => host.addEventListener(type, () => { gesture = null; }));
    const footer = document.createElement('footer'); footer.className = 'shelf-footer';
    const prev = makeButton('上一頁', '‹', () => turn(-1));
    const next = makeButton('下一頁', '›', () => turn(1));
    const progressWrap = document.createElement('div'); progressWrap.className = 'shelf-progress';
    const status = document.createElement('p'); status.className = 'shelf-status'; status.setAttribute('aria-live', 'polite');
    const slider = document.createElement('input'); slider.type = 'range'; slider.min = '0'; slider.step = '1'; slider.setAttribute('aria-label', '跳至頁面');
    slider.addEventListener('input', () => {
      let target = Number(slider.value);
      if (pageFiles[target] === 'BLANK') target += target < flip.getCurrentPageIndex() ? -1 : 1;
      warm(target); flip.turnToPage(target);
    });
    progressWrap.append(status, slider); footer.append(prev, progressWrap, next); room.append(header, sidebar, stage, footer);
    const zoom = document.createElement('dialog'); zoom.className = 'shelf-zoom'; zoom.setAttribute('aria-label', '放大作品');
    const zoomImage = document.createElement('img'); zoomImage.alt = '雜誌作品原圖';
    const zoomViewport = document.createElement('div'); zoomViewport.className = 'shelf-zoom-viewport'; zoomViewport.append(zoomImage);
    const zoomToggle = makeButton('放大兩倍', '＋', toggleZoom); zoomToggle.classList.add('shelf-zoom-toggle');
    zoomImage.addEventListener('click', toggleZoom);
    zoom.append(zoomViewport, zoomToggle, makeButton('關閉放大作品', '×', () => zoom.close()));
    document.body.append(dialog, zoom);
    const sideButtons = new Map();
    magazines.forEach(mag => {
      const button = document.createElement('button'); button.type = 'button'; button.className = 'shelf-side-button';
      button.dataset.volume = mag.volume; button.title = `翻閱 ${mag.title}`; button.setAttribute('aria-label', `翻閱 ${mag.title}`);
      const label = document.createElement('span'); label.textContent = mag.title;
      button.append(makeCover(mag), label); button.addEventListener('click', () => selectIssue(mag));
      sidebar.append(button); sideButtons.set(mag.id, button);
    });

    function renderGrid(scroll = false) {
      grid.replaceChildren();
      magazines.slice(shelfPage * pageSize, (shelfPage + 1) * pageSize).forEach(mag => {
        const button = document.createElement('button'); button.type = 'button'; button.className = 'shelf-volume'; button.dataset.volume = mag.volume;
        button.setAttribute('aria-label', `翻閱 ${mag.title}，共 ${mag.pages.length} 頁`);
        const caption = document.createElement('span'); caption.className = 'shelf-caption';
        const name = document.createElement('span'); name.textContent = mag.title;
        const pages = document.createElement('small'); pages.textContent = `${mag.pages.length} 頁`;
        caption.append(name, pages); button.append(makeCover(mag), caption);
        button.addEventListener('click', () => { opener = button; openIssue(mag); }); grid.append(button);
      });
      shelfStatus.textContent = `${shelfPage + 1} / ${Math.ceil(magazines.length / pageSize)}`;
      shelfPrev.disabled = shelfPage === 0; shelfNext.disabled = (shelfPage + 1) * pageSize >= magazines.length;
      if (scroll) { shell.scrollIntoView({ block: 'start', behavior: reducedMotion() ? 'auto' : 'smooth' }); grid.querySelector('button')?.focus({ preventScroll: true }); }
    }

    function makePage(mag, file) {
      const element = document.createElement('div'); element.className = 'shelf-page';
      if (file === 'BRAND') {
        element.classList.add('shelf-brand-page');
        const brand = document.createElement('strong'); brand.textContent = 'EDEN';
        const ig = document.createElement('a'); ig.textContent = 'Instagram / @eden_d_photo'; ig.href = 'https://www.instagram.com/eden_d_photo'; ig.target = '_blank'; ig.rel = 'noopener';
        ig.addEventListener('click', e => e.stopPropagation()); element.append(brand, ig);
      } else if (file !== 'BLANK') {
        const source = mediaUrl(mag, file);
        if (videoFile(file)) {
          const video = document.createElement('video'); video.dataset.src = source; video.muted = true; video.loop = true; video.playsInline = true; video.controls = true; video.preload = 'none';
          ['pointerdown', 'mousedown', 'touchstart', 'click'].forEach(type => video.addEventListener(type, e => e.stopPropagation())); element.append(video);
        } else {
          const img = document.createElement('img'); img.alt = `${mag.title} / ${file}`; img.dataset.src = previewUrl(source); img.dataset.fullSrc = source; img.decoding = 'async';
          img.addEventListener('error', () => { img.src = source; }, { once: true });
          element.append(img);
        }
      }
      return element;
    }

    function warm(index) {
      pageElements.forEach((element, i) => {
        const media = element.querySelector('img, video');
        if (media && Math.abs(i - index) <= 3 && !media.getAttribute('src')) media.src = media.dataset.src;
      });
    }
    function updateReader() {
      if (!flip || !selected) return;
      const index = flip.getCurrentPageIndex();
      const landscape = flip.getOrientation() === 'landscape';
      const total = selected.pages.length;
      const atEnd = index === pageFiles.length - 1;
      const nextIssue = magazines.filter(mag => mag.volume > selected.volume).sort((a, b) => a.volume - b.volume)[0];
      warm(index); progress.set(selected.id, index);
      host.dataset.page = index; host.dataset.orientation = flip.getOrientation(); host.dataset.volume = selected.volume;
      modeButton.textContent = landscape ? '單頁' : '跨頁';
      modeButton.setAttribute('aria-label', landscape ? '切換單頁檢視' : '切換跨頁檢視');
      const pageWidth = flip.getBoundsRect().pageWidth;
      host.style.setProperty('--cover-shift', landscape ? `${index === 0 ? -pageWidth / 2 : index === pageFiles.length - 1 ? pageWidth / 2 : 0}px` : '0px');
      prev.disabled = index === 0;
      slider.disabled = false; modeButton.disabled = false;
      next.disabled = atEnd && !nextIssue;
      next.textContent = atEnd ? nextIssue ? '閱讀下一本 ›' : '下期待續' : '›';
      next.setAttribute('aria-label', atEnd ? nextIssue ? '閱讀下一本' : '下期待續' : '下一頁');
      slider.max = pageFiles.length - 1; slider.value = index;
      if (index >= total) status.textContent = `封底 / ${total} 頁`;
      else if (landscape && index > 0 && index + 1 < total) status.textContent = `${index + 1}–${index + 2} / ${total} 頁`;
      else status.textContent = `${index + 1} / ${total} 頁`;
      zoomButton.disabled = !pageElements[index]?.querySelector('img');
      pageElements.forEach((element, i) => element.querySelectorAll('video').forEach(video => {
        if (i === index || (landscape && index > 0 && i === index + 1)) video.play().catch(() => {}); else video.pause();
      }));
    }

    function selectIssue(mag) {
      if (flip) flip.getRender().finishAnimation();
      if (flip && selected) progress.set(selected.id, flip.getCurrentPageIndex());
      const savedPage = progress.get(mag.id) || 0;
      pageElements.forEach(element => element.querySelectorAll('video').forEach(video => video.pause()));
      selected = mag;
      title.replaceChildren(document.createTextNode(mag.title));
      const subtitle = document.createElement('span'); subtitle.textContent = `${mag.pages.length} 頁`; title.append(subtitle);
      sideButtons.forEach((button, id) => { button.classList.toggle('active', id === mag.id); button.setAttribute('aria-current', id === mag.id ? 'true' : 'false'); });
      sideButtons.get(mag.id).scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
      pageFiles = [...mag.pages];
      if (pageFiles.length % 2 === 0) pageFiles.push('BLANK');
      pageFiles.push('BRAND');
      const newElements = pageFiles.map(file => makePage(mag, file));
      if (flip) {
        flip.turnToPage(0);
        pageElements = newElements;
        flip.updateFromHtml(pageElements);
      } else {
        pageElements = newElements;
        host.replaceChildren(...pageElements);
        flip = new St.PageFlip(host, { width: 400, height: 500, size: 'stretch', minWidth: 320, maxWidth: 600, minHeight: 100, maxHeight: 750, autoSize: false, drawShadow: false, maxShadowOpacity: 0, showCover: true, usePortrait: true, flippingTime: reducedMotion() ? 1 : 550, mobileScrollSupport: true, swipeDistance: 35, showPageCorners: false, useMouseEvents: false, clickEventForward: true });
        flip.on('flip', updateReader); flip.on('changeOrientation', updateReader);
        flip.on('changeState', e => {
          if (e.data !== 'read') {
            host.style.setProperty('--cover-shift', '0px');
            [prev, next, slider, modeButton, zoomButton].forEach(control => { control.disabled = true; });
          } else updateReader();
        });
        flip.on('init', updateReader); flip.loadFromHTML(pageElements);
      }
      warm(0);
      const saved = Math.min(savedPage, pageFiles.length - 1);
      requestAnimationFrame(() => { flip.update(); flip.turnToPage(saved); updateReader(); });
    }
    function openIssue(mag) {
      document.body.classList.add('shelf-reading');
      dialog.showModal(); selectIssue(mag); closeButton.focus({ preventScroll: true });
      if (!reducedMotion()) stage.animate([{ opacity: 0, transform: 'scale(.94)' }, { opacity: 1, transform: 'scale(1)' }], { duration: 350, easing: 'cubic-bezier(.2,.8,.2,1)' });
    }
    function turn(direction) {
      if (!flip || flip.getState() !== 'read') return;
      const index = flip.getCurrentPageIndex();
      const atEnd = index === pageFiles.length - 1;
      if (direction > 0 && atEnd) {
        const nextIssue = magazines.filter(mag => mag.volume > selected.volume).sort((a, b) => a.volume - b.volume)[0];
        if (nextIssue) selectIssue(nextIssue);
      } else {
        if (flip.getOrientation() === 'portrait' && pageFiles[index + direction] === 'BLANK') {
          const target = index + direction * 2; warm(target); flip.turnToPage(target); return;
        }
        warm(index + direction * (flip.getOrientation() === 'portrait' ? 1 : 2));
        if (direction > 0) flip.flipNext(); else flip.flipPrev();
      }
    }
    function openZoom(image) {
      const img = image?.tagName === 'IMG' ? image : pageElements[flip?.getCurrentPageIndex()]?.querySelector('img');
      if (!img) return;
      zoomViewport.classList.remove('is-magnified'); zoomToggle.textContent = '＋'; zoomToggle.setAttribute('aria-label', '放大兩倍'); zoomToggle.title = '放大兩倍';
      zoomImage.src = img.dataset.fullSrc || img.src; zoom.showModal();
    }
    function toggleZoom() {
      const magnified = zoomViewport.classList.toggle('is-magnified');
      zoomToggle.textContent = magnified ? '−' : '＋';
      zoomToggle.setAttribute('aria-label', magnified ? '還原完整畫面' : '放大兩倍');
      zoomToggle.title = magnified ? '還原完整畫面' : '放大兩倍';
      requestAnimationFrame(() => { zoomViewport.scrollLeft = magnified ? (zoomViewport.scrollWidth - zoomViewport.clientWidth) / 2 : 0; zoomViewport.scrollTop = magnified ? (zoomViewport.scrollHeight - zoomViewport.clientHeight) / 2 : 0; });
    }
    dialog.addEventListener('keydown', event => {
      if (event.target.tagName === 'INPUT' || event.target.tagName === 'VIDEO') return;
      if (event.key === 'ArrowRight') { event.preventDefault(); turn(1); }
      if (event.key === 'ArrowLeft') { event.preventDefault(); turn(-1); }
    });
    dialog.addEventListener('close', () => {
      if (flip) flip.getRender().finishAnimation();
      pageElements.forEach(element => element.querySelectorAll('video').forEach(video => video.pause()));
      document.body.classList.remove('shelf-reading'); opener?.focus({ preventScroll: true });
    });
    let resizeFrame;
    const resize = new ResizeObserver(() => { cancelAnimationFrame(resizeFrame); resizeFrame = requestAnimationFrame(() => { if (dialog.open && flip) { flip.update(); updateReader(); } }); });
    resize.observe(stage);
    renderGrid();
  };
})();
