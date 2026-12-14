/* PWA：注册 Service Worker + “安装到手机”按钮
 * - 只在 https（或 localhost）下注册；直接双击打开 index.html（file://）时自动跳过，不影响使用
 * - 安卓 Chrome：捕获安装事件，点按钮即弹出系统安装框
 * - iPhone Safari：没有安装事件，改为提示“分享 → 添加到主屏幕”
 */
(function () {
  'use strict';

  // ---------- 1. 注册 Service Worker ----------
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js').catch((err) => console.warn('Service Worker 注册失败：', err));
    });
  }

  // ---------- 2. 安装按钮 ----------
  const isStandalone = () =>
    window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);

  let deferredPrompt = null;
  const box = () => document.getElementById('install-box');
  const hint = () => document.getElementById('install-hint');

  function refresh() {
    const el = box();
    if (!el) return;
    if (isStandalone()) { el.hidden = true; return; }       // 已经是 APP 形式运行，不用再显示
    if (deferredPrompt) { el.hidden = false; if (hint()) hint().textContent = '安装后桌面会有图标，全屏打开，没信号也能用。'; return; }
    if (isIOS) { el.hidden = false; if (hint()) hint().textContent = '点 Safari 底部的“分享”按钮，选“添加到主屏幕”。'; return; }
    el.hidden = true;
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    refresh();
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    refresh();
    if (typeof showToast === 'function') showToast('已安装到桌面 ✓');
  });

  document.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-action="install-app"]');
    if (!btn) return;
    if (deferredPrompt) {
      deferredPrompt.prompt();
      try { await deferredPrompt.userChoice; } catch (_) { /* ignore */ }
      deferredPrompt = null;
      refresh();
    } else if (typeof showToast === 'function') {
      showToast(isIOS ? '点底部“分享”→“添加到主屏幕”' : '请用浏览器菜单里的“安装应用 / 添加到主屏幕”');
    }
  });

  document.addEventListener('DOMContentLoaded', refresh);
})();
