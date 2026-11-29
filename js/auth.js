/**
 * 认证与会员模块（与 myacg 对齐的精简安全版）
 * 功能：登录、注册（依赖数据库触发器）、忘记密码、修改密码、会员开通与 32 位当日订单号查重验证、全站统一 Toast
 */

const SUPABASE_URL = 'https://szeedpcuharbupkjrnob.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InN6ZWVkcGN1aGFyYnVwa2pybm9iIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzI1NTY3MDAsImV4cCI6MjA4ODEzMjcwMH0.7Qhchq8-NJG_Yqpx40r2idwt9iN98Hg63cHWIZ8lMTY';

let supabaseClient = null;
try {
    supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
} catch (e) {
    console.error('Supabase 初始化失败:', e);
}

let currentUser = null;
let currentUserProfile = null;

// ========== 工具函数 ==========
window.showToast = function (msg, type = 'success') {
    const container = document.getElementById('toast-container');
    if (!container) return;
    const colors = {
        success: 'border-green-500/50 bg-dark-light/95 text-green-400',
        error: 'border-red-500/50 bg-dark-light/95 text-red-400',
        warning: 'border-yellow-500/50 bg-dark-light/95 text-yellow-400',
        info: 'border-blue-500/50 bg-dark-light/95 text-blue-400'
    };
    const icons = {
        success: 'fa-check-circle',
        error: 'fa-times-circle',
        warning: 'fa-exclamation-triangle',
        info: 'fa-info-circle'
    };
    const toast = document.createElement('div');
    toast.className = `flex items-center gap-3 px-4 py-3 rounded-xl border ${colors[type] || colors.info} backdrop-blur-md transform translate-x-full transition-all duration-300 shadow-lg`;
    toast.innerHTML = `<i class="fa ${icons[type] || icons.info} text-lg"></i><span class="text-sm font-medium">${msg}</span>`;
    container.appendChild(toast);
    requestAnimationFrame(() => toast.classList.remove('translate-x-full'));
    setTimeout(() => {
        toast.classList.add('translate-x-full', 'opacity-0');
        setTimeout(() => toast.remove(), 300);
    }, 3000);
};

function setButtonLoading(btn, loader, isLoading, origText) {
    if (!btn) return;
    const span = btn.querySelector('span');
    btn.disabled = isLoading;
    btn.classList.toggle('opacity-70', isLoading);
    if (loader) loader.classList.toggle('hidden', !isLoading);
    if (span) span.textContent = isLoading ? '处理中...' : origText;
}

function shakeForm(el) {
    if (!el) return;
    el.classList.remove('animate-shake');
    void el.offsetWidth;
    el.classList.add('animate-shake');
    setTimeout(() => el.classList.remove('animate-shake'), 500);
}

function getTodayDateString() {
    const d = new Date();
    return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
}

// ========== 静态弹窗动画控制 ==========
function openStaticModal(modal, backdrop, content) {
    if (!modal) return;
    modal.classList.remove('hidden');
    setTimeout(() => {
        backdrop?.classList.remove('opacity-0');
        content?.classList.remove('scale-95', 'opacity-0');
        content?.classList.add('scale-100', 'opacity-100');
    }, 10);
}

function closeStaticModal(modal, backdrop, content, callback) {
    if (!modal) return;
    backdrop?.classList.add('opacity-0');
    content?.classList.remove('scale-100', 'opacity-100');
    content?.classList.add('scale-95', 'opacity-0');
    setTimeout(() => {
        modal.classList.add('hidden');
        if (callback) callback();
    }, 250);
}

function openAuthModal() {
    const savedEmail = localStorage.getItem('gt_last_email');
    const loginEmailEl = document.getElementById('login-email');
    if (savedEmail && loginEmailEl && !loginEmailEl.value) loginEmailEl.value = savedEmail;
    openStaticModal(
        document.getElementById('auth-modal'),
        document.getElementById('auth-backdrop'),
        document.getElementById('auth-modal-content')
    );
}

function closeAuthModal() {
    closeStaticModal(
        document.getElementById('auth-modal'),
        document.getElementById('auth-backdrop'),
        document.getElementById('auth-modal-content'),
        () => {
            document.getElementById('login-form-element')?.reset();
            document.getElementById('register-form-element')?.reset();
            switchToLogin();
        }
    );
}

