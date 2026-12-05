// ========================================
// 一块游戏 MOD 库 - N网 (Nexus Mods) 排列框架
// 特性：前置引擎 / 独立 MOD / MOD 合集三分区、双栏筛选边栏、网格/列表视图切换、
//      前置依赖直达、合集清单展示、按需懒加载、URL Hash 路由、缩略图 + 全屏灯箱、ModTogether 客户端桥接
// ========================================

const isEmbeddedInModTogether =
    window.self !== window.top ||
    new URLSearchParams(window.location.search).get('embed') === 'modtogether';

if (isEmbeddedInModTogether) {
    document.body.classList.add('modtogether-embed');
}

const SITE_TO_CLIENT_GAME_ID = {
    'resident-evil-2': 're2r',
    'resident-evil-3': 're3r',
    'resident-evil-4': 're4r',
    'resident-evil-7': 're7',
    'resident-evil-8': 're8',
    'resident-evil-9': 're9',
    'elden-ring': 'eldenring',
    'the-witcher-3': 'witcher3',
    'cyberpunk-2077': 'cyberpunk2077',
    'stellar-blade': 'stellar_blade',
    'black-myth-wukong': 'wukong',
    'final-fantasy-7-remake': 'ff7r',
    'monster-hunter-wilds': 'mhwilds',
    'monster-hunter-world': 'mhw',
    'phantom-blade-zero': 'phantombladezero',
    'kcd2': 'kcd2',
    'silksong': 'silksong',
    'skyrim': 'skyrimse',
    'red-dead-redemption-2': 'rdr2'
};

const TYPE_META = {
    engine: {
        label: '前置引擎',
        icon: 'fa-cogs',
        order: 0,
        badgeClass: 'bg-amber-500/20 text-amber-300 border border-amber-400/40',
        cardBadgeClass: 'bg-amber-500/90 text-slate-950'
    },
    standalone: {
        label: '独立 MOD',
        icon: 'fa-puzzle-piece',
        order: 1,
        badgeClass: 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40',
        cardBadgeClass: 'bg-emerald-500/90 text-slate-950'
    },
    collection: {
        label: 'MOD 合集',
        icon: 'fa-cubes',
        order: 2,
        badgeClass: 'bg-purple-500/20 text-purple-300 border border-purple-400/40',
        cardBadgeClass: 'bg-purple-500/90 text-white'
    }
};

let allGames = [];
const GAMES_PER_PAGE = 12;
let currentLobbyPage = 1;
const modsCache = new Map(); // gameId -> Mod[]
let currentGame = null;
let currentGameMods = [];
let activeModType = 'all';   // 'all' | 'engine' | 'standalone' | 'collection'
let activeModTag = 'all';
let activeSort = 'default';  // 'default' | 'title-asc' | 'title-desc'
let activeViewMode = 'grid'; // 'grid' | 'list'
let directOnly = false;

let currentMod = null;
let currentImgs = [];
let currentImgIdx = 0;

function escapeHtml(str) {
    if (!str) return '';
    return String(str).replace(/[&<>"]/g, (m) => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'
    }[m]));
}
window.escapeHtml = escapeHtml;

function notifyToast(text, type = 'success') {
    if (typeof window.showToast === 'function') window.showToast(text, type);
}

// 统一解析 MOD 类型（兼容中英文别名，未配置时默认归类为 standalone 独立 MOD）
function getModType(mod) {
    const raw = String(mod?.type || mod?.category || '').trim().toLowerCase();
    if (['engine', 'prerequisite', 'framework', 'tool', '前置', '前置引擎', '引擎', '框架', '必备前置'].includes(raw)) {
        return 'engine';
    }
    if (['collection', 'pack', 'bundle', '合集', '整合包', 'mod合集', '懒人包'].includes(raw)) {
        return 'collection';
    }
    return 'standalone';
}

// 获取 MOD 标签列表（兼容 tag 或 tags）
function getModTags(mod) {
    if (Array.isArray(mod?.tags)) return mod.tags.map((t) => String(t).trim()).filter(Boolean);
    if (typeof mod?.tag === 'string' && mod.tag.trim()) return [mod.tag.trim()];
    return [];
}

// 获取前置依赖列表（兼容数组或字符串）
function getModRequires(mod) {
    if (Array.isArray(mod?.requires)) return mod.requires.map((r) => String(r).trim()).filter(Boolean);
    if (typeof mod?.requires === 'string' && mod.requires.trim()) return [mod.requires.trim()];
    return [];
}

// 获取合集包含项（兼容数组）
function getModIncludes(mod) {
    if (Array.isArray(mod?.includes)) return mod.includes.map((i) => String(i).trim()).filter(Boolean);
    return [];
}

// ========== 加载游戏列表 ==========
async function loadGamesList() {
    const loadingEl = document.getElementById('loading-state');
    try {
        const res = await fetch('data/games.json', { cache: 'no-cache' });
        if (!res.ok) throw new Error('加载游戏列表失败');
        allGames = await res.json();

        loadingEl?.classList.add('hidden');
        renderLobbyGames();
        syncViewFromHash();
    } catch (err) {
        console.error(err);
        if (loadingEl) {
            loadingEl.innerHTML = '<p class="text-red-400">加载游戏列表失败，请刷新重试</p>';
        }
    }
}

// 按需懒加载指定游戏的 MOD 数据（带内存缓存）
async function fetchModsForGame(gameId) {
    if (modsCache.has(gameId)) return modsCache.get(gameId);
    try {
        const res = await fetch(`data/mods/${gameId}.json`, { cache: 'no-cache' });
        const data = res.ok ? await res.json() : [];
        const list = Array.isArray(data) ? data : [];
        modsCache.set(gameId, list);
        return list;
    } catch {
        modsCache.set(gameId, []);
        return [];
    }
}

