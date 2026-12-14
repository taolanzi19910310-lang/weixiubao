'use strict';

/* =====================================================================
 * 维修工单 —— app.js（首页：工单 / 待收款 / 客户 三个标签）
 * 依赖：data.js（数据层）、customers.js、unpaid.js、各子页面脚本、router.js
 * ===================================================================== */

/** 首页筛选项：key / 显示名 / 过滤条件 */
const FILTERS = [
  { key: 'all',        label: '全部',   test: () => true },
  { key: 'pending',    label: '待上门', test: (o) => o.status === STATUS.PENDING },
  { key: 'processing', label: '进行中', test: (o) => o.status === STATUS.PROCESSING },
  { key: 'completed',  label: '已完成', test: (o) => o.status === STATUS.COMPLETED },
  { key: 'unpaid',     label: '未收款', test: isUnpaid }
];

/** 各筛选下没有数据时的提示 */
const EMPTY_FILTER_TEXT = {
  pending:    ['📭', '没有待上门的工单', '新接的活会出现在这里'],
  processing: ['🔧', '没有进行中的工单', '开始处理的工单会出现在这里'],
  completed:  ['📂', '还没有已完成的工单', '完工后的工单会归到这里'],
  unpaid:     ['🎉', '没有未收款的工单', '账都收齐了，真棒']
};

const FILTER_STORAGE_KEY = 'repairapp.filter';

function loadFilter() {
  try {
    const f = sessionStorage.getItem(FILTER_STORAGE_KEY);
    return FILTERS.some((x) => x.key === f) ? f : 'all';
  } catch (err) {
    return 'all';
  }
}

function saveFilter(key) {
  try { sessionStorage.setItem(FILTER_STORAGE_KEY, key); } catch (err) { /* 忽略 */ }
}

const ui = {
  tab: 'home',
  filter: loadFilter()    // 记住筛选，从详情页返回时不用重选
};

const TAB_TITLES = { home: '维修工单', unpaid: '待收款', customers: '客户' };

/* ---- 页面跳转（切换逻辑在 router.js） ---- */

/** 点击工单卡片：进入工单详情 */
function openOrderDetail(orderId) {
  navigate('#/order/' + encodeURIComponent(orderId));
}

/** 新建工单 */
function openNewOrder() {
  navigate('#/order/new');
}

/** 点击客户卡片：进入客户详情 */
function openCustomer(customerId) {
  navigate('#/customer/' + encodeURIComponent(customerId));
}

/* ---- 卡片模板 ---- */

function orderCardHTML(o) {
  const unpaid = isUnpaid(o);
  const phoneRaw = String(o.customerPhone || '').trim();
  const telHref = esc(phoneRaw.replace(/[^\d+]/g, ''));
  const timeText = formatAppointment(o.appointmentTime);

  let payTag = '';
  if (unpaid) payTag = '<span class="tag tag-due">未收款</span>';
  else if (o.status === STATUS.COMPLETED && o.paid) payTag = '<span class="tag tag-paid">已收款</span>';

  const phoneLine = phoneRaw
    ? `<div class="order-line">
         <span>📱 ${esc(formatPhone(phoneRaw))}</span>
         <a class="call-btn" href="tel:${telHref}" data-stop>拨打</a>
       </div>`
    : '<div class="order-line muted">📱 未填写电话</div>';

  return `
    <article class="card order-card st-${esc(o.status)}${unpaid ? ' is-unpaid' : ''}"
             data-order-id="${esc(o.id)}" role="button" tabindex="0">
      <div class="order-head">
        <div>
          <div class="order-name">${esc(o.customerName) || '未命名客户'}</div>
          <div class="order-service">${esc(o.serviceType)}</div>
        </div>
        <span class="badge badge-${esc(o.status)}">${STATUS_TEXT[o.status] || ''}</span>
      </div>
      <div class="order-line order-time${timeText ? '' : ' empty-time'}">🕒 ${timeText ? esc(timeText) : '未约定时间'}</div>
      ${phoneLine}
      <div class="order-foot">
        <span><span class="amount-label">合计 </span><strong class="amount${unpaid ? ' due' : ''}">${formatMoney(o.totalAmount)}</strong></span>
        ${payTag}
      </div>
    </article>`;
}

