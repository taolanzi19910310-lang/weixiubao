'use strict';

/* =====================================================================
 * 维修工单 —— unpaid.js（未收款页）
 *
 * UnpaidTab.render()           渲染首页里的“待收款”标签页
 * UnpaidTab.markPaid(orderId)  确认后把工单标记为已收款，并刷新所有相关页面
 *
 * 未收款 = 已完成但还没收到钱（isUnpaid，见 data.js）
 * 提醒方式：底部导航红色角标、首页提醒条（在 app.js）、欠款超过 OVERDUE_DAYS 天的标红
 * ===================================================================== */

const UnpaidTab = (() => {

  function shortDate(value) {
    const d = new Date(value);
    return isNaN(d) ? '' : `${d.getMonth() + 1}月${d.getDate()}日`;
  }

  /** 欠了几天：用完工时间算；没有完工时间时用创建时间 */
  function owedDays(o) {
    return daysSince(o.completedAt || o.createdAt);
  }

  function cardHTML(o) {
    const days = owedDays(o);
    const overdue = days >= OVERDUE_DAYS;
    const phone = String(o.customerPhone || '').trim();
    const tel = esc(phone.replace(/[^\d+]/g, ''));
    const ageText = days === 0 ? '今天完工' : `已欠 ${days} 天${overdue ? '（逾期）' : ''}`;

    const phoneLine = phone
      ? `<div class="unpaid-phone">
           <span>📱 ${esc(formatPhone(phone))}</span>
           <span class="unpaid-phone-btns">
             <button type="button" class="chip-btn" data-action="copy-phone" data-phone="${tel}">复制</button>
             <a class="call-btn" href="tel:${tel}" data-stop>拨打</a>
           </span>
         </div>`
      : '<div class="unpaid-phone muted">📱 未填写电话</div>';

    return `
      <article class="card order-card is-unpaid st-completed unpaid-card" data-order-id="${esc(o.id)}" role="button" tabindex="0">
        <div class="unpaid-top">
          <div>
            <div class="order-name">${esc(o.customerName) || '未命名客户'}</div>
            <div class="order-service">${esc(o.serviceType)} · 完工 ${esc(shortDate(o.completedAt || o.createdAt))}</div>
          </div>
          <div class="unpaid-amount">${formatMoney(o.totalAmount)}</div>
        </div>
        <div class="unpaid-age${overdue ? ' overdue' : ''}">${ageText}</div>
        ${phoneLine}
        <div class="unpaid-actions">
          <button type="button" class="btn btn-secondary btn-qr" data-action="show-qr" data-id="${esc(o.id)}">📲 收款码</button>
          <button type="button" class="btn btn-paid" data-action="mark-paid" data-id="${esc(o.id)}">✓ 标记已收款</button>
        </div>
      </article>`;
  }

  function render() {
    // 欠得最久的排在最前面，最该追的先看到
    const list = getUnpaidOrders()
      .sort((a, b) => new Date(a.completedAt || a.createdAt) - new Date(b.completedAt || b.createdAt));

    if (!list.length) {
      $('#unpaid-summary').innerHTML = '';
      $('#unpaid-list').innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">🎉</div>
          <p class="empty-title">没有未收款的工单</p>
          <p class="empty-desc">账都收齐了，真棒</p>
        </div>`;
      return;
    }

    const total = round2(list.reduce((sum, o) => sum + o.totalAmount, 0));
    const people = new Set(list.map((o) => o.customerId || o.customerPhone || o.customerName)).size;
    const overdueCount = list.filter((o) => owedDays(o) >= OVERDUE_DAYS).length;

    $('#unpaid-summary').innerHTML = `
      <div class="unpaid-hero">
        <div class="unpaid-hero-label">待收款合计</div>
        <div class="unpaid-hero-amount">${formatMoney(total)}</div>
        <div class="unpaid-hero-sub">
          共 ${list.length} 笔 · ${people} 位客户${overdueCount ? ` · <b>${overdueCount} 笔已逾期（超过 ${OVERDUE_DAYS} 天）</b>` : ''}
        </div>
      </div>`;
    $('#unpaid-list').innerHTML = list.map(cardHTML).join('');
  }

  /** 标记已收款：先确认一次，防止点错 */
  function markPaid(orderId) {
    const o = WorkOrderStore.getById(orderId);
    if (!o) return;
    if (!confirm(`确认已收到 ${o.customerName} 的 ${formatMoney(o.totalAmount)} 吗？`)) return;
    if (WorkOrderStore.update(orderId, { paid: true })) {
      showToast('已标记为已收款');
      renderAll();               // 列表、角标、提醒条、客户欠款标注一起刷新
      CustomerPage.refresh();    // 如果是在客户详情页上点的，也刷新那个页面
    }
  }

  return { render, markPaid };
})();