// ========== 方案 C：首次进入游戏 MOD 专区弹窗确认（仅提示一次） ==========
function maybeShowFirstVisitNotice() {
    try {
        if (localStorage.getItem('gt_mod_notice_ack') === '1') return;
    } catch {}
    if (document.getElementById('mod-first-notice-modal')) return;

    const modal = document.createElement('div');
    modal.id = 'mod-first-notice-modal';
    modal.className = 'fixed inset-0 z-[75]';
    modal.innerHTML = `
        <div class="absolute inset-0 bg-black/80 backdrop-blur-sm"></div>
        <div class="relative h-full flex items-center justify-center p-4 pointer-events-none">
            <div class="glass-effect rounded-2xl w-full max-w-lg p-6 pointer-events-auto relative border border-amber-500/30 shadow-2xl modal-enter">
                <div class="flex items-center gap-3 mb-4">
                    <div class="w-11 h-11 rounded-xl bg-amber-500/15 border border-amber-400/35 flex items-center justify-center shrink-0">
                        <i class="fa fa-exclamation-triangle text-xl text-amber-400"></i>
                    </div>
                    <div>
                        <h3 class="text-lg font-extrabold text-white">MOD 使用须知与风险提示</h3>
                        <p class="text-xs text-gray-400">首次浏览 MOD 专区请花 10 秒阅读，之后不再弹出</p>
                    </div>
                </div>
                <div class="space-y-2.5 text-xs leading-relaxed text-gray-300 mb-6">
                    <div class="rounded-lg bg-[#0d1017]/90 border border-white/[0.07] p-3">
                        <strong class="text-amber-300">1. 版本与配置兼容：</strong>MOD 对游戏版本号（DX11 / DX12 光追版、正版 / 学习版）及电脑环境敏感，不同配置或游戏更新后可能导致 MOD 失效、画面异常或游戏无法运行。
                    </div>
                    <div class="rounded-lg bg-[#0d1017]/90 border border-white/[0.07] p-3">
                        <strong class="text-amber-300">2. 前置与冲突原则：</strong>带「前置引擎」的游戏须先安装并开启前置；替换同一角色服装或道具的 MOD 每次只开 1 套，切勿盲目全开。
                    </div>
                    <div class="rounded-lg bg-[#0d1017]/90 border border-white/[0.07] p-3">
                        <strong class="text-amber-300">3. 操作门槛与备份：</strong>使用 MOD 需具备一定电脑操作基础，安装前建议<strong class="text-white">备份游戏存档</strong>，搭配「一块游戏盒子」可随时一键关闭还原纯净版。
                    </div>
                    <div class="rounded-lg bg-[#0d1017]/90 border border-white/[0.07] p-3">
                        <strong class="text-amber-300">4. 免责声明：</strong>本站资源仅供个人学习交流，因环境差异或操作不当导致的存档损坏及运行异常需自行承担。
                    </div>
                </div>
                <button type="button" id="ack-mod-notice-btn" class="w-full py-2.5 rounded-xl bg-[#da8e35] hover:bg-amber-400 text-slate-950 font-extrabold text-sm transition">
                    我已知晓，继续浏览
                </button>
            </div>
        </div>
    `;
    document.body.appendChild(modal);
    document.getElementById('ack-mod-notice-btn')?.addEventListener('click', () => {
        try { localStorage.setItem('gt_mod_notice_ack', '1'); } catch {}
        modal.remove();
    });
}

// ========== 未上架游戏「正在开发中」提示弹窗 ==========
function openGameComingSoonModal(game) {
    document.getElementById('game-coming-soon-modal')?.remove();
    const modal = document.createElement('div');
    modal.id = 'game-coming-soon-modal';
    modal.className = 'fixed inset-0 z-[75]';
    modal.innerHTML = `
        <div class="absolute inset-0 bg-black/80 backdrop-blur-sm" id="coming-soon-backdrop"></div>
        <div class="relative h-full flex items-center justify-center p-4 pointer-events-none">
            <div class="glass-effect rounded-2xl w-full max-w-sm p-6 text-center pointer-events-auto relative border border-white/15 shadow-2xl modal-enter">
                <button type="button" id="close-coming-soon-x" class="absolute top-4 right-4 text-gray-400 hover:text-white transition"><i class="fa fa-times text-lg"></i></button>
                <div class="w-14 h-14 mx-auto mb-4 rounded-2xl bg-amber-500/15 border border-amber-400/35 flex items-center justify-center">
                    <i class="fa fa-wrench text-2xl text-amber-400"></i>
                </div>
                ${game?.title ? `<span class="inline-block px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-white/10 text-amber-300 border border-white/10 mb-2">${escapeHtml(game.title)}</span>` : ''}
                <h3 class="text-lg font-extrabold text-white mb-2">正在开发中</h3>
                <p class="text-sm text-gray-300 leading-relaxed mb-5">正在开发中，如需加快进度，可联系博主</p>
                <div class="flex items-center justify-between bg-[#0a0c10]/80 border border-white/10 rounded-xl px-4 py-2.5 mb-5">
                    <div class="flex items-center gap-2 text-sm">
                        <i class="fa fa-weixin text-green-400 text-lg"></i>
                        <span class="font-mono font-bold text-white">GameTogether1</span>
                    </div>
                    <button type="button" id="coming-soon-copy-wx" class="px-3 py-1 rounded-lg bg-green-600 hover:bg-green-500 text-xs font-medium text-white transition">复制微信</button>
                </div>
                <button type="button" id="close-coming-soon-ok" class="w-full py-2.5 rounded-xl bg-[#da8e35] hover:bg-amber-400 text-slate-950 font-extrabold text-sm transition">我知道了</button>
            </div>
        </div>
    `;
    document.body.appendChild(modal);
    const close = () => modal.remove();
    document.getElementById('close-coming-soon-x')?.addEventListener('click', close);
    document.getElementById('close-coming-soon-ok')?.addEventListener('click', close);
    document.getElementById('coming-soon-backdrop')?.addEventListener('click', close);
    document.getElementById('coming-soon-copy-wx')?.addEventListener('click', () => {
        copyTextReliably('GameTogether1', '已复制博主微信号：GameTogether1');
    });
}

// ========== URL Hash 路由（跳转全程保持原滚动位置） ==========
function restoreScrollPosition(y) {
    if (typeof y !== 'number' || Number.isNaN(y)) return;
    window.scrollTo({ top: y, behavior: 'instant' });
    requestAnimationFrame(() => window.scrollTo({ top: y, behavior: 'instant' }));
}

function navigateToLobby() {
    const prevScrollY = window.scrollY;
    if (window.location.hash) {
        history.pushState(null, '', window.location.pathname + window.location.search);
    }
    showLobbyView(prevScrollY);
}

function navigateToGame(gameId) {
    const game = allGames.find((g) => g.id === gameId);
    if (game && !(game.modCount > 0)) {
        openGameComingSoonModal(game);
        return;
    }
    const prevScrollY = window.scrollY;
    const targetHash = `#game=${encodeURIComponent(gameId)}`;
    if (window.location.hash !== targetHash) {
        history.pushState(null, '', targetHash);
    }
    openGameModsView(gameId, prevScrollY);
}