function emptyStateHTML(filterKey, totalOrders) {
  // 完全没有工单：引导新建
  if (totalOrders === 0) {
    return `
      <div class="empty-state">
        <div class="empty-icon">🛠️</div>
        <p class="empty-title">还没有工单</p>
        <p class="empty-desc">接到活儿，先记一笔吧</p>
        <button class="btn btn-primary" data-action="new-order">＋ 新建工单</button>
      </div>`;
  }
  // 有工单，但当前筛选下没有
  const [icon, title, desc] = EMPTY_FILTER_TEXT[filterKey] || ['📭', '这里还没有工单', ''];
  return `
    <div class="empty-state">
      <div class="empty-icon">${icon}</div>
      <p class="empty-title">${esc(title)}</p>
      <p class="empty-desc">${esc(desc)}</p>
    </div>`;
}

/* ---- 首页：筛选 + 列表 ---- */

function sortOrders(orders, filterKey) {
  const rank = { pending: 0, processing: 1, completed: 2 };
  return orders.slice().sort((a, b) => {
    // 未收款：欠得最久的排最前，方便追款
    if (filterKey === 'unpaid') {
      return new Date(a.completedAt || a.createdAt) - new Date(b.completedAt || b.createdAt);
    }
    if (a.status !== b.status) return rank[a.status] - rank[b.status];
    const ta = new Date(a.appointmentTime || a.createdAt);
    const tb = new Date(b.appointmentTime || b.createdAt);
    // 未完成：预约时间由近到远；已完成：最近完成的在前
    return a.status === STATUS.COMPLETED ? tb - ta : ta - tb;
  });
}

function renderFilters(allOrders) {
  $('#order-filters').innerHTML = FILTERS.map((f) => {
    const count = allOrders.filter(f.test).length;
    const cls = [
      'chip',
      f.key === ui.filter ? 'active' : '',
      f.key === 'unpaid' && count > 0 ? 'chip-alert' : ''
    ].filter(Boolean).join(' ');
    return `<button class="${cls}" data-filter="${f.key}">
              <span>${f.label}</span><span class="chip-count">${count}</span>
            </button>`;
  }).join('');

  // 筛选条可以横向滚动：把选中的按钮滚到中间，避免刷新后它被挤出屏幕
  const bar = $('#order-filters');
  const active = $('.chip.active', bar);
  if (active) {
    const offset = active.getBoundingClientRect().left - bar.getBoundingClientRect().left + bar.scrollLeft;
    bar.scrollLeft = Math.max(0, offset - (bar.clientWidth - active.offsetWidth) / 2);
  }
}

/** 首页顶部的未收款提醒条：有欠款时提醒，点一下去“待收款”标签处理 */
function renderUnpaidBanner(allOrders) {
  const unpaid = allOrders.filter(isUnpaid);
  const banner = $('#unpaid-banner');
  if (!unpaid.length || ui.filter === 'unpaid') {
    banner.hidden = true;
    return;
  }
  const total = round2(unpaid.reduce((sum, o) => sum + o.totalAmount, 0));
  const overdue = unpaid.filter((o) => daysSince(o.completedAt || o.createdAt) >= OVERDUE_DAYS).length;
  banner.hidden = false;
  banner.innerHTML = `
    <span>💰 ${unpaid.length} 笔未收款，共 <b>${formatMoney(total)}</b>${overdue ? `（${overdue} 笔已逾期）` : ''}</span>
    <span class="banner-go">去处理 ›</span>`;
}

