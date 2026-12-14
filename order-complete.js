'use strict';

/* =====================================================================
 * 维修工单 —— order-complete.js（填写 / 修改完工记录）
 *
 * CompletePage.open(orderId)
 *   true      打开成功
 *   false     工单不存在
 *   '#/...'   需要改去别的页面（待上门的工单不能直接完工，先回详情页）
 *
 * 照片处理：选图 → 缩到最长边 PHOTO_LIMIT.maxEdge → 转 JPEG（base64）→ 本地预览；
 *          点“提交”时才和说明一起写入 localStorage。
 * ===================================================================== */

const CompletePage = (() => {
  const GROUPS = {
    before: { grid: '#c-before', count: '#c-before-count' },
    after: { grid: '#c-after', count: '#c-after-count' }
  };

  const state = {
    order: null,
    photos: { before: [], after: [] },   // 还没保存的照片草稿（base64）
    target: 'before',                    // 当前点的是哪一组的“添加”
    dirty: false,
    busy: 0,                             // 正在处理的照片批次数
    saving: false
  };

  const charsOf = (list) => list.reduce((sum, p) => sum + p.length, 0);

  /* ---------------- 图片压缩 ---------------- */

  function compressImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        let w = img.naturalWidth;
        let h = img.naturalHeight;
        if (!w || !h) { reject(new Error('empty image')); return; }

        const scale = Math.min(1, PHOTO_LIMIT.maxEdge / Math.max(w, h));
        w = Math.round(w * scale);
        h = Math.round(h * scale);

        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff';               // PNG 透明底转成白底
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', PHOTO_LIMIT.quality));
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('load failed'));
      };
      img.src = url;
    });
  }

  /* ---------------- 存储用量提示 ---------------- */

  /** 估算：现有存储 - 这张工单已保存的照片 + 当前草稿里的照片 */
  function estimateRatio() {
    const o = state.order;
    const saved = charsOf(o.photosBefore || []) + charsOf(o.photosAfter || []);
    const draft = charsOf(state.photos.before) + charsOf(state.photos.after);
    return (storageUsedChars() - saved + draft) / STORAGE_LIMIT_CHARS;
  }

  function renderStorageHint() {
    const pct = Math.round(estimateRatio() * 100);
    const el = $('#c-storage');
    el.textContent = pct >= 80
      ? `本地存储已用约 ${pct}%，快满了，建议少拍几张`
      : `本地存储已用约 ${pct}%（照片会占用较多空间）`;
    el.classList.toggle('warn', pct >= 80);
  }

  /* ---------------- 渲染 ---------------- */

  function renderGroup(group) {
    const list = state.photos[group];
    const max = PHOTO_LIMIT.perGroup;

    const thumbs = list.map((src, i) => `
      <div class="photo">
        <button type="button" class="photo-view" data-group="${group}" data-index="${i}" aria-label="查看大图">
          <img src="${esc(src)}" alt="">
        </button>
        <button type="button" class="photo-del" data-group="${group}" data-index="${i}" aria-label="删除这张照片">✕</button>
      </div>`).join('');

    const addTile = list.length < max
      ? `<button type="button" class="photo-add" data-add="${group}">
           <span class="photo-add-plus">＋</span><span>拍照 / 相册</span>
         </button>`
      : '';

    $(GROUPS[group].grid).innerHTML = thumbs + addTile;
    $(GROUPS[group].count).textContent = `${list.length}/${max}`;
  }

  function updateSubmit() {
    $('#c-submit').disabled = state.busy > 0;
  }

  /* ---------------- 添加照片 ---------------- */

  async function addFiles(group, files) {
    const room = PHOTO_LIMIT.perGroup - state.photos[group].length;
    const picked = files.slice(0, room);
    if (!picked.length) return;
    if (files.length > room) showToast(`每组最多 ${PHOTO_LIMIT.perGroup} 张，多选的没有添加`);

    state.busy++;
    updateSubmit();
    let failed = 0;
    let blocked = false;

    for (const file of picked) {
      if (estimateRatio() >= 0.95) { blocked = true; break; }
      try {
        state.photos[group].push(await compressImage(file));
        state.dirty = true;
      } catch (err) {
        failed++;
      }
      renderGroup(group);
      renderStorageHint();
    }

    state.busy--;
    updateSubmit();
    if (blocked) showToast('本地存储快满了，不能再添加照片');
    else if (failed) showToast(`${failed} 张图片无法读取，已跳过`);
  }

  /* ---------------- 打开页面 ---------------- */

  function open(orderId) {
    const o = WorkOrderStore.getById(orderId);
    if (!o) return false;

    if (o.status === STATUS.PENDING) {          // 还没开始服务，不能直接完工
      setFlash('请先点“开始服务”，再填写完工记录');
      return '#/order/' + encodeURIComponent(o.id);
    }

    const done = o.status === STATUS.COMPLETED;
    state.order = o;
    state.photos.before = [...(o.photosBefore || [])];
    state.photos.after = [...(o.photosAfter || [])];
    state.dirty = false;
    state.busy = 0;
    state.saving = false;

    $('#complete-title').textContent = done ? '修改完工记录' : '填写完工记录';
    $('#c-submit').textContent = done ? '保存修改' : '提交完工';
    $('#c-summary').innerHTML = `
      <div class="sum-name">${esc(o.customerName)} <span class="muted">· ${esc(o.serviceType)}</span></div>
      <div class="muted">${(o.items || []).length} 个收费项目</div>`;
    $('#c-total').textContent = formatMoney(o.totalAmount);
    $('#c-note').value = o.repairNote || '';
    $('#c-note').classList.remove('invalid');
    $('#c-paid').checked = Boolean(o.paid);

    renderGroup('before');
    renderGroup('after');
    renderStorageHint();
    updateSubmit();
    return true;
  }

  /* ---------------- 提交 ---------------- */

  function submit() {
    if (state.saving) return;
    if (state.busy > 0) { showToast('照片还在处理，请稍等'); return; }

    const note = $('#c-note').value.trim();
    if (!note) {
      const el = $('#c-note');
      el.classList.add('invalid');
      showToast('请填写维修说明');
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      el.focus({ preventScroll: true });
      return;
    }

    const o = state.order;
    const wasCompleted = o.status === STATUS.COMPLETED;

    state.saving = true;
    // 状态改为已完成；完成时间由 WorkOrderStore.update 自动记录（已完成的工单修改记录时保持原完成时间）
    const result = WorkOrderStore.update(o.id, {
      status: STATUS.COMPLETED,
      repairNote: note,
      photosBefore: state.photos.before,
      photosAfter: state.photos.after,
      paid: $('#c-paid').checked
    });
    state.saving = false;

    if (!result) {
      showToast('保存失败：存储空间不足，请删掉几张照片再试');
      return;
    }

    state.dirty = false;
    setFlash(wasCompleted ? '完工记录已更新' : '已完工，辛苦了！');
    goBack('#/order/' + encodeURIComponent(o.id));
  }

  function back() {
    if (state.dirty && !confirm('有修改还没保存，确定要放弃吗？')) return;
    state.dirty = false;
    goBack('#/order/' + encodeURIComponent(state.order.id));
  }

  /* ---------------- 事件 ---------------- */

  function bind() {
    $('#complete-back').addEventListener('click', back);
    $('#c-submit').addEventListener('click', submit);

    $('#c-note').addEventListener('input', (e) => {
      state.dirty = true;
      e.target.classList.remove('invalid');
    });
    $('#c-paid').addEventListener('change', () => { state.dirty = true; });

    // 选好照片
    $('#c-file').addEventListener('change', (e) => {
      const files = Array.from(e.target.files || []);   // 先复制出来，再清空 input（清空会连带清空 files）
      e.target.value = '';
      if (files.length) addFiles(state.target, files);
    });

    $('#page-complete').addEventListener('click', (e) => {
      const add = e.target.closest('[data-add]');
      if (add) {
        state.target = add.dataset.add;
        $('#c-file').click();
        return;
      }

      const del = e.target.closest('.photo-del');
      if (del) {
        const group = del.dataset.group;
        state.photos[group].splice(Number(del.dataset.index), 1);
        state.dirty = true;
        renderGroup(group);
        renderStorageHint();
        return;
      }

      const view = e.target.closest('.photo-view');
      if (view) {
        const group = view.dataset.group;
        Lightbox.open(state.photos[group], Number(view.dataset.index));
      }
    });
  }

  document.addEventListener('DOMContentLoaded', bind);
  return { open };
})();