function syncViewFromHash() {
    const prevScrollY = window.scrollY;
    const hash = window.location.hash || '';
    const match = hash.match(/^#game=(.+)$/);
    if (match) {
        const gameId = decodeURIComponent(match[1]);
        const game = allGames.find((g) => g.id === gameId);
        if (game) {
            if (!(game.modCount > 0)) {
                showLobbyView(prevScrollY);
                openGameComingSoonModal(game);
                return;
            }
            openGameModsView(gameId, prevScrollY);
            return;
        }
    }
    showLobbyView(prevScrollY);
}

// ========== 视图切换：游戏大厅 ↔ 单游戏 N网中心 ==========
function showLobbyView(targetScrollY = null) {
    currentGame = null;
    currentGameMods = [];
    activeModType = 'all';
    activeModTag = 'all';
    document.getElementById('games-lobby-view')?.classList.remove('hidden');
    document.getElementById('game-mods-view')?.classList.add('hidden');
    const hdrBack = document.getElementById('header-back-lobby-btn');
    if (hdrBack) { hdrBack.classList.add('hidden'); hdrBack.classList.remove('inline-flex'); }
    restoreScrollPosition(targetScrollY);
}

function syncTypeButtonsUI() {
    document.querySelectorAll('#nexus-type-tabs .nexus-tab').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.type === activeModType);
    });
    document.querySelectorAll('#sidebar-type-list .sidebar-cat-btn').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.type === activeModType);
    });
}

function setActiveModType(type) {
    const prevScrollY = window.scrollY;
    activeModType = type || 'all';
    syncTypeButtonsUI();
    updateEngineBanner();
    applyGameModFilters();
    restoreScrollPosition(prevScrollY);
}

function updateTypeCounts(mods) {
    const counts = { all: mods.length, engine: 0, standalone: 0, collection: 0 };
    mods.forEach((m) => { counts[getModType(m)]++; });

    ['all', 'engine', 'standalone', 'collection'].forEach((k) => {
        const tabEl = document.getElementById(`tab-count-${k}`);
        const sideEl = document.getElementById(`side-count-${k}`);
        if (tabEl) tabEl.textContent = String(counts[k]);
        if (sideEl) sideEl.textContent = String(counts[k]);
    });

    const statsEl = document.getElementById('active-game-stats');
    if (statsEl) {
        statsEl.innerHTML = `
            <span class="px-2.5 py-0.5 rounded-full bg-white/10 text-gray-200 border border-white/10">总计 <strong class="text-white font-mono">${counts.all}</strong></span>
            <span class="px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-400/25">前置引擎 <strong class="font-mono">${counts.engine}</strong></span>
            <span class="px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-400/25">独立 MOD <strong class="font-mono">${counts.standalone}</strong></span>
            <span class="px-2.5 py-0.5 rounded-full bg-purple-500/15 text-purple-300 border border-purple-400/25">MOD 合集 <strong class="font-mono">${counts.collection}</strong></span>
        `;
    }
}

function updateEngineBanner() {
    const banner = document.getElementById('engine-banner');
    const quickList = document.getElementById('engine-quick-list');
    if (!banner || !quickList) return;

    const engines = currentGameMods.filter((m) => getModType(m) === 'engine');
    // 仅在有前置引擎且当前不在纯前置引擎/合集视图时提示
    if (!engines.length || activeModType === 'engine') {
        banner.classList.add('hidden');
        return;
    }

    quickList.innerHTML = '';
    engines.slice(0, 4).forEach((eng) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/40 text-xs font-semibold text-amber-200 transition';
        btn.innerHTML = `<i class="fa fa-download text-[11px]"></i><span>${escapeHtml(eng.title)}</span>`;
        btn.addEventListener('click', () => {
            if (typeof window.checkMemberAndAccess === 'function' && !window.checkMemberAndAccess()) return;
            openModDetailModal(eng, currentGame);
        });
        quickList.appendChild(btn);
    });

    banner.classList.remove('hidden');
}

async function openGameModsView(gameId, targetScrollY = null) {
    const game = allGames.find((g) => g.id === gameId);
    if (!game) { showLobbyView(targetScrollY); return; }

    currentGame = game;
    activeModType = 'all';
    activeModTag = 'all';
    activeSort = 'default';
    directOnly = false;

    document.getElementById('active-game-bg').src = game.heroImage || game.image || '';
    document.getElementById('active-game-cover').src = game.image || '';
    document.getElementById('active-game-title').textContent = game.title;
    const bcTitle = document.getElementById('breadcrumb-game-title');
    if (bcTitle) bcTitle.textContent = game.title;
    const hdrBack = document.getElementById('header-back-lobby-btn');
    if (hdrBack) { hdrBack.classList.remove('hidden'); hdrBack.classList.add('inline-flex'); }
    document.getElementById('active-game-stats').innerHTML = '<span class="text-gray-400">正在加载 MOD 数据...</span>';

    const filterInput = document.getElementById('game-mod-filter');
    if (filterInput) filterInput.value = '';
    const sortSelect = document.getElementById('game-mod-sort');
    if (sortSelect) sortSelect.value = 'default';
    const directCheckbox = document.getElementById('filter-direct-only');
    if (directCheckbox) directCheckbox.checked = false;

    syncTypeButtonsUI();
    document.getElementById('engine-banner')?.classList.add('hidden');
    document.getElementById('sidebar-tags-card')?.classList.add('hidden');

    const grid = document.getElementById('mods-grid');
    if (grid) {
        grid.className = 'grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4';
        grid.innerHTML = '<div class="col-span-full py-16 text-center text-gray-400"><i class="fa fa-spinner fa-spin text-2xl text-amber-400 mb-2"></i><p class="text-xs">加载 MOD 列表中...</p></div>';
    }

    document.getElementById('games-lobby-view')?.classList.add('hidden');
    document.getElementById('game-mods-view')?.classList.remove('hidden');
    restoreScrollPosition(targetScrollY);
    maybeShowFirstVisitNotice();

    const mods = await fetchModsForGame(gameId);
    if (currentGame?.id !== gameId) return;

    currentGameMods = mods;
    updateTypeCounts(mods);
    updateEngineBanner();
    renderGameModTags(mods);
    applyGameModFilters();
    restoreScrollPosition(targetScrollY);
}