function openChangePasswordModal() {
    openStaticModal(
        document.getElementById('change-password-modal'),
        document.getElementById('password-backdrop'),
        document.getElementById('password-modal-content')
    );
}

function closeChangePasswordModal() {
    closeStaticModal(
        document.getElementById('change-password-modal'),
        document.getElementById('password-backdrop'),
        document.getElementById('password-modal-content'),
        () => document.getElementById('change-password-form')?.reset()
    );
}

function switchToLogin() {
    const tabLogin = document.getElementById('tab-login');
    const tabRegister = document.getElementById('tab-register');
    const loginForm = document.getElementById('login-form');
    const registerForm = document.getElementById('register-form');
    const toggleText = document.getElementById('form-toggle-text');

    tabLogin?.classList.add('tab-active');
    tabLogin?.classList.remove('text-gray-400');
    tabRegister?.classList.remove('tab-active');
    tabRegister?.classList.add('text-gray-400');
    loginForm?.classList.remove('hidden');
    registerForm?.classList.add('hidden');
    if (toggleText) {
        toggleText.innerHTML = '还没有账号？ <button type="button" id="show-register" class="text-neon-blue hover:underline font-medium">立即注册</button>';
        document.getElementById('show-register')?.addEventListener('click', switchToRegister);
    }
}

function switchToRegister() {
    const tabLogin = document.getElementById('tab-login');
    const tabRegister = document.getElementById('tab-register');
    const loginForm = document.getElementById('login-form');
    const registerForm = document.getElementById('register-form');
    const toggleText = document.getElementById('form-toggle-text');

    tabRegister?.classList.add('tab-active');
    tabRegister?.classList.remove('text-gray-400');
    tabLogin?.classList.remove('tab-active');
    tabLogin?.classList.add('text-gray-400');
    registerForm?.classList.remove('hidden');
    loginForm?.classList.add('hidden');
    if (toggleText) {
        toggleText.innerHTML = '已有账号？ <button type="button" id="show-login" class="text-neon-purple hover:underline font-medium">立即登录</button>';
        document.getElementById('show-login')?.addEventListener('click', switchToLogin);
    }
}

