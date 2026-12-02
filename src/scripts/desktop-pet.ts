import {
  PET_ACTIONS,
  PET_ACTION_GROUPS,
  PET_ACTION_IDS,
  PET_CANVAS_HEIGHT,
  PET_CANVAS_WIDTH,
  PET_CLICK_POOL,
  PET_SCRIPT_URLS,
  type PetActionId,
} from '../data/pet-actions';

const DRAG_THRESHOLD = 5;
const LONG_PRESS_MS = 450;
const STORAGE_KEY = 'meridian.pet.v1';

interface PetI18n {
  menuTitle: string;
  random: string;
  reset: string;
  hide: string;
  restore: string;
  stageLabel: string;
  menuLabel: string;
  restoreLabel: string;
  loading: string;
  loadError: string;
}

const COPY: Record<'zh' | 'en', PetI18n> = {
  zh: {
    menuTitle: '桌面宠物',
    random: '随机动作',
    reset: '回右下角',
    hide: '隐藏角色',
    restore: '唤出宠物',
    stageLabel: '桌面宠物：左键点击随机互动，按住拖动位置，右键或长按选择动作',
    menuLabel: '桌面宠物动作菜单',
    restoreLabel: '唤出桌面宠物',
    loading: '载入中…',
    loadError: '动作加载失败',
  },
  en: {
    menuTitle: 'Desktop Pet',
    random: 'Random',
    reset: 'Reset',
    hide: 'Hide',
    restore: 'Show Pet',
    stageLabel: 'Desktop pet: click for a random reaction, drag to move, right-click or long-press for actions',
    menuLabel: 'Desktop pet actions',
    restoreLabel: 'Show desktop pet',
    loading: 'Loading…',
    loadError: 'Failed to load action',
  },
};

interface ActivePointer {
  id: number;
  pointerType: string;
  startX: number;
  startY: number;
  originLeft: number;
  originTop: number;
  dragging: boolean;
  longPressFired: boolean;
  longPressTimer: number;
}

interface PeacePetInstance {
  play(id: PetActionId): boolean;
  wave(): boolean;
  holdDrag(): void;
  releaseDrag(): void;
  destroy(): void;
}

interface PeacePetRuntime {
  mount(
    canvas: HTMLCanvasElement,
    announce?: (state: string, active: string, wanted: string | null) => void
  ): PeacePetInstance;
}

type PetWindow = Window & {
  PeacePet?: PeacePetRuntime;
  PeacePetActions?: unknown;
};

let runtimePromise: Promise<PeacePetRuntime> | null = null;

function loadClassicScript(url: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = url;
    script.async = false;
    script.onload = () => resolve();
    script.onerror = () => {
      script.remove();
      reject(new Error(`Failed to load pet script: ${url}`));
    };
    document.head.appendChild(script);
  });
}

function ensurePeacePet(): Promise<PeacePetRuntime> {
  const win = window as PetWindow;
  if (win.PeacePet) return Promise.resolve(win.PeacePet);
  if (!runtimePromise) {
    runtimePromise = (async () => {
      if (!win.PeacePetActions) await loadClassicScript(PET_SCRIPT_URLS[0]);
      if (!win.PeacePet) await loadClassicScript(PET_SCRIPT_URLS[1]);
      if (!win.PeacePet) throw new Error('PeacePet runtime did not initialize');
      return win.PeacePet;
    })().catch((err) => {
      runtimePromise = null;
      throw err;
    });
  }
  return runtimePromise;
}