// ========== 渲染大厅 2:3 高清竖版游戏海报卡片（每页 12 款 + 翻页） ==========
function renderLobbyGames() {
    const grid = document.getElementById('games-grid');
    const paginationEl = document.getElementById('games-pagination');
    if (!grid) return;

    const totalMods = allGames.reduce((sum, g) => sum + (g.realModCount ?? g.modCount ?? 0), 0);
    const statGamesEl = document.getElementById('stat-total-games');
    const statModsEl = document.getElementById('stat-total-mods');
    if (statGamesEl) statGamesEl.textContent = String(allGames.length);
    if (statModsEl) statModsEl.textContent = totalMods.toLocaleString('en-US');

    const totalPages = Math.max(1, Math.ceil(allGames.length / GAMES_PER_PAGE));
    if (currentLobbyPage > totalPages) currentLobbyPage = totalPages;
    if (currentLobbyPage < 1) currentLobbyPage = 1;

    const start = (currentLobbyPage - 1) * GAMES_PER_PAGE;
    const pageGames = allGames.slice(start, start + GAMES_PER_PAGE);

    grid.innerHTML = pageGames.map((game) => {
        const hasMods = (game.modCount || 0) > 0;
        const badgeHtml = hasMods
            ? ''
            : `<span class="absolute top-2.5 right-2.5 px-2 py-0.5 rounded text-[10px] font-medium bg-black/70 text-gray-400 border border-white/10 backdrop-blur-sm">待收录</span>`;
        return `
        <div class="game-card cursor-pointer group" data-game-id="${escapeHtml(game.id)}">
            <div class="relative aspect-[2/3] bg-[#0d1017] overflow-hidden">
                <img src="${escapeHtml(game.image)}" alt="${escapeHtml(game.title)}" loading="lazy"
                     class="w-full h-full object-cover object-center group-hover:scale-105 transition-transform duration-500 ${hasMods ? '' : 'opacity-85 group-hover:opacity-100'}">
                <div class="game-card-scrim absolute inset-0"></div>
                ${badgeHtml}
                <div class="absolute inset-x-0 bottom-0 p-3.5">
                    <h3 class="text-sm md:text-base font-extrabold text-white group-hover:text-amber-300 transition-colors leading-snug line-clamp-2">${escapeHtml(game.title)}</h3>
                </div>
            </div>
        </div>
    `;
    }).join('');

    grid.querySelectorAll('.game-card').forEach((card) => {
        card.addEventListener('click', () => navigateToGame(card.dataset.gameId));
    });

    if (!paginationEl) return;
    if (totalPages <= 1) {
        paginationEl.classList.add('hidden');
        paginationEl.innerHTML = '';
        return;
    }

    paginationEl.classList.remove('hidden');
    paginationEl.innerHTML = '';

    const goToPage = (p) => {
        const prevScrollY = window.scrollY;
        currentLobbyPage = p;
        renderLobbyGames();
        window.scrollTo({ top: prevScrollY, behavior: 'instant' });
    };

    const prevBtn = document.createElement('button');
    prevBtn.type = 'button';
    prevBtn.disabled = currentLobbyPage === 1;
    prevBtn.className = 'px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#12151c] border border-white/10 text-gray-300 hover:border-amber-500/60 hover:text-white disabled:opacity-35 disabled:cursor-not-allowed transition';
    prevBtn.innerHTML = '<i class="fa fa-angle-left mr-1"></i>上一页';
    prevBtn.addEventListener('click', () => goToPage(currentLobbyPage - 1));
    paginationEl.appendChild(prevBtn);

    for (let p = 1; p <= totalPages; p++) {
        const btn = document.createElement('button');
        btn.type = 'button';
        const active = p === currentLobbyPage;
        btn.className = active
            ? 'w-9 h-9 rounded-lg text-xs font-extrabold bg-[#da8e35] text-slate-950 shadow transition'
            : 'w-9 h-9 rounded-lg text-xs font-semibold bg-[#12151c] border border-white/10 text-gray-300 hover:border-amber-500/60 hover:text-white transition';
        btn.textContent = String(p);
        btn.addEventListener('click', () => goToPage(p));
        paginationEl.appendChild(btn);
    }

    const nextBtn = document.createElement('button');
    nextBtn.type = 'button';
    nextBtn.disabled = currentLobbyPage === totalPages;
    nextBtn.className = 'px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#12151c] border border-white/10 text-gray-300 hover:border-amber-500/60 hover:text-white disabled:opacity-35 disabled:cursor-not-allowed transition';
    nextBtn.innerHTML = '下一页<i class="fa fa-angle-right ml-1"></i>';
    nextBtn.addEventListener('click', () => goToPage(currentLobbyPage + 1));
    paginationEl.appendChild(nextBtn);

    const info = document.createElement('span');
    info.className = 'w-full sm:w-auto text-center sm:ml-3 text-xs text-gray-500 font-mono';
    info.textContent = `第 ${currentLobbyPage} / ${totalPages} 页 · 共 ${allGames.length} 款游戏`;
    paginationEl.appendChild(info);
}

// ========== 侧边栏细分类标签 ==========
function renderGameModTags(mods) {
    const card = document.getElementById('sidebar-tags-card');
    const wrap = document.getElementById('game-mod-tags');
    const resetBtn = document.getElementById('reset-tag-btn');
    if (!card || !wrap) return;

    const tagSet = new Set();
    mods.forEach((m) => getModTags(m).forEach((t) => tagSet.add(t)));
    const tags = Array.from(tagSet);

    if (!tags.length) {
        card.classList.add('hidden');
        return;
    }

    card.classList.remove('hidden');
    resetBtn?.classList.toggle('hidden', activeModTag === 'all');
    wrap.innerHTML = '';

    tags.forEach((tag) => {
        const active = activeModTag === tag;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = active
            ? 'px-2.5 py-1 rounded-md text-[11px] font-bold bg-amber-500 text-slate-950 transition'
            : 'px-2.5 py-1 rounded-md text-[11px] font-medium bg-white/5 hover:bg-white/15 text-gray-300 border border-white/10 transition';
        btn.textContent = tag;
        btn.addEventListener('click', () => {
            activeModTag = active ? 'all' : tag;
            renderGameModTags(mods);
            applyGameModFilters();
        });
        wrap.appendChild(btn);
    });
}

// ========== 筛选 + 排序 + 渲染 ==========
function applyGameModFilters() {
    if (!currentGame) return;
    const q = (document.getElementById('game-mod-filter')?.value || '').trim().toLowerCase();

    let list = currentGameMods.slice();

    if (activeModType !== 'all') {
        list = list.filter((m) => getModType(m) === activeModType);
    }
    if (activeModTag !== 'all') {
        list = list.filter((m) => getModTags(m).includes(activeModTag));
    }
    if (directOnly) {
        list = list.filter((m) => Boolean(m.downloadUrl || m.directUrl));
    }
    if (q) {
        list = list.filter((m) =>
            (m.title || '').toLowerCase().includes(q) ||
            (m.description || '').toLowerCase().includes(q) ||
            getModTags(m).some((t) => t.toLowerCase().includes(q))
        );
    }

    if (activeSort === 'default') {
        // N网风格：全部视图下默认将前置引擎置顶，再显示独立 MOD 与合集
        list.sort((a, b) => TYPE_META[getModType(a)].order - TYPE_META[getModType(b)].order);
    } else if (activeSort === 'title-asc') {
        list.sort((a, b) => (a.title || '').localeCompare(b.title || '', 'zh-CN'));
    } else if (activeSort === 'title-desc') {
        list.sort((a, b) => (b.title || '').localeCompare(a.title || '', 'zh-CN'));
    }

    const summaryEl = document.getElementById('mods-result-summary');
    if (summaryEl) {
        const typeLabel = activeModType === 'all' ? '全部资源' : TYPE_META[activeModType].label;
        summaryEl.textContent = `当前分类：${typeLabel} · 显示 ${list.length} / ${currentGameMods.length} 项`;
    }

    renderModsList(list, currentGame);
}