// ========== 动态辅助弹窗：忘记密码 / 会员提示 / VIP 支付 / 订单验证 ==========
function openForgotPasswordModal() {
    document.getElementById('forgot-password-modal')?.remove();
    const modal = document.createElement('div');
    modal.id = 'forgot-password-modal';
    modal.className = 'fixed inset-0 z-[70]';
    modal.innerHTML = `
        <div class="absolute inset-0 bg-black/80 backdrop-blur-sm" id="forgot-backdrop"></div>
        <div class="absolute inset-0 flex items-center justify-center p-4 pointer-events-none">
            <div class="glass-effect rounded-2xl w-full max-w-md p-6 text-center pointer-events-auto relative">
                <button id="close-forgot-modal" class="absolute top-4 right-4 text-gray-400 hover:text-white"><i class="fa fa-times"></i></button>
                <div class="w-16 h-16 mx-auto mb-3 rounded-full bg-gradient-to-br from-neon-blue to-neon-purple flex items-center justify-center"><i class="fa fa-key text-2xl text-white"></i></div>
                <h2 class="text-xl font-bold mb-1 text-white">找回密码</h2>
                <p class="text-xs text-gray-400 mb-4">输入注册邮箱获取验证码，直接在当前页面重置密码</p>
                <form id="forgot-step1-form" class="space-y-3 mb-4 text-left">
                    <input type="email" id="forgot-email" required placeholder="请输入注册时的电子邮箱" class="w-full p-3 rounded-xl bg-dark/60 border border-gray-700 text-sm text-white outline-none focus:border-neon-blue">
                    <button type="submit" id="forgot-send-btn" class="w-full py-2.5 rounded-xl bg-gradient-to-r from-blue-600 to-purple-600 hover:from-blue-700 hover:to-purple-700 font-bold text-sm text-white transition disabled:opacity-50">发送验证码</button>
                </form>
                <form id="forgot-step2-form" class="space-y-3 mb-4 text-left hidden">
                    <div class="flex items-center justify-between text-xs text-gray-400 px-1">
                        <span>已发送至：<strong id="forgot-email-display" class="text-neon-blue"></strong></span>
                        <button type="button" id="forgot-resend-btn" class="text-neon-blue hover:underline disabled:text-gray-500">重新发送</button>
                    </div>
                    <input type="text" id="forgot-code" required inputmode="numeric" autocomplete="one-time-code" placeholder="请输入邮件中的验证码" class="w-full p-3 rounded-xl bg-dark/60 border border-gray-700 text-sm text-white tracking-widest font-mono outline-none focus:border-neon-blue">
                    <input type="password" id="forgot-new-pwd" required minlength="6" placeholder="设置新密码（至少6位）" class="w-full p-3 rounded-xl bg-dark/60 border border-gray-700 text-sm text-white outline-none focus:border-neon-blue">
                    <input type="password" id="forgot-confirm-pwd" required minlength="6" placeholder="确认新密码" class="w-full p-3 rounded-xl bg-dark/60 border border-gray-700 text-sm text-white outline-none focus:border-neon-blue">
                    <button type="submit" id="forgot-verify-btn" class="w-full py-2.5 rounded-xl bg-gradient-to-r from-green-600 to-emerald-600 hover:from-green-500 hover:to-emerald-500 font-bold text-sm text-white transition disabled:opacity-50">验证并修改密码</button>
                    <button type="button" id="forgot-back-btn" class="w-full py-1.5 text-xs text-gray-400 hover:text-white">更换邮箱</button>
                </form>
                <div class="border-t border-white/10 pt-4">
                    <p class="text-gray-400 text-xs mb-2.5">收不到邮件？也可联系管理员协助处理</p>
                    <div class="flex items-center gap-3 bg-dark/50 rounded-lg p-2.5">
                        <i class="fa fa-weixin text-green-500 text-xl"></i>
                        <div class="text-left"><p class="text-gray-400 text-xs">管理员微信</p><p class="text-white font-mono font-bold text-sm">GameTogether1</p></div>
                        <button type="button" id="copy-wechat" class="ml-auto px-3 py-1 bg-green-600 hover:bg-green-500 text-white rounded text-xs">复制</button>
                    </div>
                </div>
            </div>
        </div>`;
    document.body.appendChild(modal);

    let targetEmail = '';
    let resendTimer = null;
    const close = () => { clearInterval(resendTimer); modal.remove(); };
    const step1 = document.getElementById('forgot-step1-form');
    const step2 = document.getElementById('forgot-step2-form');
    const resendBtn = document.getElementById('forgot-resend-btn');

    const startCooldown = () => {
        let sec = 60;
        clearInterval(resendTimer);
        resendBtn.disabled = true;
        resendBtn.textContent = `${sec}s 后重发`;
        resendTimer = setInterval(() => {
            sec--;
            if (sec <= 0) { clearInterval(resendTimer); resendBtn.disabled = false; resendBtn.textContent = '重新发送'; }
            else resendBtn.textContent = `${sec}s 后重发`;
        }, 1000);
    };

    const sendCode = async (email, btn, origText) => {
        if (!supabaseClient) { window.showToast('系统离线，请稍后重试', 'error'); return false; }
        btn.disabled = true; btn.textContent = '发送中...';
        try {
            const { error } = await supabaseClient.auth.resetPasswordForEmail(email, {
                redirectTo: window.location.origin + window.location.pathname
            });
            if (error) {
                let msg = error.message;
                if (msg.includes('rate limit') || msg.includes('seconds')) msg = '发送过于频繁，请稍后再试';
                else if (msg.includes('Invalid email')) msg = '邮箱格式不正确';
                window.showToast(msg, 'error');
                return false;
            }
            window.showToast('验证码已发送，请查收邮箱（注意垃圾箱）', 'success');
            return true;
        } catch {
            window.showToast('发送失败，请稍后重试', 'error');
            return false;
        } finally {
            btn.disabled = false; btn.textContent = origText;
        }
    };

    document.getElementById('copy-wechat')?.addEventListener('click', () => {
        navigator.clipboard?.writeText('GameTogether1');
        window.showToast('已复制管理员微信', 'success');
    });
    document.getElementById('close-forgot-modal')?.addEventListener('click', close);
    document.getElementById('forgot-backdrop')?.addEventListener('click', close);

    step1?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const email = document.getElementById('forgot-email').value.trim().toLowerCase();
        if (!email) { window.showToast('请输入注册邮箱', 'error'); return; }
        const ok = await sendCode(email, document.getElementById('forgot-send-btn'), '发送验证码');
        if (ok) {
            targetEmail = email;
            document.getElementById('forgot-email-display').textContent = email;
            step1.classList.add('hidden');
            step2.classList.remove('hidden');
            startCooldown();
            document.getElementById('forgot-code')?.focus();
        }
    });

    resendBtn?.addEventListener('click', async () => {
        if (!targetEmail || resendBtn.disabled) return;
        const ok = await sendCode(targetEmail, resendBtn, '重新发送');
        if (ok) startCooldown();
    });

    document.getElementById('forgot-back-btn')?.addEventListener('click', () => {
        clearInterval(resendTimer);
        step2.classList.add('hidden');
        step1.classList.remove('hidden');
    });

    step2?.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!supabaseClient) { window.showToast('系统离线，请稍后重试', 'error'); return; }
        const token = document.getElementById('forgot-code').value.trim();
        const newPwd = document.getElementById('forgot-new-pwd').value;
        const confirmPwd = document.getElementById('forgot-confirm-pwd').value;
        if (!token) { window.showToast('请输入邮件中的验证码', 'error'); return; }
        if (newPwd.length < 6) { window.showToast('新密码至少需要6位', 'error'); return; }
        if (newPwd !== confirmPwd) { window.showToast('两次输入的密码不一致', 'error'); return; }

        const btn = document.getElementById('forgot-verify-btn');
        btn.disabled = true; btn.textContent = '验证中...';
        try {
            const { data, error: verifyErr } = await supabaseClient.auth.verifyOtp({
                email: targetEmail,
                token,
                type: 'recovery'
            });
            if (verifyErr) {
                let msg = verifyErr.message;
                if (msg.includes('expired') || msg.includes('invalid') || msg.includes('Token')) msg = '验证码无效或已过期，请核对或重新发送';
                window.showToast(msg, 'error');
                return;
            }
            const { error: updateErr } = await supabaseClient.auth.updateUser({ password: newPwd });
            if (updateErr) {
                let msg = updateErr.message;
                if (msg.includes('same as the old password')) msg = '新密码不能与旧密码相同';
                window.showToast('密码修改失败：' + msg, 'error');
                return;
            }
            if (data?.user) {
                currentUser = data.user;
                await fetchUserProfile();
                updateUIForLoggedInUser();
            }
            window.showToast('密码重置成功！已为您自动登录', 'success');
            close();
        } catch {
            window.showToast('重置失败，请稍后重试', 'error');
        } finally {
            btn.disabled = false; btn.textContent = '验证并修改密码';
        }
    });
}

