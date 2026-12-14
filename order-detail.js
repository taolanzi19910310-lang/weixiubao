'use strict';

/* =====================================================================
 * 维修工单 —— order-detail.js（工单详情页 + 照片大图预览）
 *
 * DetailPage.open(orderId)：显示工单详情；找不到返回 false
 * Lightbox.open(urls, index) / Lightbox.close()：全屏看照片，可左右滑动
 * ===================================================================== */

/* ---------------------------------------------------------------------
 * 照片大图预览（详情页、完工记录页共用）
 * ------------------------------------------------------------------- */
const Lightbox = (() => {
  let list = [];
  let index = 0;
  let startX = null;

  const root = () => document.getElementById('lightbox');

  function show() {
    $('#lb-img').src = list[index];
    $('#lb-count').textContent = list.length > 1 ? `${index + 1} / ${list.length}` : '';
    $('#lb-prev').hidden = $('#lb-next').hidden = list.length < 2;
  }

  function open(urls, i = 0) {
    if (!urls || !urls.length) return;
    list = urls;
    index = Math.min(Math.max(i, 0), urls.length - 1);
    show();
    root().hidden = false;
  }

  function close() {
    const el = root();
    if (!el || el.hidden) return;
    el.hidden = true;
    $('#lb-img').removeAttribute('src');
  }

  function step(delta) {
    index = (index + delta + list.length) % list.length;
    show();
  }

  function bind() {
    const el = root();
    $('#lb-close').addEventListener('click', close);
    $('#lb-prev').addEventListener('click', () => step(-1));
    $('#lb-next').addEventListener('click', () => step(1));
    el.addEventListener('click', (e) => {
      if (e.target === el || e.target.id === 'lb-img') close();   // 点空白处或图片本身关闭
    });
    el.addEventListener('touchstart', (e) => { startX = e.touches[0].clientX; }, { passive: true });
    el.addEventListener('touchend', (e) => {
      if (startX === null) return;
      const dx = e.changedTouches[0].clientX - startX;
      startX = null;
      if (Math.abs(dx) > 50 && list.length > 1) step(dx < 0 ? 1 : -1);   // 左滑下一张，右滑上一张
    });
  }

  document.addEventListener('DOMContentLoaded', bind);
  return { open, close };
})();

/* ---------------------------------------------------------------------
 * 工单详情页
 * ------------------------------------------------------------------- */
