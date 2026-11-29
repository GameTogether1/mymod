// ========================================
// 一块游戏 MOD 库终极框架
// 特性：按需懒加载与内存缓存、URL Hash 路由（支持后退与分享）、可选 MOD 标签筛选、缩略图条 + 全屏看图灯箱、ModTogether 客户端桥接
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
    'elden-ring': 'eldenring',
    'the-witcher-3': 'witcher3',
    'cyberpunk-2077': 'cyberpunk2077',
    'stellar-blade': 'stellar_blade',
    'black-myth-wukong': 'wukong',
    'skyrim': 'skyrimse',
    'red-dead-redemption-2': 'rdr2'
};

let allGames = [];
const modsCache = new Map(); // gameId -> Mod[]（按需懒加载 + 内存缓存）
let currentGame = null;
let currentGameMods = [];
let activeModTag = 'all';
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

// 获取 MOD 的标签列表（兼容单字符串 tag 或数组 tags）
function getModTags(mod) {
    if (Array.isArray(mod.tags)) return mod.tags.filter(Boolean);
    if (typeof mod.tag === 'string' && mod.tag.trim()) return [mod.tag.trim()];
    return [];
}

// ========== 仅加载 games.json（首屏秒开，支持无限扩展游戏数量） ==========
async function loadGamesList() {
    const loadingEl = document.getElementById('loading-state');
    try {
        const res = await fetch('data/games.json');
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
        const res = await fetch(`data/mods/${gameId}.json`);
        const data = res.ok ? await res.json() : [];
        const list = Array.isArray(data) ? data : [];
        modsCache.set(gameId, list);
        return list;
    } catch {
        modsCache.set(gameId, []);
        return [];
    }
}

// ========== URL Hash 路由（支持浏览器前进/后退与直链分享） ==========
function navigateToLobby() {
    if (window.location.hash) {
        window.location.hash = '';
    } else {
        showLobbyView(true);
    }
}

function navigateToGame(gameId) {
    const targetHash = `#game=${encodeURIComponent(gameId)}`;
    if (window.location.hash === targetHash) {
        openGameModsView(gameId);
    } else {
        window.location.hash = targetHash;
    }
}