function openMemberRequiredModal() {
    document.getElementById('member-required-modal')?.remove();
    const modal = document.createElement('div');
    modal.id = 'member-required-modal';
    modal.className = 'fixed inset-0 z-[70]';
    modal.innerHTML = `
        <div class="absolute inset-0 bg-black/80 backdrop-blur-sm" id="member-backdrop"></div>
        <div class="absolute inset-0 flex items-center justify-center p-4 pointer-events-none">
            <div class="glass-effect rounded-2xl w-full max-w-sm p-6 text-center pointer-events-auto relative">
                <button id="close-member-req" class="absolute top-4 right-4 text-gray-400 hover:text-white"><i class="fa fa-times"></i></button>
                <div class="w-16 h-16 mx-auto mb-4 rounded-full bg-gradient-to-br from-yellow-400 to-orange-500 flex items-center justify-center"><i class="fa fa-crown text-2xl text-white"></i></div>
                <h2 class="text-xl font-bold mb-2 text-white">会员专属资源</h2>
                <p class="text-gray-400 text-sm mb-6">开通会员后全站 MOD 资源无限畅享与下载</p>
                <button id="gotoVipBtn" class="w-full py-3 rounded-xl bg-gradient-to-r from-yellow-500 to-orange-500 hover:opacity-90 font-bold text-white">开通会员</button>
                <button id="cancelMemberReq" class="w-full mt-3 py-2 text-gray-400 hover:text-white text-sm">暂不开通</button>
            </div>
        </div>`;
    document.body.appendChild(modal);
    const close = () => modal.remove();
    document.getElementById('close-member-req')?.addEventListener('click', close);
    document.getElementById('cancelMemberReq')?.addEventListener('click', close);
    document.getElementById('member-backdrop')?.addEventListener('click', close);
    document.getElementById('gotoVipBtn')?.addEventListener('click', () => { close(); openVIPModal(); });
}