const DetailPage = (() => {
  let order = null;

  const urlId = () => encodeURIComponent(order.id);

  function infoRow(label, valueHTML) {
    return `<div class="info-row"><span class="info-label">${label}</span><span class="info-value">${valueHTML}</span></div>`;
  }

  function photoBlock(title, photos, group) {
    if (!photos.length) {
      return `<div class="photo-block"><div class="photo-title">${title}</div><div class="muted">未上传照片</div></div>`;
    }
    const thumbs = photos.map((src, i) => `
      <button type="button" class="photo" data-group="${group}" data-index="${i}">
        <img src="${esc(src)}" alt="${title}${i + 1}">
      </button>`).join('');
    return `<div class="photo-block"><div class="photo-title">${title}（${photos.length} 张，点击查看大图）</div><div class="photo-grid">${thumbs}</div></div>`;
  }

  /** 完工记录 / 维修备注 */
  function recordPanel(o) {
    const noteHTML = o.repairNote ? `<div class="record-note">${esc(o.repairNote)}</div>` : '';

    if (o.status !== STATUS.COMPLETED) {
      return o.repairNote ? `<section class="panel"><h2 class="panel-title">维修备注</h2>${noteHTML}</section>` : '';
    }
    return `
      <section class="panel">
        <div class="panel-head">
          <h2 class="panel-title">完工记录</h2>
          <button type="button" class="mini-btn" data-act="complete">修改</button>
        </div>
        ${noteHTML || '<div class="muted">没有填写维修说明</div>'}
        ${photoBlock('维修前', o.photosBefore || [], 'before')}
        ${photoBlock('维修后', o.photosAfter || [], 'after')}
      </section>`;
  }

  /** 底部操作栏：不同状态显示不同按钮 */
  function actionsHTML(o) {
    const edit = '<button type="button" class="btn btn-secondary" data-act="edit">编辑</button>';
    switch (o.status) {
      case STATUS.PENDING:
        return edit + '<button type="button" class="btn btn-primary" data-act="start">开始服务</button>';
      case STATUS.PROCESSING:
        return edit + '<button type="button" class="btn btn-primary" data-act="complete">填写完工记录</button>';
      default:
        return o.paid
          ? edit + '<button type="button" class="btn btn-done" disabled>✓ 已收款，已结清</button>'
          : edit + '<button type="button" class="btn btn-secondary" data-act="qr">📲 收款码</button>' +
            '<button type="button" class="btn btn-primary" data-act="paid">标记已收款</button>';
    }
  }

  function render() {
    const o = order;
    const items = o.items || [];
    const unpaid = isUnpaid(o);
    const phone = String(o.customerPhone || '').trim();
    const telHref = esc(phone.replace(/[^\d+]/g, ''));

    let payTag = '';
    if (unpaid) payTag = '<span class="tag tag-due">未收款</span>';
    else if (o.status === STATUS.COMPLETED && o.paid) payTag = '<span class="tag tag-paid">已收款</span>';

    const itemsHTML = items.length
      ? items.map((it) => `
          <div class="line-item">
            <div>
              <div class="line-name">${esc(it.name)}</div>
              <div class="line-calc">${formatMoney(it.price)} × ${esc(it.quantity)}</div>
            </div>
            <div class="line-sub">${formatMoney(it.subtotal)}</div>
          </div>`).join('')
      : '<div class="muted">还没有收费项目</div>';

    $('#detail-body').innerHTML = `
      <section class="panel hero st-${esc(o.status)}">
        <div class="hero-top">
          <span class="badge badge-${esc(o.status)}">${STATUS_TEXT[o.status] || ''}</span>
          ${payTag}
          <span class="hero-no">单号 ${esc(orderNo(o))}</span>
        </div>
        <div class="hero-amount${unpaid ? ' due' : ''}">${formatMoney(o.totalAmount)}</div>
        <div class="hero-sub">${esc(o.serviceType)} · 共 ${items.length} 个项目</div>
      </section>

      <section class="panel">
        <h2 class="panel-title">客户信息</h2>
        ${infoRow('姓名', esc(o.customerName) || '未填写')}
        ${infoRow('电话', phone
          ? `${esc(formatPhone(phone))}<a class="call-btn call-sm" href="tel:${telHref}">拨打</a>`
          : '未填写')}
        ${infoRow('地址', esc(o.address) || '未填写')}
      </section>

      <section class="panel">
        <h2 class="panel-title">工单信息</h2>
        ${infoRow('服务类型', esc(o.serviceType))}
        ${infoRow('预约时间', esc(formatFull(o.appointmentTime)) || '未约定')}
        ${infoRow('创建时间', esc(formatFull(o.createdAt)))}
        ${o.completedAt ? infoRow('完成时间', esc(formatFull(o.completedAt))) : ''}
      </section>

      <section class="panel">
        <h2 class="panel-title">维修项目</h2>
        ${itemsHTML}
        <div class="line-total"><span>总金额</span><strong>${formatMoney(o.totalAmount)}</strong></div>
      </section>

      ${recordPanel(o)}
    `;

    $('#detail-actions').innerHTML = actionsHTML(o);
  }

  function reload() {
    order = WorkOrderStore.getById(order.id);
    render();
  }

  function onClick(e) {
    if (!order) return;

    const photo = e.target.closest('.photo[data-group]');
    if (photo) {
      const list = photo.dataset.group === 'before' ? order.photosBefore : order.photosAfter;
      Lightbox.open(list, Number(photo.dataset.index));
      return;
    }

    const act = e.target.closest('[data-act]');
    if (!act) return;

    switch (act.dataset.act) {
      case 'start':
        if (WorkOrderStore.update(order.id, { status: STATUS.PROCESSING })) {
          showToast('已开始服务');
          reload();
          window.scrollTo(0, 0);
        }
        break;

      case 'edit':
        navigate(`#/order/${urlId()}/edit`);
        break;

      case 'complete':
        navigate(`#/order/${urlId()}/complete`);
        break;

      case 'qr':
        Settings.show(order.id);
        break;

      case 'paid':
        if (confirm(`确认已收到 ${formatMoney(order.totalAmount)} 吗？`)) {
          if (WorkOrderStore.update(order.id, { paid: true })) {
            showToast('已标记为已收款');
            reload();
          }
        }
        break;
    }
  }

  function bind() {
    $('#detail-back').addEventListener('click', () => goBack('#/'));
    $('#detail-quote-btn').addEventListener('click', () => {
      if (order) navigate(`#/order/${urlId()}/quote`);
    });
    $('#page-detail').addEventListener('click', onClick);
  }

  function open(orderId) {
    const o = WorkOrderStore.getById(orderId);
    if (!o) return false;
    order = o;
    render();
    return true;
  }

  document.addEventListener('DOMContentLoaded', bind);
  return { open };
})();
