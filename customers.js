'use strict';

/* =====================================================================
 * 维修工单 —— customers.js（客户管理）
 *
 * CustomersTab：首页里的“客户”标签页（列表 + 搜索 + 有欠款筛选）
 * CustomerPage：客户详情页（#/customer/<id>），显示资料、统计和全部历史工单
 *
 * 依赖：data.js；点击客户卡片的跳转在 app.js 里统一处理
 * ===================================================================== */

/* ---------------------------------------------------------------------
 * 客户列表
 * ------------------------------------------------------------------- */
const CustomersTab = (() => {
  const state = { search: '', onlyDebt: false };

  const digits = (s) => String(s || '').replace(/\D/g, '');

  function shortDate(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    return `${d.getMonth() + 1}月${d.getDate()}日`;
  }

  /** 搜索：姓名、地址按文字匹配；输入全是数字时按电话匹配（空格、横线不影响） */
  function matches(c, keyword) {
    const q = keyword.trim().toLowerCase();
    if (!q) return true;
    if (String(c.name || '').toLowerCase().includes(q)) return true;
    if (String(c.address || '').toLowerCase().includes(q)) return true;
    if (/^[\d\s+-]+$/.test(q)) {
      const d = digits(q);
      return d.length > 0 && digits(c.phone).includes(d);
    }
    return false;
  }

  function cardHTML(c, s) {
    const debt = s.unpaidCount > 0;
    const phone = String(c.phone || '').trim();
    const tel = esc(phone.replace(/[^\d+]/g, ''));

    return `
      <article class="card customer-card${debt ? ' has-debt' : ''}" data-customer-id="${esc(c.id)}">
        <div class="card-row">
          <div class="cust-name">${esc(c.name) || '未命名客户'}</div>
          ${debt ? `<span class="tag tag-due">欠款 ${formatMoney(s.unpaidAmount)}</span>` : ''}
        </div>
        <div class="card-sub">📞 ${phone ? esc(formatPhone(phone)) : '未填写电话'}</div>
        ${c.address ? `<div class="card-sub">📍 ${esc(c.address)}</div>` : ''}
        <div class="card-row cust-foot">
          <span class="muted">
            ${s.count} 个工单${s.lastAt ? ` · 最近 ${shortDate(s.lastAt)}` : ''}${debt ? ` · <b class="due-text">${s.unpaidCount} 笔未收款</b>` : ''}
          </span>
          ${phone ? `<a class="call-btn" href="tel:${tel}" data-stop>拨打</a>` : ''}
        </div>
      </article>`;
  }

  function render() {
    const stats = buildCustomerStats();
    const statOf = (c) => stats[c.id] || EMPTY_CUSTOMER_STATS;
    const all = CustomerStore.getAll();
    const debtCount = all.filter((c) => statOf(c).unpaidCount > 0).length;

    // 筛选按钮：全部 / 有欠款（有欠款时标红）
    $('#customer-filters').innerHTML = [
      { key: 'all', label: '全部', count: all.length, alert: false },
      { key: 'debt', label: '有欠款', count: debtCount, alert: debtCount > 0 }
    ].map((f) => {
      const active = (f.key === 'debt') === state.onlyDebt;
      return `<button class="chip${active ? ' active' : ''}${f.alert ? ' chip-alert' : ''}" data-cfilter="${f.key}">
                <span>${f.label}</span><span class="chip-count">${f.count}</span>
              </button>`;
    }).join('');

    let list = all.filter((c) => matches(c, state.search));
    if (state.onlyDebt) list = list.filter((c) => statOf(c).unpaidCount > 0);

    // 最近有工单的客户排在前面
    const activeTime = (c) => statOf(c).lastAt || new Date(c.createdAt).getTime() || 0;
    list.sort((a, b) => activeTime(b) - activeTime(a));

    let emptyText = '还没有客户<br>新建工单时会自动添加客户';
    if (state.search.trim()) emptyText = '没有找到匹配的客户';
    else if (state.onlyDebt) emptyText = '没有欠款的客户 🎉';

    $('#customer-list').innerHTML = list.length
      ? list.map((c) => cardHTML(c, statOf(c))).join('')
      : `<div class="empty">${emptyText}</div>`;
  }

  function bind() {
    $('#customer-search').addEventListener('input', (e) => {
      state.search = e.target.value;
      render();
    });
    $('#customer-filters').addEventListener('click', (e) => {
      const chip = e.target.closest('[data-cfilter]');
      if (!chip) return;
      state.onlyDebt = chip.dataset.cfilter === 'debt';
      render();
    });
  }

  document.addEventListener('DOMContentLoaded', bind);
  return { render };
})();