function openVIPModal() {
    document.getElementById('vip-modal')?.remove();
    const modal = document.createElement('div');
    modal.id = 'vip-modal';
    modal.className = 'fixed inset-0 z-[70]';
    modal.innerHTML = `
        <div class="absolute inset-0 bg-black/80 backdrop-blur-sm" id="vip-backdrop"></div>
        <div class="absolute inset-0 flex items-center justify-center p-4 pointer-events-none">
            <div class="glass-effect rounded-2xl w-full max-w-2xl overflow-hidden flex flex-col md:flex-row pointer-events-auto relative">
                <button id="closeVip" class="absolute top-4 right-4 z-10 text-gray-400 hover:text-white"><i class="fa fa-times text-lg"></i></button>
                <div class="p-8 md:w-1/2">
                    <h2 class="text-3xl font-bold text-transparent bg-clip-text bg-gradient-to-r from-yellow-400 to-orange-500 mb-4">开通会员</h2>
                    <div class="space-y-3 text-gray-300 text-sm">
                        <p>打赏一次，终身免费！</p>
                        <p>全站资源，无限下载！</p>
                        <div class="bg-yellow-500/10 border border-yellow-500/30 rounded-lg p-4"><p class="text-yellow-300 font-bold">微信扫码支付</p></div>
                    </div>
                    <button id="paidBtn" class="mt-8 w-full py-3 rounded-xl bg-green-600 hover:bg-green-500 text-white font-bold">我已支付</button>
                </div>
                <div class="md:w-1/2 bg-dark/50 p-6 flex items-center justify-center">
                    <img src="https://pub-1f2ba50106ed4026bd217cd777924d22.r2.dev/QR.png" alt="收款码" class="rounded-xl shadow-xl max-w-full">
                </div>
            </div>
        </div>`;
    document.body.appendChild(modal);
    const close = () => modal.remove();
    document.getElementById('closeVip')?.addEventListener('click', close);
    document.getElementById('vip-backdrop')?.addEventListener('click', close);
    document.getElementById('paidBtn')?.addEventListener('click', () => { close(); openOrderInputModal(); });
}