function renderHome() {
  const all = WorkOrderStore.getAll();
  renderFilters(all);
  renderUnpaidBanner(all);

  const filter = FILTERS.find((f) => f.key === ui.filter) || FILTERS[0];
  const list = sortOrders(all.filter(filter.test), filter.key);

  // 概要：共几单 + 待收款合计
  const due = round2(list.filter(isUnpaid).reduce((s, o) => s + o.totalAmount, 0));
  $('#list-summary').innerHTML = list.length
    ? `<span>共 ${list.length} 单</span>${due > 0 ? `<span class="due">待收款 ${formatMoney(due)}</span>` : ''}`
    : '';

  $('#order-list').innerHTML = list.length
    ? list.map(orderCardHTML).join('')
    : emptyStateHTML(filter.key, all.length);
}

/** 底部导航“待收款”上的红色角标 */
function renderTabBadge() {
  const n = getUnpaidOrders().length;
  const badge = $('#tab-unpaid-badge');
  badge.textContent = n > 99 ? '99+' : String(n);
  badge.hidden = n === 0;
}

function renderAll() {
  renderHome();
  UnpaidTab.render();
  CustomersTab.render();
  renderTabBadge();
  if (typeof Settings !== 'undefined') Settings.refresh();
}

function switchTab(tab) {
  ui.tab = tab;
  $$('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + tab));
  $$('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === tab));
  $('#page-title').textContent = TAB_TITLES[tab] || '';
  $('#btn-new-order').hidden = tab !== 'home';   // 新建工单按钮只在“首页”标签出现
  window.scrollTo(0, 0);
  renderAll();
}

/* ---- 事件绑定（事件委托） ---- */

function bindEvents() {
  // 底部导航
  $('#tabbar').addEventListener('click', (e) => {
    const btn = e.target.closest('.tab');
    if (btn) switchTab(btn.dataset.tab);
  });

  // 状态筛选
  $('#order-filters').addEventListener('click', (e) => {
    const chip = e.target.closest('.chip');
    if (!chip) return;
    ui.filter = chip.dataset.filter;
    saveFilter(ui.filter);
    renderHome();
    window.scrollTo(0, 0);   // 切换筛选后回到列表顶部
  });

  // 全局点击：按钮 / 卡片
  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-stop]')) return;   // 点“拨打”只打电话，不触发卡片点击

    const action = e.target.closest('[data-action]');
    if (action) {
      handleAction(action.dataset.action, action);
      return;
    }

    const orderCard = e.target.closest('.order-card');
    if (orderCard) {
      openOrderDetail(orderCard.dataset.orderId);
      return;
    }

    const customerCard = e.target.closest('.customer-card');
    if (customerCard) openCustomer(customerCard.dataset.customerId);
  });

  // 键盘：卡片获得焦点时按回车也能进入
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !e.target.classList) return;
    if (e.target.classList.contains('order-card')) openOrderDetail(e.target.dataset.orderId);
  });

  // 从缓存返回（或其他标签页改了数据）时，刷新页面内容
  window.addEventListener('pageshow', (e) => { if (e.persisted) renderAll(); });
  window.addEventListener('storage', renderAll);
}

function handleAction(action, el) {
  switch (action) {
    case 'new-order':
      openNewOrder();
      break;

    case 'go-unpaid':
      switchTab('unpaid');
      break;

    case 'mark-paid':
      UnpaidTab.markPaid(el.dataset.id);
      break;

    case 'copy-phone':
      copyPhone(el.dataset.phone);
      break;

    case 'reset-sample':
      if (confirm('确定重置为示例数据吗？现有数据会被覆盖。')) {
        seedSampleData();
        renderAll();
        showToast('已重置为示例数据');
      }
      break;

    case 'clear-all':
      if (confirm('确定清空所有客户和工单吗？此操作无法恢复。')) {
        CustomerStore.clear();
        WorkOrderStore.clear();
        // 标记为已初始化，避免刷新后又自动写入示例数据
        Storage.set(STORAGE_KEYS.meta, { seeded: true, cleared: true });
        renderAll();
        showToast('已清空所有数据');
      }
      break;
  }
}

/* ---- 启动 ---- */
function init() {
  initData();
  bindEvents();
  initRouter();   // 按地址栏决定显示首页还是子页面（首页会在里面渲染）
}

if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', init);
}
