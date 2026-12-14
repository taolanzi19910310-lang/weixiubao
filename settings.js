/* 设置与数据：① 数据备份（导出 / 导入）  ② 我的收款码（微信 / 支付宝）
 *
 * 收款码的用法：师傅上传自己的收款码图片 → 客户扫码付款 → 钱直接进师傅自己的微信/支付宝。
 * APP 不经手任何资金，所以不涉及提现。
 *
 * 备份文件是普通的 .json 文件，包含：客户、工单（含照片）、个人资料（含收款码）。
 */
const Settings = (() => {
  const LAST_BACKUP_KEY = 'repairapp.lastBackup';
  const FIRST_USE_KEY = 'repairapp.firstUse';
  const STALE_DAYS = 7;          // 超过几天没备份就提醒
  const QR_MAX_EDGE = 720;       // 收款码图片最长边（保证能扫出来，又不占太多空间）
  const QR_KINDS = { wechat: '微信', alipay: '支付宝' };

  /* ======================= 备份：导出 ======================= */

  function pad(n) { return String(n).padStart(2, '0'); }

  function buildBackup() {
    return {
      app: 'weixiubao',
      version: 1,
      exportedAt: new Date().toISOString(),
      customers: Storage.get(STORAGE_KEYS.customers, []),
      workOrders: Storage.get(STORAGE_KEYS.workOrders, []),
      profile: getProfile()
    };
  }

  function backupFileName() {
    const d = new Date();
    return `维修宝备份-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.json`;
  }

  function markBackedUp() {
    try { localStorage.setItem(LAST_BACKUP_KEY, String(Date.now())); } catch (_) { /* ignore */ }
    refresh();
  }

  function makeBackupBlob() {
    return new Blob([JSON.stringify(buildBackup())], { type: 'application/json' });
  }

  function exportBackup() {
    const blob = makeBackupBlob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = backupFileName();
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    markBackedUp();
    showToast('备份已导出，请在“下载”里找到它');
  }

  /** 用系统“分享”把备份发给微信 / 文件传输助手等（支持的手机才显示这个按钮） */
  async function shareBackup() {
    const file = new File([makeBackupBlob()], backupFileName(), { type: 'application/json' });
    try {
      await navigator.share({ files: [file], title: '维修宝数据备份' });
      markBackedUp();
    } catch (err) {
      if (err && err.name === 'AbortError') return;     // 用户自己取消
      showToast('这个手机不能直接发送，请用“导出备份”');
    }
  }

  const canShareFiles = () => {
    try {
      const probe = new File(['{}'], 'a.json', { type: 'application/json' });
      return !!(navigator.canShare && navigator.canShare({ files: [probe] }));
    } catch (_) { return false; }
  };

  /* ======================= 备份：导入 ======================= */

  /** 检查备份文件格式；有问题返回错误文字，没问题返回 ''。 */
  function validateBackup(data) {
    if (!data || typeof data !== 'object') return '不是有效的备份文件';
    if (!Array.isArray(data.customers) || !Array.isArray(data.workOrders)) return '备份文件里缺少客户或工单数据';
    const okId = (x) => x && typeof x === 'object' && typeof x.id === 'string' && x.id;
    if (!data.customers.every(okId)) return '客户数据有损坏';
    if (!data.workOrders.every((o) => okId(o) && STATUS_TEXT[o.status])) return '工单数据有损坏';
    return '';
  }

  function applyBackup(data) {
    const snapshot = {};
    const keys = [STORAGE_KEYS.customers, STORAGE_KEYS.workOrders, STORAGE_KEYS.meta, PROFILE_KEY];
    keys.forEach((k) => { snapshot[k] = localStorage.getItem(k); });
    const rollback = () => keys.forEach((k) => {
      try { snapshot[k] === null ? localStorage.removeItem(k) : localStorage.setItem(k, snapshot[k]); } catch (_) { /* ignore */ }
    });

    const ok =
      Storage.set(STORAGE_KEYS.customers, data.customers) &&
      Storage.set(STORAGE_KEYS.workOrders, data.workOrders) &&
      Storage.set(STORAGE_KEYS.meta, { seeded: true, seededAt: new Date().toISOString(), restored: true }) &&
      (!data.profile || saveProfile(data.profile));
    if (!ok) { rollback(); return false; }
    return true;
  }

  function importFromFile(file) {
    const reader = new FileReader();
    reader.onerror = () => showToast('读取文件失败');
    reader.onload = () => {
      let data;
      try { data = JSON.parse(String(reader.result)); } catch (_) { showToast('不是有效的备份文件'); return; }
      const problem = validateBackup(data);
      if (problem) { showToast(problem); return; }

      const when = data.exportedAt ? formatFull(data.exportedAt) : '未知时间';
      const msg =
        `备份里有 ${data.customers.length} 位客户、${data.workOrders.length} 个工单（导出于 ${when}）。\n\n` +
        `导入会【覆盖】现在手机里的 ${CustomerStore.getAll().length} 位客户、${WorkOrderStore.getAll().length} 个工单，不能撤销。\n\n确定导入吗？`;
      if (!confirm(msg)) return;

      if (!applyBackup(data)) { showToast('导入失败，原来的数据没有变化'); return; }
      showToast('导入成功 ✓');
      afterDataChanged();
    };
    reader.readAsText(file);
  }

  function afterDataChanged() {
    if (typeof renderAll === 'function') renderAll();
    refresh();
  }

  /* ======================= 备份：状态提示 ======================= */

  function daysAgo(ts) { return Math.floor((Date.now() - ts) / 86400000); }

  function refresh() {
    const info = $('#backup-info');
    const dot = $('#backup-dot');
    if (!info) return;
    let last = 0, first = 0;
    try {
      last = Number(localStorage.getItem(LAST_BACKUP_KEY)) || 0;
      first = Number(localStorage.getItem(FIRST_USE_KEY)) || 0;
      if (!first) { first = Date.now(); localStorage.setItem(FIRST_USE_KEY, String(first)); }
    } catch (_) { /* ignore */ }

    const nC = CustomerStore.getAll().length, nO = WorkOrderStore.getAll().length;
    const lastText = !last ? '还没有备份过' : (daysAgo(last) === 0 ? '今天已备份' : `上次备份：${daysAgo(last)} 天前`);
    info.textContent = `${lastText}。现有 ${nC} 位客户、${nO} 个工单。换手机、清理浏览器数据前，一定要先导出备份。`;

    const stale = (nC + nO > 0) && daysAgo(last || first) >= STALE_DAYS;
    if (dot) dot.hidden = !stale;
    const share = $('#backup-share-btn');
    if (share) share.hidden = !canShareFiles();
  }

  /* ======================= 收款码：上传 ======================= */

  let pendingKind = '';

  /** 读取图片 → 缩小 → 转成 JPEG 文字（base64），白底，扫码更稳 */
  function readQrImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, QR_MAX_EDGE / Math.max(img.width, img.height));
        const w = Math.round(img.width * scale), h = Math.round(img.height * scale);
        const canvas = document.createElement('canvas');
        canvas.width = w; canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        URL.revokeObjectURL(url);
        resolve(canvas.toDataURL('image/jpeg', 0.92));
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('bad image')); };
      img.src = url;
    });
  }

  async function onQrFile(file) {
    const kind = pendingKind;
    if (!file || !QR_KINDS[kind]) return;
    if (!/^image\//.test(file.type)) { showToast('请选择图片'); return; }
    try {
      const dataUrl = await readQrImage(file);
      const cur = getProfile();
      if (saveProfile({ payQr: Object.assign({}, cur.payQr, { [kind]: dataUrl }) })) {
        showToast(`${QR_KINDS[kind]}收款码已保存 ✓`);
        renderQrSlots();
      }
    } catch (_) {
      showToast('图片读取失败，换一张试试');
    }
  }

  function removeQr(kind) {
    if (!QR_KINDS[kind] || !confirm(`删除${QR_KINDS[kind]}收款码吗？`)) return;
    const cur = getProfile();
    saveProfile({ payQr: Object.assign({}, cur.payQr, { [kind]: '' }) });
    renderQrSlots();
  }

  function renderQrSlots() {
    const qr = getProfile().payQr;
    Object.keys(QR_KINDS).forEach((kind) => {
      const thumb = $(`#qr-thumb-${kind}`);
      if (!thumb) return;
      thumb.innerHTML = qr[kind] ? `<img src="${qr[kind]}" alt="${QR_KINDS[kind]}收款码">` : '<span>未设置</span>';
      const up = $(`[data-action="qr-upload"][data-kind="${kind}"]`);
      const del = $(`[data-action="qr-remove"][data-kind="${kind}"]`);
      if (up) up.textContent = qr[kind] ? '更换' : '上传';
      if (del) del.hidden = !qr[kind];
    });
  }

  /* ======================= 收款码：出示给客户扫 ======================= */

  const pay = { orderId: '', kind: '' };

  function paintPayModal() {
    const order = WorkOrderStore.getById(pay.orderId);
    if (!order) return;
    const qr = getProfile().payQr;
    const kinds = Object.keys(QR_KINDS).filter((k) => qr[k]);

    $('#pay-title').textContent = `${order.customerName || '客户'} · ${order.serviceType}`;
    $('#pay-amount').textContent = formatMoney(order.totalAmount);
    $('#pay-done').hidden = !!order.paid;

    const box = $('#pay-qr');
    const tabs = $('#pay-tabs');
    if (!kinds.length) {
      tabs.innerHTML = '';
      box.innerHTML = `
        <div class="pay-empty">
          还没有设置收款码<br>
          <small>上传你自己的微信或支付宝收款码，客户扫码付款，钱直接进你的账户。</small>
          <button type="button" class="btn btn-primary" data-action="go-qr-settings">去设置收款码</button>
        </div>`;
      return;
    }
    if (!kinds.includes(pay.kind)) pay.kind = kinds[0];
    tabs.innerHTML = kinds.length > 1
      ? kinds.map((k) => `<button type="button" class="pay-tab${k === pay.kind ? ' active' : ''}" data-action="pay-tab" data-kind="${k}">${QR_KINDS[k]}</button>`).join('')
      : `<div class="pay-single">${QR_KINDS[kinds[0]]}收款码</div>`;
    box.innerHTML = `<img src="${qr[pay.kind]}" alt="${QR_KINDS[pay.kind]}收款码">`;
  }

  function showPay(orderId) {
    if (!WorkOrderStore.getById(orderId)) return;
    pay.orderId = orderId;
    pay.kind = '';
    paintPayModal();
    $('#pay-modal').hidden = false;
    document.body.classList.add('modal-open');
  }

  function closePay() {
    const m = $('#pay-modal');
    if (m) m.hidden = true;
    document.body.classList.remove('modal-open');
  }

  function openQrSettings() {
    closePay();
    const go = () => {
      if (typeof switchTab === 'function') switchTab('home');
      const box = $('#settings-box');
      if (box) {
        box.open = true;
        setTimeout(() => box.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
      }
    };
    if (location.hash && location.hash !== '#/' && typeof goHome === 'function') {
      goHome();
      setTimeout(go, 150);
    } else {
      go();
    }
  }

  function payDone() {
    const id = pay.orderId;
    closePay();
    if (typeof UnpaidTab !== 'undefined') UnpaidTab.markPaid(id);
    // 如果正停在这张工单的详情页，刷新一下按钮状态
    if (location.hash.startsWith('#/order/') && typeof DetailPage !== 'undefined') DetailPage.open(id);
  }

  /* ======================= 事件绑定 ======================= */

  function bind() {
    document.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      switch (btn.dataset.action) {
        case 'backup-export': exportBackup(); break;
        case 'backup-share': shareBackup(); break;
        case 'backup-import': $('#backup-file').click(); break;
        case 'qr-upload': pendingKind = btn.dataset.kind; $('#qr-file').click(); break;
        case 'qr-remove': removeQr(btn.dataset.kind); break;
        case 'show-qr': showPay(btn.dataset.id); break;
        case 'pay-tab': pay.kind = btn.dataset.kind; paintPayModal(); break;
        case 'go-qr-settings': openQrSettings(); break;
        default: break;
      }
    });

    $('#backup-file').addEventListener('change', (e) => {
      const f = e.target.files && e.target.files[0];
      e.target.value = '';
      if (f) importFromFile(f);
    });
    $('#qr-file').addEventListener('change', (e) => {
      const f = e.target.files && e.target.files[0];
      e.target.value = '';
      if (f) onQrFile(f);
    });

    $('#pay-close').addEventListener('click', closePay);
    $('#pay-done').addEventListener('click', payDone);
    $('#pay-modal').addEventListener('click', (e) => { if (e.target.id === 'pay-modal') closePay(); });
    window.addEventListener('popstate', closePay);

    renderQrSlots();
    refresh();
  }

  document.addEventListener('DOMContentLoaded', bind);
  return { show: showPay, refresh };
})();