function openOrderInputModal() {
    document.getElementById('order-modal')?.remove();
    const modal = document.createElement('div');
    modal.id = 'order-modal';
    modal.className = 'fixed inset-0 z-[70]';
    modal.innerHTML = `
        <div class="absolute inset-0 bg-black/80 backdrop-blur-sm" id="orderBackdrop"></div>
        <div class="absolute inset-0 flex items-center justify-center p-4 pointer-events-none">
            <div id="order-content" class="glass-effect rounded-2xl w-full max-w-md p-6 text-center pointer-events-auto">
                <h2 class="text-xl font-bold mb-2 text-white">输入微信支付订单号</h2>
                <p class="text-xs text-gray-400 mb-4">微信 → 我 → 服务 → 钱包 → 账单</p>
                <input type="text" id="orderNumber" maxlength="32" class="w-full bg-transparent border-b border-gray-600 text-center text-lg tracking-wider text-white focus:outline-none focus:border-neon-blue font-mono py-2" placeholder="请输入32位订单号">
                <div class="flex justify-between mt-3 px-1" id="orderDots">${Array.from({ length: 32 }, () => '<div class="w-1.5 h-1.5 rounded-full bg-gray-700"></div>').join('')}</div>
                <p class="text-gray-400 text-xs mt-2"><span id="orderLen">0</span>/32</p>
                <div class="flex gap-3 mt-6">
                    <button id="cancelOrder" class="flex-1 py-2.5 rounded-xl bg-gray-700 hover:bg-gray-600 text-white">返回</button>
                    <button id="submitOrder" class="flex-1 py-2.5 rounded-xl bg-green-600 hover:bg-green-500 disabled:opacity-40 text-white font-bold" disabled>提交</button>
                </div>
            </div>
        </div>`;
    document.body.appendChild(modal);

    const input = document.getElementById('orderNumber');
    const dots = document.querySelectorAll('#orderDots div');
    const lenSpan = document.getElementById('orderLen');
    const submitBtn = document.getElementById('submitOrder');
    const close = () => modal.remove();

    input.addEventListener('input', (e) => {
        const val = e.target.value.replace(/\D/g, '').slice(0, 32);
        input.value = val;
        lenSpan.textContent = String(val.length);
        dots.forEach((dot, i) => {
            dot.classList.toggle('bg-green-500', i < val.length);
            dot.classList.toggle('bg-gray-700', i >= val.length);
        });
        submitBtn.disabled = val.length !== 32;
    });

    document.getElementById('cancelOrder')?.addEventListener('click', close);
    document.getElementById('orderBackdrop')?.addEventListener('click', close);

    submitBtn.addEventListener('click', async () => {
        const orderNo = input.value.trim();
        if (!/^\d{32}$/.test(orderNo) || orderNo.substring(10, 18) !== getTodayDateString()) {
            window.showToast('订单号无效，请检查当日32位订单号后重试', 'error');
            shakeForm(document.getElementById('order-content'));
            return;
        }

        submitBtn.disabled = true;
        submitBtn.textContent = '验证中...';
        const withTimeout = (promise, ms = 15000) => Promise.race([
            promise,
            new Promise((_, reject) => setTimeout(() => reject(new Error('请求超时，请检查网络后重试')), ms))
        ]);

        try {
            // 订单号查重，防止同一订单号重复激活多个账号
            const { data: existingOrder, error: checkError } = await withTimeout(
                supabaseClient
                    .from('GameTogether')
                    .select('id, order_id')
                    .eq('order_id', orderNo)
                    .maybeSingle()
            );

            if (checkError) throw checkError;
            if (existingOrder) {
                window.showToast('该订单号已被使用', 'error');
                shakeForm(document.getElementById('order-content'));
                submitBtn.disabled = false;
                submitBtn.textContent = '提交';
                return;
            }

            const { error } = await withTimeout(
                supabaseClient
                    .from('GameTogether')
                    .update({ is_member: true, order_id: orderNo })
                    .eq('id', currentUser.id)
            );

            if (error) throw error;
            currentUserProfile = { ...currentUserProfile, is_member: true, order_id: orderNo };
            window.showToast('会员开通成功！', 'success');
            close();
            updateUIForLoggedInUser();
        } catch (err) {
            window.showToast('验证失败：' + err.message, 'error');
            submitBtn.disabled = false;
            submitBtn.textContent = '提交';
        }
    });
}

// ========== 导航栏认证 UI 更新 ==========
function updateUIForLoggedInUser() {
    const authSection = document.getElementById('auth-section');
    if (!authSection || !currentUser) return;
    const email = currentUser.email || '';
    const name = email.split('@')[0] || '用户';
    const isMember = currentUserProfile?.is_member === true;

    authSection.innerHTML = `
        <div class="relative group">
            <button id="userMenuBtn" class="flex items-center gap-2 bg-dark-light border border-gray-700 rounded-full pl-2 pr-4 py-1.5">
                <div class="w-8 h-8 rounded-full bg-gradient-to-br from-neon-blue to-neon-purple flex items-center justify-center text-white font-bold">${name.charAt(0).toUpperCase()}</div>
                <span class="text-white text-sm">${name}</span>
                ${isMember ? '<i class="fa fa-crown text-yellow-400"></i>' : ''}
                <i class="fa fa-chevron-down text-gray-400 text-xs"></i>
            </button>
            <div class="absolute right-0 mt-2 w-48 rounded-xl glass-effect border border-gray-700 opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all z-50">
                <div class="py-2">
                    <button id="changePwdBtn" class="w-full text-left px-4 py-2 text-sm text-gray-200 hover:bg-white/5"><i class="fa fa-key mr-2"></i>修改密码</button>
                    ${!isMember ? '<button id="vipOpenBtn" class="w-full text-left px-4 py-2 text-sm text-yellow-400 hover:bg-yellow-500/10"><i class="fa fa-crown mr-2"></i>开通会员</button>' : ''}
                    <div class="border-t border-gray-700 my-1"></div>
                    <button id="logoutBtn" class="w-full text-left px-4 py-2 text-sm text-red-400 hover:bg-red-500/10"><i class="fa fa-sign-out mr-2"></i>退出登录</button>
                </div>
            </div>
        </div>`;

    document.getElementById('changePwdBtn')?.addEventListener('click', openChangePasswordModal);
    document.getElementById('vipOpenBtn')?.addEventListener('click', openVIPModal);
    document.getElementById('logoutBtn')?.addEventListener('click', async () => {
        if (supabaseClient) await supabaseClient.auth.signOut();
        currentUser = null;
        currentUserProfile = null;
        updateUIForLoggedOutUser();
        window.showToast('已退出登录', 'info');
    });
}