function createModCardElement(mod, game) {
    const typeKey = getModType(mod);
    const meta = TYPE_META[typeKey];
    const hasDirect = Boolean(mod.downloadUrl || mod.directUrl);
    const tags = getModTags(mod);
    const requires = getModRequires(mod);

    const openDetail = () => {
        if (typeof window.checkMemberAndAccess === 'function' && !window.checkMemberAndAccess()) return;
        openModDetailModal(mod, game);
    };

    if (activeViewMode === 'list') {
        const row = document.createElement('div');
        row.className = 'mod-row cursor-pointer group items-center';
        row.dataset.type = typeKey;
        row.innerHTML = `
            <div class="relative w-32 sm:w-40 aspect-[16/10] rounded-lg overflow-hidden bg-slate-950 shrink-0">
                <img src="${escapeHtml(mod.previewImage)}" alt="${escapeHtml(mod.title)}" loading="lazy"
                     class="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300">
            </div>
            <div class="min-w-0 flex-1 space-y-1.5">
                <div class="flex flex-wrap items-center gap-1.5">
                    <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold ${meta.badgeClass}">
                        <i class="fa ${meta.icon}"></i>${meta.label}
                    </span>
                    ${requires.length ? `<span class="px-2 py-0.5 rounded text-[10px] bg-amber-500/10 text-amber-300 border border-amber-400/25"><i class="fa fa-link mr-1"></i>需前置</span>` : ''}
                    ${hasDirect ? '<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-400/30">⚡ 一键导入</span>' : ''}
                    ${mod.version ? `<span class="text-[10px] font-mono text-gray-400">${escapeHtml(mod.version)}</span>` : ''}
                </div>
                <h4 class="mod-title text-sm md:text-base font-bold text-white truncate transition-colors">${escapeHtml(mod.title)}</h4>
                <p class="text-xs text-gray-400 line-clamp-2">${escapeHtml(mod.description || '点击查看 MOD 详情与网盘资源')}</p>
                ${tags.length ? `<div class="flex flex-wrap gap-1 pt-0.5">${tags.slice(0, 4).map((t) => `<span class="px-1.5 py-0.5 rounded bg-white/5 text-[10px] text-gray-400">${escapeHtml(t)}</span>`).join('')}</div>` : ''}
            </div>
            <div class="hidden sm:flex items-center text-gray-500 group-hover:text-amber-400 pl-2">
                <i class="fa fa-angle-right text-lg"></i>
            </div>
        `;
        row.addEventListener('click', openDetail);
        return row;
    }

    const card = document.createElement('div');
    card.className = 'mod-card cursor-pointer group flex flex-col';
    card.dataset.type = typeKey;
    card.innerHTML = `
        <div class="relative aspect-[16/10] bg-slate-950 overflow-hidden">
            <img src="${escapeHtml(mod.previewImage)}" alt="${escapeHtml(mod.title)}" loading="lazy"
                 class="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300">
            <span class="absolute top-2.5 left-2.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold shadow ${meta.cardBadgeClass}">
                <i class="fa ${meta.icon}"></i>${meta.label}
            </span>
            <div class="absolute top-2.5 right-2.5 flex items-center gap-1">
                ${hasDirect ? '<span class="px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-500/95 text-slate-950 shadow">一键导入</span>' : ''}
            </div>
            ${requires.length ? '<span class="absolute bottom-2 right-2 px-2 py-0.5 rounded text-[10px] font-medium bg-black/75 text-amber-300 border border-amber-400/35 backdrop-blur-sm"><i class="fa fa-link mr-1"></i>需前置引擎</span>' : ''}
        </div>
        <div class="p-3.5 flex-1 flex flex-col">
            <h4 class="mod-title text-sm font-bold text-white line-clamp-1 transition-colors mb-1" title="${escapeHtml(mod.title)}">${escapeHtml(mod.title)}</h4>
            <p class="text-xs text-gray-400 line-clamp-2 flex-1 leading-relaxed">${escapeHtml(mod.description || '点击查看 MOD 详情与网盘资源')}</p>
            ${(tags.length || mod.version || mod.size) ? `
                <div class="mt-3 pt-2.5 border-t border-white/5 flex items-center justify-between gap-2 text-[10px] text-gray-400">
                    <div class="flex flex-wrap gap-1 truncate">
                        ${tags.slice(0, 2).map((t) => `<span class="px-1.5 py-0.5 rounded bg-white/5 text-gray-300">${escapeHtml(t)}</span>`).join('')}
                    </div>
                    <span class="font-mono shrink-0 text-gray-500">${escapeHtml([mod.version, mod.size].filter(Boolean).join(' · '))}</span>
                </div>
            ` : ''}
        </div>
    `;
    card.addEventListener('click', openDetail);
    return card;
}

function renderModsList(mods, game) {
    const grid = document.getElementById('mods-grid');
    if (!grid) return;

    grid.className = activeViewMode === 'list'
        ? 'flex flex-col gap-3'
        : 'grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4';

    grid.innerHTML = '';
    if (!mods.length) {
        const emptyHint = activeModType === 'engine'
            ? '当前游戏暂未收录「前置引擎」资源'
            : activeModType === 'collection'
                ? '当前游戏暂未收录「MOD 合集」资源'
                : '暂无匹配的 MOD 资源';
        grid.innerHTML = `<div class="col-span-full rounded-xl bg-[#141923] border border-white/10 text-center py-16 text-gray-400 text-sm">${emptyHint}</div>`;
        return;
    }

    const fragment = document.createDocumentFragment();
    mods.forEach((mod) => fragment.appendChild(createModCardElement(mod, game)));
    grid.appendChild(fragment);
}