function syncViewFromHash() {
    const hash = window.location.hash || '';
    const match = hash.match(/^#game=(.+)$/);
    if (match) {
        const gameId = decodeURIComponent(match[1]);
        if (allGames.some((g) => g.id === gameId)) {
            openGameModsView(gameId);
            return;
        }
    }
    showLobbyView(false);
}

// ========== 视图切换：游戏大厅 ↔ 单游戏 MOD 列表页 ==========
function showLobbyView(scrollTop = true) {
    currentGame = null;
    currentGameMods = [];
    activeModTag = 'all';
    document.getElementById('games-lobby-view')?.classList.remove('hidden');
    document.getElementById('game-mods-view')?.classList.add('hidden');
    if (scrollTop) window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function openGameModsView(gameId) {
    const game = allGames.find((g) => g.id === gameId);
    if (!game) { showLobbyView(false); return; }

    currentGame = game;
    activeModTag = 'all';

    document.getElementById('active-game-bg').src = game.image || '';
    document.getElementById('active-game-cover').src = game.image || '';
    document.getElementById('active-game-title').textContent = game.title;
    document.getElementById('active-game-mod-count').textContent = '正在加载 MOD...';

    const filterInput = document.getElementById('game-mod-filter');
    if (filterInput) filterInput.value = '';

    const tagsWrap = document.getElementById('game-mod-tags');
    if (tagsWrap) {
        tagsWrap.innerHTML = '';
        tagsWrap.classList.add('hidden');
        tagsWrap.classList.remove('flex');
    }

    const grid = document.getElementById('mods-grid');
    if (grid) {
        grid.innerHTML = '<div class="col-span-full py-16 text-center text-gray-400"><i class="fa fa-spinner fa-spin text-2xl text-emerald-400 mb-2"></i><p class="text-xs">加载中...</p></div>';
    }

    document.getElementById('games-lobby-view')?.classList.add('hidden');
    document.getElementById('game-mods-view')?.classList.remove('hidden');
    window.scrollTo({ top: 0, behavior: 'smooth' });

    const mods = await fetchModsForGame(gameId);
    if (currentGame?.id !== gameId) return; // 防止快速切换时旧请求覆盖

    currentGameMods = mods;
    document.getElementById('active-game-mod-count').textContent = mods.length > 0
        ? `共 ${mods.length} 个 MOD`
        : '该游戏暂未上传 MOD，敬请期待';

    renderGameModTags(mods);
    applyGameModFilters();
}

// ========== 渲染大厅游戏卡片 ==========
function renderLobbyGames() {
    const grid = document.getElementById('games-grid');
    if (!grid) return;

    grid.innerHTML = allGames.map((game) => `
        <div class="game-card cursor-pointer group" data-game-id="${escapeHtml(game.id)}">
            <div class="relative aspect-[16/10] bg-slate-950 overflow-hidden">
                <img src="${escapeHtml(game.image)}" alt="${escapeHtml(game.title)}" loading="lazy"
                     class="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500">
                <div class="game-card-scrim absolute inset-0"></div>
                <div class="absolute inset-x-0 bottom-0 p-4">
                    <h3 class="text-base md:text-lg font-extrabold text-white group-hover:text-emerald-300 transition-colors">${escapeHtml(game.title)}</h3>
                    <span class="text-xs text-gray-300/80 inline-flex items-center gap-1 mt-0.5">
                        查看 MOD <i class="fa fa-arrow-right text-[10px] group-hover:translate-x-1 transition-transform"></i>
                    </span>
                </div>
            </div>
        </div>
    `).join('');

    grid.querySelectorAll('.game-card').forEach((card) => {
        card.addEventListener('click', () => navigateToGame(card.dataset.gameId));
    });
}

// ========== 可选 MOD 标签筛选 + 游戏内搜索 ==========
function renderGameModTags(mods) {
    const wrap = document.getElementById('game-mod-tags');
    if (!wrap) return;

    const tagSet = new Set();
    mods.forEach((m) => getModTags(m).forEach((t) => tagSet.add(t)));
    const tags = Array.from(tagSet);

    if (!tags.length) {
        wrap.classList.add('hidden');
        wrap.classList.remove('flex');
        return;
    }

    wrap.classList.remove('hidden');
    wrap.classList.add('flex');
    wrap.innerHTML = '';

    ['all', ...tags].forEach((tag) => {
        const isAll = tag === 'all';
        const active = activeModTag === tag;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = active
            ? 'px-3.5 py-1.5 rounded-full text-xs font-bold bg-emerald-500 text-slate-950 shadow transition'
            : 'px-3.5 py-1.5 rounded-full text-xs font-medium bg-dark-light/90 hover:bg-emerald-500/20 text-gray-300 hover:text-white border border-white/10 transition';
        btn.textContent = isAll ? '全部' : tag;
        btn.addEventListener('click', () => {
            activeModTag = tag;
            renderGameModTags(mods);
            applyGameModFilters();
        });
        wrap.appendChild(btn);
    });
}

function applyGameModFilters() {
    if (!currentGame) return;
    const q = (document.getElementById('game-mod-filter')?.value || '').trim().toLowerCase();
    let list = currentGameMods;

    if (activeModTag !== 'all') {
        list = list.filter((m) => getModTags(m).includes(activeModTag));
    }
    if (q) {
        list = list.filter((m) =>
            (m.title || '').toLowerCase().includes(q) ||
            (m.description || '').toLowerCase().includes(q)
        );
    }
    renderModsGrid(list, currentGame);
}

function createModCardElement(mod, game) {
    const hasDirect = Boolean(mod.downloadUrl || mod.directUrl);
    const tags = getModTags(mod);
    const card = document.createElement('div');
    card.className = 'mod-card cursor-pointer group flex flex-col';
    card.innerHTML = `
        <div class="relative aspect-[16/10] bg-slate-950 overflow-hidden">
            <img src="${escapeHtml(mod.previewImage)}" alt="${escapeHtml(mod.title)}" loading="lazy"
                 class="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300">
            ${tags[0] ? `<span class="absolute top-2.5 left-2.5 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-black/70 text-cyan-300 border border-white/10 backdrop-blur-sm">${escapeHtml(tags[0])}</span>` : ''}
            ${hasDirect ? '<span class="absolute top-2.5 right-2.5 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/90 text-slate-950 shadow">一键导入</span>' : ''}
        </div>
        <div class="p-3.5 flex-1 flex flex-col">
            <h4 class="mod-title text-sm font-bold text-white line-clamp-1 transition-colors mb-1" title="${escapeHtml(mod.title)}">${escapeHtml(mod.title)}</h4>
            <p class="text-xs text-gray-400 line-clamp-2 flex-1">${escapeHtml(mod.description || '点击查看 MOD 详情与网盘资源')}</p>
        </div>
    `;

    // 方案 B：点击 MOD 卡片打开详情前校验登录与会员
    card.addEventListener('click', () => {
        if (typeof window.checkMemberAndAccess === 'function' && !window.checkMemberAndAccess()) return;
        openModDetailModal(mod, game);
    });
    return card;
}

function renderModsGrid(mods, game) {
    const grid = document.getElementById('mods-grid');
    if (!grid) return;

    grid.innerHTML = '';
    if (!mods.length) {
        grid.innerHTML = '<div class="col-span-full text-center py-16 text-gray-400 text-sm">暂无匹配的 MOD 资源</div>';
        return;
    }

    const fragment = document.createDocumentFragment();
    mods.forEach((mod) => fragment.appendChild(createModCardElement(mod, game)));
    grid.appendChild(fragment);
}

// ========== 单层 MOD 详情弹窗 + 缩略图条 + 全屏看图灯箱 ==========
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
                btn.className = `shrink-0 w-20 h-12 rounded-lg overflow-hidden border-2 transition-all ${active ? 'border-emerald-400 scale-105 opacity-100' : 'border-white/10 opacity-55 hover:opacity-90'}`;
                btn.innerHTML = `<img src="${escapeHtml(imgUrl)}" alt="缩略图${idx + 1}" class="w-full h-full object-cover" loading="lazy">`;
                btn.addEventListener('click', () => {
                    currentImgIdx = idx;
                    updateDetailImage();
                });
                thumbWrap.appendChild(btn);
            });
        }
    }

    // 若全屏灯箱开着，同步更新大图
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

    document.getElementById('modal-mod-game-badge').textContent = ownerGame?.title || '游戏 MOD';
    document.getElementById('modal-mod-title').textContent = mod.title || '';

    currentImgs = Array.isArray(mod.images) && mod.images.length > 0 ? mod.images : [mod.previewImage].filter(Boolean);
    currentImgIdx = 0;
    updateDetailImage();

    document.getElementById('mod-detail-content').innerHTML = `
        <div class="rounded-xl bg-dark/70 border border-white/10 p-4 space-y-1.5">
            <h4 class="text-xs font-bold text-emerald-400 uppercase tracking-wider">MOD 说明</h4>
            <p class="text-sm text-gray-300 leading-relaxed whitespace-pre-line">${escapeHtml(mod.description || '暂无详细说明')}</p>
        </div>
    `;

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