function updateUIForLoggedOutUser() {
    const authSection = document.getElementById('auth-section');
    if (!authSection) return;
    authSection.innerHTML = `
        <button id="login-btn" class="bg-gradient-to-r from-blue-600 to-purple-600 hover:from-blue-700 hover:to-purple-700 text-white font-medium py-2 px-6 rounded-full transition-all flex items-center btn-shine">
            <i class="fa fa-user-circle mr-2"></i> 登录
        </button>`;
    document.getElementById('login-btn')?.addEventListener('click', openAuthModal);
}

// ========== Supabase 认证核心逻辑 ==========
async function fetchUserProfile() {
    if (!currentUser || !supabaseClient) return;
    try {
        const { data, error } = await supabaseClient
            .from('GameTogether')
            .select('*')
            .eq('id', currentUser.id)
            .single();
        currentUserProfile = (!error && data) ? data : { is_member: false };
    } catch {
        currentUserProfile = { is_member: false };
    }
}

async function checkAuthStatus() {
    if (!supabaseClient) { updateUIForLoggedOutUser(); return; }
    const { data: { session }, error } = await supabaseClient.auth.getSession();
    if (error || !session) {
        currentUser = null;
        currentUserProfile = null;
        updateUIForLoggedOutUser();
        return;
    }
    currentUser = session.user;
    await fetchUserProfile();
    updateUIForLoggedInUser();
}

async function handleLogin(e) {
    e.preventDefault();
    if (!supabaseClient) { window.showToast('系统离线', 'error'); return; }
    const submitBtn = document.getElementById('login-submit');
    const loader = document.getElementById('login-loading');
    const form = document.getElementById('login-form-element');

    setButtonLoading(submitBtn, loader, true, '立即登录');
    try {
        const { data, error } = await supabaseClient.auth.signInWithPassword({
            email: document.getElementById('login-email').value.trim(),
            password: document.getElementById('login-password').value
        });
        if (error) throw error;
        localStorage.setItem('gt_last_email', data.user?.email || document.getElementById('login-email').value.trim());
        currentUser = data.user;
        await fetchUserProfile();
        window.showToast('登录成功', 'success');
        updateUIForLoggedInUser();
        closeAuthModal();
    } catch (err) {
        let msg = err.message || '登录失败';
        if (msg.includes('Invalid login credentials')) msg = '邮箱或密码错误';
        else if (msg.includes('Email not confirmed')) msg = '请先验证邮箱后再登录';
        window.showToast(msg, 'error');
        shakeForm(form);
    } finally {
        setButtonLoading(submitBtn, loader, false, '立即登录');
    }
}

async function handleRegister(e) {
    e.preventDefault();
    if (!supabaseClient) { window.showToast('系统离线', 'error'); return; }

    const form = document.getElementById('register-form-element');
    const email = document.getElementById('register-email').value.trim().toLowerCase();
    const pwd = document.getElementById('register-password').value;
    const confirm = document.getElementById('register-confirm-password').value;

    if (!email) { window.showToast('请输入邮箱地址', 'error'); return; }
    if (pwd.length < 6) { window.showToast('密码至少需要6位', 'error'); shakeForm(form); return; }
    if (pwd !== confirm) { window.showToast('两次密码不一致', 'error'); shakeForm(form); return; }

    const submitBtn = document.getElementById('register-submit');
    const loader = document.getElementById('register-loading');
    setButtonLoading(submitBtn, loader, true, '立即注册');

    try {
        // 完全依赖数据库触发器自动创建 GameTogether 用户资料
        const { error } = await supabaseClient.auth.signUp({ email, password: pwd });
        if (error) {
            let msg = error.message;
            if (msg.includes('already registered')) {
                msg = '该邮箱已注册，请直接登录';
                switchToLogin();
            } else if (msg.includes('rate limit')) {
                msg = '操作过于频繁，请稍后再试';
            } else if (msg.includes('Invalid email')) {
                msg = '邮箱格式不正确';
            }
            window.showToast(msg, 'error');
            shakeForm(form);
            return;
        }
        window.showToast('注册成功！请查收验证邮件并登录', 'success');
        form.reset();
        switchToLogin();
    } catch {
        window.showToast('注册失败，请稍后重试', 'error');
        shakeForm(form);
    } finally {
        setButtonLoading(submitBtn, loader, false, '立即注册');
    }
}