// ========== MOD 详情弹窗 + 前置依赖直达 + 合集清单 + 缩略图条 + 灯箱 ==========
function updateDetailImage() {
    const imgEl = document.getElementById('current-image');
    const thumbWrap = document.getElementById('image-thumbnails');
    const prevBtn = document.getElementById('prev-image');
    const nextBtn = document.getElementById('next-image');

    const src = currentImgs[currentImgIdx] || '';
    if (imgEl) imgEl.src = src;

    const multi = currentImgs.length > 1;
    prevBtn?.classList.toggle('hidden', !multi);
    nextBtn?.classList.toggle('hidden', !multi);

    if (thumbWrap) {
        if (!multi) {
            thumbWrap.classList.add('hidden');
            thumbWrap.innerHTML = '';
        } else {
            thumbWrap.classList.remove('hidden');
            thumbWrap.innerHTML = '';
            currentImgs.forEach((imgUrl, idx) => {
                const btn = document.createElement('button');
                btn.type = 'button';
                const active = idx === currentImgIdx;
                btn.className = `shrink-0 w-20 h-12 rounded-lg overflow-hidden border-2 transition-all ${active ? 'border-amber-400 scale-105 opacity-100' : 'border-white/10 opacity-55 hover:opacity-90'}`;
                btn.innerHTML = `<img src="${escapeHtml(imgUrl)}" alt="缩略图${idx + 1}" class="w-full h-full object-cover" loading="lazy">`;
                btn.addEventListener('click', () => {
                    currentImgIdx = idx;
                    updateDetailImage();
                });
                thumbWrap.appendChild(btn);
            });
        }
    }

    const lightbox = document.getElementById('image-lightbox');
    if (lightbox && !lightbox.classList.contains('hidden')) {
        syncLightboxImage();
    }
}

function syncLightboxImage() {
    const lbImg = document.getElementById('lightbox-img');
    const lbCounter = document.getElementById('lightbox-counter');
    const lbPrev = document.getElementById('lightbox-prev');
    const lbNext = document.getElementById('lightbox-next');

    if (lbImg) lbImg.src = currentImgs[currentImgIdx] || '';
    if (lbCounter) lbCounter.textContent = `${currentImgIdx + 1} / ${currentImgs.length}`;
    const multi = currentImgs.length > 1;
    lbPrev?.classList.toggle('hidden', !multi);
    lbNext?.classList.toggle('hidden', !multi);
}

function openLightbox() {
    if (!currentImgs.length) return;
    syncLightboxImage();
    document.getElementById('image-lightbox')?.classList.remove('hidden');
}

function closeLightbox() {
    document.getElementById('image-lightbox')?.classList.add('hidden');
}

function openModDetailModal(mod, game) {
    currentMod = mod;
    const ownerGame = game || currentGame;
    const typeKey = getModType(mod);
    const meta = TYPE_META[typeKey];
    const requires = getModRequires(mod);
    const tags = getModTags(mod);

    document.getElementById('modal-mod-game-badge').textContent = ownerGame?.title || '游戏 MOD';
    const typeBadge = document.getElementById('modal-mod-type-badge');
    if (typeBadge) {
        typeBadge.className = `inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-full ${meta.badgeClass}`;
        typeBadge.innerHTML = `<i class="fa ${meta.icon}"></i>${meta.label}`;
    }
    const metaBadge = document.getElementById('modal-mod-meta-badge');
    const metaText = [mod.version, mod.size, mod.updatedAt].filter(Boolean).join(' · ');
    if (metaBadge) {
        metaBadge.textContent = metaText;
        metaBadge.classList.toggle('hidden', !metaText);
    }
    document.getElementById('modal-mod-title').textContent = mod.title || '';

    currentImgs = Array.isArray(mod.images) && mod.images.length > 0 ? mod.images : [mod.previewImage].filter(Boolean);
    currentImgIdx = 0;
    updateDetailImage();

    const detailBox = document.getElementById('mod-detail-content');
    let sectionsHtml = `
        <div class="rounded-xl bg-[#0b0e14]/80 border border-white/10 p-4 space-y-2">
            <h4 class="text-xs font-bold text-amber-400 uppercase tracking-wider">MOD 说明</h4>
            <p class="text-sm text-gray-300 leading-relaxed whitespace-pre-line">${escapeHtml(mod.description || '暂无详细说明')}</p>
            ${tags.length ? `<div class="flex flex-wrap gap-1.5 pt-1">${tags.map((t) => `<span class="px-2 py-0.5 rounded-md bg-white/5 border border-white/10 text-[11px] text-gray-300">#${escapeHtml(t)}</span>`).join('')}</div>` : ''}
        </div>
    `;

    // N网风格：前置依赖区块（若当前游戏库中存在对应前置，可点击直接跳转）
    if (requires.length) {
        sectionsHtml += `
            <div class="rounded-xl bg-amber-500/10 border border-amber-400/30 p-4 space-y-2">
                <h4 class="text-xs font-bold text-amber-300 flex items-center gap-1.5">
                    <i class="fa fa-exclamation-triangle"></i>前置引擎依赖（Requirements）
                </h4>
                <div id="detail-requires-list" class="flex flex-wrap gap-2"></div>
            </div>
        `;
    }

    detailBox.innerHTML = `<div class="space-y-3">${sectionsHtml}</div>`;

    // 绑定前置依赖直达按钮
    if (requires.length) {
        const reqWrap = document.getElementById('detail-requires-list');
        const pool = (ownerGame && modsCache.get(ownerGame.id)) || currentGameMods;
        requires.forEach((reqName) => {
            const matched = pool.find((m) =>
                (m.id && m.id.toLowerCase() === reqName.toLowerCase()) ||
                (m.title && m.title.toLowerCase().includes(reqName.toLowerCase()))
            );
            if (matched && matched !== mod) {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/40 text-xs font-semibold text-amber-200 transition';
                btn.innerHTML = `<i class="fa fa-cogs"></i><span>${escapeHtml(matched.title)}</span><i class="fa fa-external-link text-[10px] opacity-75"></i>`;
                btn.addEventListener('click', () => openModDetailModal(matched, ownerGame));
                reqWrap?.appendChild(btn);
            } else {
                const span = document.createElement('span');
                span.className = 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-black/30 border border-amber-400/25 text-xs text-amber-200';
                span.innerHTML = `<i class="fa fa-cogs"></i><span>${escapeHtml(reqName)}</span>`;
                reqWrap?.appendChild(span);
            }
        });
    }

    const quarkLink = document.getElementById('quark-link');
    const thunderLink = document.getElementById('thunder-link');
    if (quarkLink) {
        quarkLink.href = mod.quarkLink || '#';
        quarkLink.classList.toggle('hidden', !mod.quarkLink);
    }
    if (thunderLink) {
        thunderLink.href = mod.thunderLink || '#';
        thunderLink.classList.toggle('hidden', !mod.thunderLink);
    }

    const importBtn = document.getElementById('modtogether-import-btn');
    const importLabel = document.getElementById('modtogether-import-label');
    const directUrl = mod.downloadUrl || mod.directUrl || '';
    if (importBtn) {
        if (directUrl) {
            importBtn.classList.remove('hidden');
            importBtn.disabled = false;
            if (importLabel) {
                importLabel.textContent = isEmbeddedInModTogether ? '一键下载并导入到 一块Mod' : '高速直链下载';
            }
            importBtn.onclick = () => {
                if (typeof window.checkMemberAndAccess === 'function' && !window.checkMemberAndAccess()) return;
                const clientGameId = (ownerGame && (SITE_TO_CLIENT_GAME_ID[ownerGame.id] || ownerGame.id)) || '';
                if (isEmbeddedInModTogether) {
                    importBtn.disabled = true;
                    if (importLabel) importLabel.textContent = '正在下载并导入...';
                    window.parent.postMessage({
                        type: 'MODTOGETHER_DOWNLOAD_MOD',
                        gameId: clientGameId,
                        modId: mod.id,
                        modName: mod.title,
                        downloadUrl: directUrl
                    }, '*');
                } else {
                    window.open(directUrl, '_blank', 'noopener,noreferrer');
                }
            };
        } else {
            importBtn.classList.add('hidden');
        }
    }

    document.getElementById('mod-detail-modal')?.classList.remove('hidden');
}