/* ---------------------------------------------------------------------
 * 客户详情页
 * ------------------------------------------------------------------- */
const CustomerPage = (() => {
  let customer = null;

  const row = (label, html) =>
    `<div class="info-row"><span class="info-label">${label}</span><span class="info-value">${html}</span></div>`;

  /** 历史工单里的一行（点击进入工单详情，由 app.js 统一处理 .order-card 的点击） */
  function historyRowHTML(o) {
    const unpaid = isUnpaid(o);
    let payTag = '';
    if (unpaid) payTag = '<span class="tag tag-due">未收款</span>';
    else if (o.status === STATUS.COMPLETED && o.paid) payTag = '<span class="tag tag-paid">已收款</span>';

    const when = formatAppointment(o.appointmentTime) || formatFull(o.createdAt);

    return `
      <article class="card order-card st-${esc(o.status)}${unpaid ? ' is-unpaid' : ''}"
               data-order-id="${esc(o.id)}" role="button" tabindex="0">
        <div class="order-head">
          <div>
            <div class="order-name hist-service">${esc(o.serviceType)}</div>
            <div class="order-service">${esc(when)}</div>
          </div>
          <span class="badge badge-${esc(o.status)}">${STATUS_TEXT[o.status] || ''}</span>
        </div>
        <div class="order-foot">
          <span><span class="amount-label">合计 </span><strong class="amount${unpaid ? ' due' : ''}">${formatMoney(o.totalAmount)}</strong></span>
          ${payTag}
        </div>
        ${unpaid ? `<button type="button" class="btn btn-paid btn-sm" data-action="mark-paid" data-id="${esc(o.id)}">✓ 标记已收款</button>` : ''}
      </article>`;
  }

  function render() {
    const c = customer;
    const s = buildCustomerStats()[c.id] || EMPTY_CUSTOMER_STATS;
    const debt = s.unpaidCount > 0;
    const phone = String(c.phone || '').trim();
    const tel = esc(phone.replace(/[^\d+]/g, ''));

    const orders = WorkOrderStore.getByCustomer(c.id)
      .sort((a, b) => new Date(b.appointmentTime || b.createdAt) - new Date(a.appointmentTime || a.createdAt));

    $('#customer-body').innerHTML = `
      <section class="panel cust-hero${debt ? ' has-debt' : ''}">
        <div class="cust-hero-name">
          <span>${esc(c.name) || '未命名客户'}</span>
          ${debt ? `<span class="tag tag-due">欠款 ${formatMoney(s.unpaidAmount)}</span>` : ''}
        </div>
        ${row('电话', phone
          ? `<span class="cust-phone-num">${esc(formatPhone(phone))}</span>
             <span class="cust-phone-btns">
               <button type="button" class="chip-btn call-sm" data-action="copy-phone" data-phone="${tel}">复制</button>
               <a class="call-btn call-sm" href="tel:${tel}" data-stop>拨打</a>
             </span>`
          : '未填写')}
        ${row('地址', esc(c.address) || '未填写')}
        ${c.remark ? row('备注', esc(c.remark)) : ''}
        ${row('建档时间', esc(formatDateOnly(c.createdAt)))}
      </section>

      <section class="panel">
        <div class="stat-grid">
          <div class="stat-box"><strong>${s.count}</strong><span>工单数</span></div>
          <div class="stat-box"><strong>${formatMoney(s.receivedAmount)}</strong><span>已收款</span></div>
          <div class="stat-box${debt ? ' due' : ''}"><strong>${formatMoney(s.unpaidAmount)}</strong><span>未收款${debt ? `（${s.unpaidCount} 笔）` : ''}</span></div>
        </div>
      </section>

      <section class="panel">
        <h2 class="panel-title">历史工单（${orders.length}）</h2>
        <div class="list">
          ${orders.length ? orders.map(historyRowHTML).join('') : '<div class="muted">还没有工单</div>'}
        </div>
      </section>`;
  }

  /** 在这个页面上标记了收款等操作后，重新读取数据刷新 */
  function refresh() {
    if (!customer || $('#page-customer').hidden) return;
    const latest = CustomerStore.getById(customer.id);
    if (!latest) return;
    customer = latest;
    render();
  }

  function open(customerId) {
    const c = CustomerStore.getById(customerId);
    if (!c) return false;
    customer = c;
    render();
    return true;
  }

  function bind() {
    $('#customer-back').addEventListener('click', () => goBack('#/'));
    $('#customer-new-order').addEventListener('click', () => {
      if (customer) navigate('#/order/new?customer=' + encodeURIComponent(customer.id));
    });
  }

  document.addEventListener('DOMContentLoaded', bind);
  return { open, refresh };
})();