function initDesktopPet() {
  const foundRoot = document.querySelector<HTMLElement>('[data-desktop-pet]');
  if (!foundRoot || foundRoot.dataset.petInitialized === 'true') return;
  const root: HTMLElement = foundRoot;
  root.dataset.petInitialized = 'true';

  const dock = root.querySelector<HTMLElement>('[data-pet-dock]')!;
  const stage = root.querySelector<HTMLButtonElement>('[data-pet-stage]')!;
  const media = root.querySelector<HTMLElement>('[data-pet-media]')!;
  const statusEl = root.querySelector<HTMLElement>('[data-pet-status]')!;
  const menu = root.querySelector<HTMLElement>('[data-pet-menu]')!;
  const menuBody = root.querySelector<HTMLElement>('[data-pet-menu-body]')!;
  const currentBadge = root.querySelector<HTMLElement>('[data-pet-current]')!;
  const randomBtn = root.querySelector<HTMLButtonElement>('[data-pet-random]')!;
  const resetBtn = root.querySelector<HTMLButtonElement>('[data-pet-reset]')!;
  const hideBtn = root.querySelector<HTMLButtonElement>('[data-pet-hide]')!;
  const restoreBtn = root.querySelector<HTMLButtonElement>('[data-pet-restore]')!;

  const actionButtons = new Map<PetActionId, HTMLButtonElement>();
  root.querySelectorAll<HTMLButtonElement>('[data-pet-action]').forEach((btn) => {
    const id = btn.dataset.petAction as PetActionId | undefined;
    if (id && id in PET_ACTIONS) actionButtons.set(id, btn);
  });

  const nonIdleActions = PET_ACTION_IDS.filter((id) => id !== 'idle');

  let locale: 'zh' | 'en' = document.documentElement.lang.startsWith('en') ? 'en' : 'zh';
  let currentAction: PetActionId = 'idle';
  let lastClickAction: PetActionId | null = null;
  let statusKey: '' | 'loading' | 'loadError' = '';
  let pet: PeacePetInstance | null = null;
  let mountVersion = 0;
  let pointer: ActivePointer | null = null;
  let lastPointerFinish = -Infinity;
  let lastLongPressAt = -Infinity;
  let hasUserPosition = false;
  let hidden = readSavedHidden();
  let stageWidth = 200;
  let stageHeight = 300;
  let posX = 0;
  let posY = 0;

  const canvas = document.createElement('canvas');
  canvas.width = PET_CANVAS_WIDTH;
  canvas.height = PET_CANVAS_HEIGHT;
  const ctx = canvas.getContext('2d');
  media.replaceChildren(canvas);

  function readSavedHidden(): boolean {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return false;
      const parsed = JSON.parse(raw) as { hidden?: unknown };
      return parsed.hidden === true;
    } catch {
      return false;
    }
  }

  function saveHidden(nextHidden: boolean) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ hidden: nextHidden }));
    } catch {
      /* 隐私模式忽略存储异常 */
    }
  }

  function actionLabel(id: PetActionId): string {
    const action = PET_ACTIONS[id];
    return locale === 'en' ? action.labelEn : action.labelZh;
  }

  function setStatus(key: '' | 'loading' | 'loadError') {
    statusKey = key;
    const text = key ? COPY[locale][key] : '';
    statusEl.textContent = text;
    statusEl.hidden = !text;
  }

  function isPetActionId(value: string): value is PetActionId {
    return value in PET_ACTIONS;
  }

  function updateActionStateUI(id: PetActionId) {
    currentAction = id;
    root.dataset.action = id;
    currentBadge.textContent = actionLabel(id);
    actionButtons.forEach((btn, key) => {
      btn.setAttribute('aria-checked', String(key === id));
    });
  }

  function handlePetState(state: string, active: string) {
    if (hidden) return;
    if (isPetActionId(active)) updateActionStateUI(active);
    if (state === 'error') {
      setStatus('loadError');
    } else {
      setStatus('');
    }
  }

  function unmountPet() {
    ++mountVersion;
    pet?.destroy();
    pet = null;
    ctx?.clearRect(0, 0, PET_CANVAS_WIDTH, PET_CANVAS_HEIGHT);
  }

  async function mountPet(initialAction?: PetActionId) {
    if (hidden) return;
    if (pet) {
      if (initialAction) pet.play(initialAction);
      return;
    }
    const token = ++mountVersion;
    try {
      const runtime = await ensurePeacePet();
      if (token !== mountVersion || hidden) return;
      pet = runtime.mount(canvas, handlePetState);
      if (pointer?.dragging) {
        pet.holdDrag();
      } else if (initialAction && initialAction !== 'idle') {
        pet.play(initialAction);
      }
    } catch (err) {
      if (token !== mountVersion || hidden) return;
      setStatus('loadError');
      console.warn('[DesktopPet]', err);
    }
  }

  function play(id: PetActionId) {
    if (hidden) return;
    if (!pet) {
      void mountPet(id);
      return;
    }
    pet.play(id);
  }

  function getLayoutMetrics() {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let targetWidth = 292;
    let margin = 8;
    let maxHeightRatio = 0.58;
    if (vw <= 640) {
      targetWidth = 152;
      margin = 10;
      maxHeightRatio = 0.46;
    } else if (vw <= 900) {
      targetWidth = 200;
      margin = 10;
      maxHeightRatio = 0.52;
    } else if (vw <= 1280) {
      targetWidth = 256;
      margin = 10;
      maxHeightRatio = 0.56;
    }
    const ratio = PET_CANVAS_HEIGHT / PET_CANVAS_WIDTH;
    const maxHeight = Math.min(vh - margin * 2, vh * maxHeightRatio);
    const maxWidth = Math.max(72, Math.min(targetWidth, vw - margin * 2, maxHeight / ratio));
    return {
      width: Math.round(maxWidth),
      height: Math.round(maxWidth * ratio),
      margin,
    };
  }

  function clampPosition(x: number, y: number, margin: number) {
    const maxX = Math.max(margin, window.innerWidth - stageWidth - margin);
    const maxY = Math.max(margin, window.innerHeight - stageHeight - margin);
    return {
      x: Math.round(Math.max(margin, Math.min(x, maxX))),
      y: Math.round(Math.max(margin, Math.min(y, maxY))),
    };
  }

  function place(x: number, y: number) {
    const { margin } = getLayoutMetrics();
    const clamped = clampPosition(x, y, margin);
    posX = clamped.x;
    posY = clamped.y;
    dock.style.left = `${posX}px`;
    dock.style.top = `${posY}px`;
    resetBtn.disabled = !hasUserPosition;
  }

  function placeDefaultCorner() {
    const { margin } = getLayoutMetrics();
    hasUserPosition = false;
    place(window.innerWidth - stageWidth - margin, window.innerHeight - stageHeight - margin);
  }

  function resize() {
    const { width, height, margin } = getLayoutMetrics();
    stageWidth = width;
    stageHeight = height;
    dock.style.setProperty('--pet-width', `${stageWidth}px`);
    dock.style.setProperty('--pet-height', `${stageHeight}px`);
    if (!hasUserPosition) {
      place(window.innerWidth - stageWidth - margin, window.innerHeight - stageHeight - margin);
    } else {
      place(posX, posY);
    }
    if (!menu.hidden) {
      positionMenu();
    }
  }

  function closeMenu(returnFocus = false) {
    if (menu.hidden) return;
    menu.hidden = true;
    stage.setAttribute('aria-expanded', 'false');
    if (returnFocus) stage.focus({ preventScroll: true });
  }

  function positionMenu() {
    const pad = 12;
    const gap = 10;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const menuW = menu.offsetWidth || 296;
    const menuH = menu.offsetHeight || 380;

    // 优先紧贴角色外侧（左 → 右），避免遮挡角色；若窄屏两侧均放不下，则置于角色上方
    const fitsLeft = posX - menuW - gap >= pad;
    const fitsRight = posX + stageWidth + gap + menuW <= vw - pad;

    let left: number;
    let top: number;
    if (fitsLeft) {
      left = posX - menuW - gap;
      top = posY + stageHeight - menuH;
    } else if (fitsRight) {
      left = posX + stageWidth + gap;
      top = posY + stageHeight - menuH;
    } else {
      left = posX + stageWidth - menuW;
      top = posY - menuH - gap;
      if (top < pad) top = posY + stageHeight + gap;
    }

    left = Math.max(pad, Math.min(left, vw - menuW - pad));
    top = Math.max(pad, Math.min(top, vh - menuH - pad));

    menu.style.left = `${Math.round(left)}px`;
    menu.style.top = `${Math.round(top)}px`;
  }

  function openMenu() {
    if (hidden) return;
    menu.hidden = false;
    stage.setAttribute('aria-expanded', 'true');
    resetBtn.disabled = !hasUserPosition;
    positionMenu();
    if (currentAction === 'idle') {
      menuBody.scrollTop = 0;
    } else {
      actionButtons.get(currentAction)?.scrollIntoView({ block: 'nearest' });
    }
  }

  function pickRandom(pool: readonly PetActionId[], avoid: PetActionId | null): PetActionId {
    if (pool.length <= 1) return pool[0];
    const candidates = avoid ? pool.filter((id) => id !== avoid) : pool;
    const list = candidates.length > 0 ? candidates : pool;
    return list[Math.floor(Math.random() * list.length)];
  }

  function playRandomClickAction() {
    const next = pickRandom(PET_CLICK_POOL, lastClickAction);
    lastClickAction = next;
    play(next);
  }

  function playRandomMenuAction() {
    const next = pickRandom(nonIdleActions, currentAction);
    play(next);
  }

  function hidePet() {
    hidden = true;
    unmountPet();
    clearPointerState();
    closeMenu(false);
    dock.hidden = true;
    restoreBtn.hidden = false;
    setStatus('');
    updateActionStateUI('idle');
    saveHidden(true);
  }

  function showPet() {
    hidden = false;
    dock.hidden = false;
    restoreBtn.hidden = true;
    saveHidden(false);
    resize();
    void mountPet();
  }

  function safeSetCapture(pointerId: number) {
    try {
      stage.setPointerCapture(pointerId);
    } catch {
      /* 忽略合成事件或非活跃指针导致的捕获异常 */
    }
  }

  function safeReleaseCapture(pointerId: number) {
    try {
      if (stage.hasPointerCapture(pointerId)) {
        stage.releasePointerCapture(pointerId);
      }
    } catch {
      /* 忽略指针已释放导致的异常 */
    }
  }

  function clearPointerState() {
    if (!pointer) return;
    window.clearTimeout(pointer.longPressTimer);
    safeReleaseCapture(pointer.id);
    pointer = null;
    root.classList.remove('is-dragging');
  }

  stage.addEventListener('pointerdown', (event) => {
    if (pointer) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;

    event.preventDefault();
    closeMenu(false);

    const isTouchLike = event.pointerType !== 'mouse';
    const currentPointer: ActivePointer = {
      id: event.pointerId,
      pointerType: event.pointerType,
      startX: event.clientX,
      startY: event.clientY,
      originLeft: posX,
      originTop: posY,
      dragging: false,
      longPressFired: false,
      longPressTimer: 0,
    };

    if (isTouchLike) {
      currentPointer.longPressTimer = window.setTimeout(() => {
        if (!pointer || pointer.id !== currentPointer.id || pointer.dragging) return;
        pointer.longPressFired = true;
        lastLongPressAt = performance.now();
        safeReleaseCapture(pointer.id);
        openMenu();
      }, LONG_PRESS_MS);
    }

    pointer = currentPointer;
    safeSetCapture(event.pointerId);
  });

  stage.addEventListener('pointermove', (event) => {
    if (!pointer || pointer.id !== event.pointerId || pointer.longPressFired) return;
    const dx = event.clientX - pointer.startX;
    const dy = event.clientY - pointer.startY;
    if (!pointer.dragging && Math.hypot(dx, dy) >= DRAG_THRESHOLD) {
      window.clearTimeout(pointer.longPressTimer);
      pointer.dragging = true;
      hasUserPosition = true;
      root.classList.add('is-dragging');
      pet?.holdDrag();
    }
    if (pointer.dragging) {
      event.preventDefault();
      place(pointer.originLeft + dx, pointer.originTop + dy);
    }
  });

  function finishPointer(event: PointerEvent, cancelled: boolean) {
    if (!pointer || pointer.id !== event.pointerId) return;
    const { dragging, longPressFired } = pointer;
    lastPointerFinish = performance.now();
    clearPointerState();

    if (longPressFired) return;
    if (dragging) {
      pet?.releaseDrag();
      return;
    }
    if (!cancelled) playRandomClickAction();
  }

  stage.addEventListener('pointerup', (event) => finishPointer(event, false));
  stage.addEventListener('pointercancel', (event) => finishPointer(event, true));
  stage.addEventListener('lostpointercapture', (event) => finishPointer(event, true));
  stage.addEventListener('dragstart', (event) => event.preventDefault());

  stage.addEventListener('click', (event) => {
    if (event.detail === 0 && !pointer && performance.now() - lastPointerFinish > 350) {
      playRandomClickAction();
    }
  });

  stage.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (pointer?.dragging) return;
    if (performance.now() - lastLongPressAt < 700) return;
    openMenu();
  });

  stage.addEventListener('keydown', (event) => {
    if ((event.shiftKey && event.key === 'F10') || event.key === 'ContextMenu') {
      event.preventDefault();
      openMenu();
    }
  });

  randomBtn.addEventListener('click', () => {
    closeMenu(false);
    playRandomMenuAction();
  });

  resetBtn.addEventListener('click', () => {
    closeMenu(false);
    placeDefaultCorner();
  });

  hideBtn.addEventListener('click', () => {
    hidePet();
    restoreBtn.focus({ preventScroll: true });
  });

  restoreBtn.addEventListener('click', () => {
    showPet();
    stage.focus({ preventScroll: true });
  });

  actionButtons.forEach((btn, id) => {
    btn.addEventListener('click', () => {
      closeMenu(false);
      play(id);
      stage.focus({ preventScroll: true });
    });
  });

  window.addEventListener('blur', () => {
    if (!pointer?.dragging) return;
    clearPointerState();
    pet?.releaseDrag();
  });

  document.addEventListener('pointerdown', (event) => {
    if (menu.hidden) return;
    const target = event.target as Node | null;
    if (target && !menu.contains(target) && !stage.contains(target)) {
      closeMenu(false);
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !menu.hidden) {
      event.preventDefault();
      closeMenu(true);
    }
  });

  function syncLocale() {
    locale = document.documentElement.lang.startsWith('en') ? 'en' : 'zh';
    const text = COPY[locale];
    root.querySelectorAll<HTMLElement>('[data-pet-i18n]').forEach((el) => {
      const key = el.dataset.petI18n as keyof PetI18n | undefined;
      if (key && key in text) el.textContent = text[key];
    });
    stage.setAttribute('aria-label', text.stageLabel);
    menu.setAttribute('aria-label', text.menuLabel);
    restoreBtn.setAttribute('aria-label', text.restoreLabel);
    PET_ACTION_GROUPS.forEach((group) => {
      const titleEl = root.querySelector<HTMLElement>(`[data-pet-group-title="${group.id}"]`);
      if (titleEl) titleEl.textContent = locale === 'en' ? group.labelEn : group.labelZh;
    });
    actionButtons.forEach((btn, id) => {
      btn.textContent = actionLabel(id);
    });
    currentBadge.textContent = actionLabel(currentAction);
    if (statusKey) setStatus(statusKey);
  }

  document.addEventListener('astro:before-swap', () => {
    closeMenu(false);
  });

  document.addEventListener('astro:page-load', () => {
    syncLocale();
    resize();
  });

  window.addEventListener('resize', resize);

  syncLocale();
  root.hidden = false;
  if (hidden) {
    dock.hidden = true;
    restoreBtn.hidden = false;
  } else {
    dock.hidden = false;
    restoreBtn.hidden = true;
    resize();
    void mountPet();
  }
}

initDesktopPet();