// ========== 顶栏实时搜索（搜游戏 + 已缓存的 MOD，零首屏负担） ==========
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
        label.className = 'px-3 py-1.5 text-[11px] font-bold text-emerald-400 uppercase';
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
        label.className = 'px-3 py-1.5 mt-1 text-[11px] font-bold text-cyan-400 uppercase border-t border-white/10';
        label.textContent = '已浏览游戏中的 MOD';
        dropdown.appendChild(label);

        matchedMods.forEach(({ mod, game }) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'w-full flex items-center gap-3 p-2 rounded-xl hover:bg-white/10 text-left transition';
            btn.innerHTML = `
                <img src="${escapeHtml(mod.previewImage)}" class="w-12 h-8 object-cover rounded-lg shrink-0">
                <div class="min-w-0 flex-1">
                    <div class="text-sm font-semibold text-white truncate">${escapeHtml(mod.title)}</div>
                    <div class="text-[11px] text-emerald-300/90">${escapeHtml(game.title)}</div>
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
    document.getElementById('brand-home-btn')?.addEventListener('click', navigateToLobby);
    document.getElementById('back-to-lobby-btn')?.addEventListener('click', navigateToLobby);
    window.addEventListener('hashchange', syncViewFromHash);

    // 本游戏内 MOD 实时筛选
    document.getElementById('game-mod-filter')?.addEventListener('input', applyGameModFilters);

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

    // 键盘快捷键（Esc 按层级关闭，左右方向键切图）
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