function closeModDetailModal() {
    closeLightbox();
    document.getElementById('mod-detail-modal')?.classList.add('hidden');
}

// ========== 夸克二维码与迅雷复制 ==========
async function copyTextReliably(text, toastMessage) {
    let copied = false;
    try {
        if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(text);
            copied = true;
        }
    } catch {}
    if (!copied) {
        try {
            const ta = document.createElement('textarea');
            ta.value = text;
            ta.style.cssText = 'position:fixed;opacity:0;left:-9999px;';
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            ta.remove();
        } catch {}
    }
    if (isEmbeddedInModTogether) {
        window.parent.postMessage({ type: 'MODTOGETHER_COPY_TEXT', text, message: toastMessage }, '*');
    }
    notifyToast(toastMessage, 'success');
}

function openQuarkQrModal(url) {
    const modal = document.getElementById('quark-qr-modal');
    const box = document.getElementById('quark-qr-box');
    if (!modal || !box || !url) return;
    box.innerHTML = '';
    if (typeof window.QRCode === 'function') {
        new window.QRCode(box, {
            text: url,
            width: 208,
            height: 208,
            colorDark: '#000000',
            colorLight: '#ffffff',
            correctLevel: window.QRCode.CorrectLevel.M
        });
    }
    modal.classList.remove('hidden');
}

function closeQuarkQrModal() {
    document.getElementById('quark-qr-modal')?.classList.add('hidden');
}

window.openQuarkQrModal = openQuarkQrModal;
window.copyThunderLink = (url) => copyTextReliably(url, '迅雷网盘链接已复制，请转存后再下载');

// ========== 顶栏实时搜索 ==========
function renderGlobalSearch(keyword) {
    const dropdown = document.getElementById('global-search-dropdown');
    if (!dropdown) return;
    const q = keyword.trim().toLowerCase();
    if (!q) {
        dropdown.classList.add('hidden');
        return;
    }

    const matchedGames = allGames.filter((g) => g.title.toLowerCase().includes(q)).slice(0, 6);
    const matchedMods = [];
    for (const [gameId, list] of modsCache.entries()) {
        const game = allGames.find((g) => g.id === gameId);
        if (!game) continue;
        for (const mod of list) {
            if ((mod.title || '').toLowerCase().includes(q) || (mod.description || '').toLowerCase().includes(q)) {
                matchedMods.push({ mod, game });
                if (matchedMods.length >= 8) break;
            }
        }
        if (matchedMods.length >= 8) break;
    }

    if (!matchedGames.length && !matchedMods.length) {
        dropdown.innerHTML = '<div class="py-6 text-center text-xs text-gray-400">未找到匹配的游戏或 MOD</div>';
        dropdown.classList.remove('hidden');
        return;
    }

    dropdown.innerHTML = '';

    if (matchedGames.length) {
        const label = document.createElement('div');
        label.className = 'px-3 py-1.5 text-[11px] font-bold text-amber-400 uppercase';
        label.textContent = '游戏专区';
        dropdown.appendChild(label);

        matchedGames.forEach((game) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'w-full flex items-center gap-3 p-2 rounded-xl hover:bg-white/10 text-left transition';
            btn.innerHTML = `
                <img src="${escapeHtml(game.image)}" class="w-12 h-8 object-cover rounded-lg shrink-0">
                <div class="min-w-0 flex-1">
                    <div class="text-sm font-semibold text-white truncate">${escapeHtml(game.title)}</div>
                </div>
                <i class="fa fa-angle-right text-gray-500"></i>
            `;
            btn.addEventListener('click', () => {
                dropdown.classList.add('hidden');
                navigateToGame(game.id);
            });
            dropdown.appendChild(btn);
        });
    }

    if (matchedMods.length) {
        const label = document.createElement('div');
        label.className = 'px-3 py-1.5 mt-1 text-[11px] font-bold text-emerald-400 uppercase border-t border-white/10';
        label.textContent = '已浏览游戏中的 MOD';
        dropdown.appendChild(label);

        matchedMods.forEach(({ mod, game }) => {
            const meta = TYPE_META[getModType(mod)];
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'w-full flex items-center gap-3 p-2 rounded-xl hover:bg-white/10 text-left transition';
            btn.innerHTML = `
                <img src="${escapeHtml(mod.previewImage)}" class="w-12 h-8 object-cover rounded-lg shrink-0">
                <div class="min-w-0 flex-1">
                    <div class="text-sm font-semibold text-white truncate">${escapeHtml(mod.title)}</div>
                    <div class="text-[11px] text-gray-400 flex items-center gap-1.5">
                        <span>${escapeHtml(game.title)}</span>
                        <span>·</span>
                        <span>${meta.label}</span>
                    </div>
                </div>
                <i class="fa fa-angle-right text-gray-500"></i>
            `;
            btn.addEventListener('click', () => {
                dropdown.classList.add('hidden');
                if (typeof window.checkMemberAndAccess === 'function' && !window.checkMemberAndAccess()) return;
                openModDetailModal(mod, game);
            });
            dropdown.appendChild(btn);
        });
    }

    dropdown.classList.remove('hidden');
}