async function handleChangePassword(e) {
    e.preventDefault();
    const newPwd = document.getElementById('new-password')?.value || '';
    const confirmPwd = document.getElementById('confirm-new-password')?.value || '';
    const submitBtn = document.getElementById('change-password-submit');
    const loader = document.getElementById('password-loading');

    if (newPwd.length < 6) { window.showToast('新密码至少需要6位', 'error'); return; }
    if (newPwd !== confirmPwd) { window.showToast('两次输入的新密码不一致', 'error'); return; }

    setButtonLoading(submitBtn, loader, true, '确认修改');
    try {
        const { error } = await supabaseClient.auth.updateUser({ password: newPwd });
        if (error) throw error;
        if (window.location.hash && (window.location.hash.includes('type=recovery') || window.location.hash.includes('access_token'))) {
            history.replaceState(null, '', window.location.pathname + window.location.search);
        }
        window.showToast('密码修改成功', 'success');
        closeChangePasswordModal();
    } catch (err) {
        window.showToast('修改失败：' + err.message, 'error');
    } finally {
        setButtonLoading(submitBtn, loader, false, '确认修改');
    }
}

// ========== 全局会员访问权限检查（方案 B：点击 MOD 详情及下载均校验） ==========
window.checkMemberAndAccess = function () {
    if (!currentUser) {
        window.showToast('请先登录', 'warning');
        openAuthModal();
        return false;
    }
    if (!currentUserProfile?.is_member) {
        openMemberRequiredModal();
        return false;
    }
    return true;
};

// ========== 初始化事件 ==========
document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('login-btn')?.addEventListener('click', openAuthModal);
    document.getElementById('close-auth-modal')?.addEventListener('click', closeAuthModal);
    document.getElementById('auth-backdrop')?.addEventListener('click', closeAuthModal);
    document.getElementById('tab-login')?.addEventListener('click', switchToLogin);
    document.getElementById('tab-register')?.addEventListener('click', switchToRegister);
    document.getElementById('login-form-element')?.addEventListener('submit', handleLogin);
    document.getElementById('register-form-element')?.addEventListener('submit', handleRegister);

    document.getElementById('close-password-modal')?.addEventListener('click', closeChangePasswordModal);
    document.getElementById('password-backdrop')?.addEventListener('click', closeChangePasswordModal);
    document.getElementById('change-password-form')?.addEventListener('submit', handleChangePassword);

    // 忘记密码链接
    document.querySelector('#login-form a[href="#"]')?.addEventListener('click', (e) => {
        e.preventDefault();
        closeAuthModal();
        openForgotPasswordModal();
    });

    // 密码可见性切换
    document.querySelectorAll('.toggle-password').forEach((btn) => {
        btn.addEventListener('click', () => {
            const target = document.getElementById(btn.dataset.target);
            if (!target) return;
            const isPwd = target.type === 'password';
            target.type = isPwd ? 'text' : 'password';
            const icon = btn.querySelector('i');
            if (icon) {
                icon.classList.toggle('fa-eye', !isPwd);
                icon.classList.toggle('fa-eye-slash', isPwd);
            }
        });
    });

    switchToLogin();
    checkAuthStatus();
    if (supabaseClient) {
        supabaseClient.auth.onAuthStateChange((event, session) => {
            if (event === 'PASSWORD_RECOVERY') {
                setTimeout(async () => {
                    if (session?.user) {
                        currentUser = session.user;
                        await fetchUserProfile();
                        updateUIForLoggedInUser();
                    }
                    openChangePasswordModal();
                    window.showToast('验证通过，请设置您的新密码', 'info');
                }, 0);
            }
        });
    }
});
