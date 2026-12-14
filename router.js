'use strict';

/* =====================================================================
 * 维修工单 —— router.js（页面切换）
 *
 * 整个应用只有一个 index.html，用地址栏 # 后面的内容决定显示哪个页面：
 *   #/                          首页（工单 / 待收款 / 客户 三个标签）
 *   #/order/new                 新建工单
 *   #/order/new?customer=<id>   为某个老客户新建工单（自动带入客户资料）
 *   #/order/<id>                工单详情
 *   #/order/<id>/edit           编辑工单
 *   #/order/<id>/complete       填写 / 修改完工记录
 *   #/order/<id>/quote          报价单
 *   #/customer/<id>             客户详情（含全部历史工单）
 *
 * 好处：不刷新页面、数据共享；手机返回键 / 浏览器后退键天然可用；
 *       直接双击 index.html（file://）也能正常工作。
 *
 * 站内每前进一层，历史记录的 state 里的深度 d 就 +1：
 *   d > 0  表示是从站内点进来的，“返回”直接 history.back()；
 *   d = 0  表示是直接打开的链接，没有上一页可退，“返回”改成跳到指定的上级页面。
 * ===================================================================== */

let homeScrollY = 0;      // 离开首页时记住滚动位置，返回时恢复
let flashMessage = '';    // 切换页面后显示一次的提示，如“工单已创建”
let lastRouteKey = '';    // 用来避免 popstate 和 hashchange 同时触发造成重复渲染

const PAGE_IDS = {
  home: 'page-home',
  detail: 'page-detail',
  edit: 'page-edit',
  complete: 'page-complete',
  quote: 'page-quote',
  customer: 'page-customer'
};

function setFlash(message) {
  flashMessage = message;
}

function currentDepth() {
  const s = history.state;
  return s && typeof s.d === 'number' ? s.d : 0;
}

/** 解析当前地址 */
function currentRoute() {
  const hash = location.hash;

  let m = hash.match(/^#\/order\/new(?:\?customer=([^&#]+))?$/);
  if (m) return { name: 'edit', id: null, customerId: m[1] ? decodeURIComponent(m[1]) : '' };

  m = hash.match(/^#\/customer\/([^/?#]+)$/);
  if (m) return { name: 'customer', id: decodeURIComponent(m[1]) };

  m = hash.match(/^#\/order\/([^/?#]+)(?:\/(edit|complete|quote))?$/);
  if (m) return { name: m[2] || 'detail', id: decodeURIComponent(m[1]) };

  return { name: 'home' };
}

/** 往前进一层：navigate('#/order/xxx') */
function navigate(hash) {
  if (currentRoute().name === 'home') homeScrollY = window.scrollY;
  try {
    history.pushState({ d: currentDepth() + 1 }, '', hash);
    route();
  } catch (err) {
    location.hash = hash;    // 个别环境不允许 pushState 时降级（此时“返回”会走跳转上级页面）
  }
}

/** 返回上一页；直接打开链接、没有历史可退时，跳到 fallbackHash */
function goBack(fallbackHash) {
  if (currentDepth() > 0) history.back();
  else location.replace(fallbackHash || '#/');
}

/** 一步回到首页（删除工单后用：详情页已经不存在了，不能退回去） */
function goHome() {
  const d = currentDepth();
  if (d > 0) history.go(-d);
  else location.replace('#/');
}

function showPage(name) {
  Object.keys(PAGE_IDS).forEach((key) => {
    document.getElementById(PAGE_IDS[key]).hidden = key !== name;
  });
  document.body.classList.toggle('on-sub', name !== 'home');   // 子页面底部有固定栏，提示要抬高
}

/** 根据当前地址显示对应页面 */
function route() {
  lastRouteKey = location.hash + '|' + currentDepth();
  const r = currentRoute();
  Lightbox.close();

  if (r.name === 'home') {
    showPage('home');
    renderAll();                              // 重新读取 localStorage，列表立刻反映最新数据
    window.scrollTo(0, homeScrollY);
    homeScrollY = 0;
  } else {
    const pages = {
      detail: DetailPage,
      edit: EditPage,
      complete: CompletePage,
      quote: QuotePage,
      customer: CustomerPage
    };
    const result = pages[r.name].open(r.id, r);   // true 成功；false 不存在；字符串 = 改去这个地址
    if (result !== true) {
      if (result === false) showToast(r.name === 'customer' ? '找不到这位客户' : '找不到这个工单');
      location.replace(typeof result === 'string' ? result : '#/');
      return;
    }
    showPage(r.name);
    $('#toast').classList.remove('show');     // 上一个页面遗留的提示不带过来
    window.scrollTo(0, 0);
  }

  if (flashMessage) {
    showToast(flashMessage);
    flashMessage = '';
  }
}

function onHistoryChange() {
  if (location.hash + '|' + currentDepth() !== lastRouteKey) route();
}

function initRouter() {
  try { history.scrollRestoration = 'manual'; } catch (err) { /* 忽略 */ }
  window.addEventListener('popstate', onHistoryChange);
  window.addEventListener('hashchange', onHistoryChange);
  route();
}