// ========== 全局事件绑定 ==========
document.addEventListener('DOMContentLoaded', () => {
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
    document.getElementById('brand-home-btn')?.addEventListener('click', navigateToLobby);
    document.getElementById('back-to-lobby-btn')?.addEventListener('click', navigateToLobby);
    document.getElementById('header-back-lobby-btn')?.addEventListener('click', navigateToLobby);
    window.addEventListener('hashchange', syncViewFromHash);
    window.addEventListener('popstate', syncViewFromHash);

    // 方案 A：大厅「MOD 使用须知」折叠条切换
    document.getElementById('toggle-mod-notice-btn')?.addEventListener('click', () => {
        const panel = document.getElementById('mod-notice-panel');
        const label = document.getElementById('toggle-mod-notice-label');
        const icon = document.getElementById('toggle-mod-notice-icon');
        if (!panel) return;
        const willOpen = panel.classList.contains('hidden');
        panel.classList.toggle('hidden', !willOpen);
        if (label) label.textContent = willOpen ? '收起' : '展开查看';
        icon?.classList.toggle('rotate-180', willOpen);
    });

    // N网顶部一级分类 Tabs + 左侧边栏分类同步
    document.querySelectorAll('#nexus-type-tabs .nexus-tab, #sidebar-type-list .sidebar-cat-btn').forEach((btn) => {
        btn.addEventListener('click', () => setActiveModType(btn.dataset.type));
    });

    // 清除标签
    document.getElementById('reset-tag-btn')?.addEventListener('click', () => {
        activeModTag = 'all';
        renderGameModTags(currentGameMods);
        applyGameModFilters();
    });

    // 游戏内筛选与排序
    document.getElementById('game-mod-filter')?.addEventListener('input', applyGameModFilters);
    document.getElementById('game-mod-sort')?.addEventListener('change', (e) => {
        activeSort = e.target.value;
        applyGameModFilters();
    });

    // 网格 / 列表视图切换
    const viewGridBtn = document.getElementById('view-grid-btn');
    const viewListBtn = document.getElementById('view-list-btn');
    const syncViewButtons = () => {
        const isGrid = activeViewMode === 'grid';
        viewGridBtn.className = isGrid
            ? 'px-2.5 py-1.5 rounded-md text-xs bg-amber-500 text-slate-950 font-bold transition'
            : 'px-2.5 py-1.5 rounded-md text-xs text-gray-400 hover:text-white transition';
        viewListBtn.className = !isGrid
            ? 'px-2.5 py-1.5 rounded-md text-xs bg-amber-500 text-slate-950 font-bold transition'
            : 'px-2.5 py-1.5 rounded-md text-xs text-gray-400 hover:text-white transition';
    };
    viewGridBtn?.addEventListener('click', () => { activeViewMode = 'grid'; syncViewButtons(); applyGameModFilters(); });
    viewListBtn?.addEventListener('click', () => { activeViewMode = 'list'; syncViewButtons(); applyGameModFilters(); });

    // 顶栏搜索框
    const searchInput = document.getElementById('global-search-input');
    const searchClear = document.getElementById('global-search-clear');
    const searchWrap = document.getElementById('global-search-wrap');
    const dropdown = document.getElementById('global-search-dropdown');

    let searchTimer = null;
    searchInput?.addEventListener('input', (e) => {
        const val = e.target.value;
        searchClear?.classList.toggle('hidden', !val.trim());
        clearTimeout(searchTimer);
        searchTimer = setTimeout(() => renderGlobalSearch(val), 180);
    });
    searchInput?.addEventListener('focus', () => {
        if (searchInput.value.trim()) renderGlobalSearch(searchInput.value);
    });
    searchClear?.addEventListener('click', () => {
        searchInput.value = '';
        searchClear.classList.add('hidden');
        dropdown?.classList.add('hidden');
    });
    document.addEventListener('click', (e) => {
        if (searchWrap && !searchWrap.contains(e.target)) dropdown?.classList.add('hidden');
    });

    // 详情弹窗轮播、缩略图与灯箱
    const stepImage = (delta) => {
        if (currentImgs.length < 2) return;
        currentImgIdx = (currentImgIdx + delta + currentImgs.length) % currentImgs.length;
        updateDetailImage();
    };
    document.getElementById('prev-image')?.addEventListener('click', () => stepImage(-1));
    document.getElementById('next-image')?.addEventListener('click', () => stepImage(1));
    document.getElementById('current-image')?.addEventListener('click', openLightbox);
    document.getElementById('close-detail-modal')?.addEventListener('click', closeModDetailModal);
    document.getElementById('mod-detail-backdrop')?.addEventListener('click', closeModDetailModal);

    // 全屏看图灯箱事件
    document.getElementById('close-lightbox')?.addEventListener('click', closeLightbox);
    document.getElementById('lightbox-prev')?.addEventListener('click', (e) => { e.stopPropagation(); stepImage(-1); });
    document.getElementById('lightbox-next')?.addEventListener('click', (e) => { e.stopPropagation(); stepImage(1); });
    document.getElementById('image-lightbox')?.addEventListener('click', (e) => {
        if (e.target.id === 'image-lightbox') closeLightbox();
    });

    // 夸克 & 迅雷按钮
    document.getElementById('quark-link')?.addEventListener('click', (e) => {
        e.preventDefault();
        if (typeof window.checkMemberAndAccess === 'function' && !window.checkMemberAndAccess()) return;
        if (currentMod?.quarkLink) openQuarkQrModal(currentMod.quarkLink);
    });
    document.getElementById('thunder-link')?.addEventListener('click', (e) => {
        e.preventDefault();
        if (typeof window.checkMemberAndAccess === 'function' && !window.checkMemberAndAccess()) return;
        if (currentMod?.thunderLink) window.copyThunderLink(currentMod.thunderLink);
    });

    document.getElementById('close-quark-qr')?.addEventListener('click', closeQuarkQrModal);
    document.getElementById('quark-qr-backdrop')?.addEventListener('click', closeQuarkQrModal);

    // 键盘快捷键
    document.addEventListener('keydown', (e) => {
        const lightbox = document.getElementById('image-lightbox');
        const qrModal = document.getElementById('quark-qr-modal');
        const detailModal = document.getElementById('mod-detail-modal');
        const lbOpen = lightbox && !lightbox.classList.contains('hidden');
        const detailOpen = detailModal && !detailModal.classList.contains('hidden');

        if (e.key === 'Escape') {
            if (lbOpen) closeLightbox();
            else if (qrModal && !qrModal.classList.contains('hidden')) closeQuarkQrModal();
            else if (detailOpen) closeModDetailModal();
        } else if (lbOpen || detailOpen) {
            if (e.key === 'ArrowLeft') stepImage(-1);
            else if (e.key === 'ArrowRight') stepImage(1);
        }
    });

    // 接收 ModTogether（一块游戏盒子）客户端回传导入结果
    window.addEventListener('message', (event) => {
        const data = event.data;
        if (!data || data.type !== 'MODTOGETHER_IMPORT_RESULT') return;
        const btn = document.getElementById('modtogether-import-btn');
        const label = document.getElementById('modtogether-import-label');
        if (btn && label) {
            btn.disabled = false;
            label.textContent = data.ok ? '已导入到 一块Mod ✓' : '重试一键导入';
            setTimeout(() => {
                if (label) label.textContent = '一键下载并导入到 一块Mod';
            }, 3000);
        }
    });

    loadGamesList();
});
