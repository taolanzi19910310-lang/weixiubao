'use strict';

/* =====================================================================
 * 维修工单 —— order-edit.js（新建 / 编辑工单页面）
 *
 * 对外只暴露 EditPage.open(orderId)：
 *   orderId 为空 → 新建工单；有值 → 编辑该工单（找不到时返回 false）
 *
 * 依赖：data.js（数据层）；保存 / 返回时调用 router.js 里的 goHome()、setFlash()
 * ===================================================================== */

const EditPage = (() => {
  const QUICK_ITEMS = ['上门检测费', '人工费', '材料费', '配件费'];

  const state = {
    editing: null,        // 正在编辑的工单；新建时为 null
    customerId: '',       // 已匹配到的老客户 id
    serviceType: SERVICE_TYPES[0],
    status: STATUS.PENDING,
    dirty: false,         // 是否有未保存的修改
    saving: false
  };

  const digits = (s) => String(s || '').replace(/\D/g, '');

  /* ------------------------------------------------------------------
   * 客户匹配（按电话）
   * ---------------------------------------------------------------- */

  /** 电话完全一致的老客户（至少 7 位才匹配，避免误匹配） */
  function findCustomerByPhone(phone) {
    const d = digits(phone);
    if (d.length < 7) return null;
    return CustomerStore.getAll().find((c) => digits(c.phone) === d) || null;
  }

  /** 电话输入到一半时，给出包含这几位数字的老客户（最多 3 个） */
  function searchCustomersByPhone(phone) {
    const d = digits(phone);
    if (d.length < 3) return [];
    return CustomerStore.getAll().filter((c) => digits(c.phone).includes(d)).slice(0, 3);
  }

  function hideMatch() {
    const box = $('#e-match');
    box.hidden = true;
    box.innerHTML = '';
  }

  function showLinked(c) {
    const name = $('#e-name').value.trim();
    const address = $('#e-address').value.trim();
    // 客户档案里有资料、而表单里不一样时，才提供“填入资料”
    const differs = (c.name && c.name !== name) || (c.address && c.address !== address);
    const count = WorkOrderStore.getByCustomer(c.id).length;
    const box = $('#e-match');
    box.hidden = false;
    box.innerHTML = `
      <div class="match-linked">
        <span>✓ 老客户：<b>${esc(c.name)}</b>（${count} 个工单）</span>
        ${differs ? `<button type="button" class="match-fill" data-fill="${esc(c.id)}">填入资料</button>` : ''}
      </div>`;
  }

  function showSuggestions(list) {
    const box = $('#e-match');
    box.hidden = false;
    box.innerHTML =
      '<div class="match-title">老客户（点一下直接带入）</div>' +
      list.map((c) => `
        <button type="button" class="match-item" data-pick="${esc(c.id)}">
          <span class="match-top"><b>${esc(c.name)}</b><span>${esc(formatPhone(c.phone))}</span></span>
          ${c.address ? `<em>${esc(c.address)}</em>` : ''}
        </button>`).join('');
  }

  /** 关联老客户。overwrite=false 时只填空着的姓名/地址，不覆盖用户已填的内容 */
  function linkCustomer(c, overwrite) {
    state.customerId = c.id;
    if (c.name && (overwrite || !$('#e-name').value.trim())) $('#e-name').value = c.name;
    if (c.address && (overwrite || !$('#e-address').value.trim())) $('#e-address').value = c.address;
    showLinked(c);
  }

  function onPhoneInput() {
    const value = $('#e-phone').value;
    const d = digits(value);

    // 号码改掉了，就不再关联原来的客户
    const linked = state.customerId ? CustomerStore.getById(state.customerId) : null;
    if (linked && digits(linked.phone) !== d) state.customerId = '';

    if (d.length < 3) { hideMatch(); return; }

    const exact = findCustomerByPhone(value);
    if (exact) { linkCustomer(exact, false); return; }

    const list = searchCustomersByPhone(value);
    if (list.length) showSuggestions(list); else hideMatch();
  }

  /* ------------------------------------------------------------------
   * 选项按钮：服务类型 / 状态
   * ---------------------------------------------------------------- */

  function renderServiceTypes(selected) {
    // 兼容旧数据：工单里的类型不在新列表中时，临时多显示一个选项，避免丢失
    const list = SERVICE_TYPES.includes(selected) ? SERVICE_TYPES : [...SERVICE_TYPES, selected];
    $('#e-service').innerHTML = list.map((t) =>
      `<button type="button" class="choice${t === selected ? ' active' : ''}" data-value="${esc(t)}">${esc(t)}</button>`
    ).join('');
    state.serviceType = selected;
  }

  function renderStatus(selected) {
    $('#e-status').innerHTML = [STATUS.PENDING, STATUS.PROCESSING, STATUS.COMPLETED].map((s) =>
      `<button type="button" class="choice${s === selected ? ' active' : ''}" data-value="${s}">${STATUS_TEXT[s]}</button>`
    ).join('');
    state.status = selected;
    $('#e-paid-row').hidden = selected !== STATUS.COMPLETED;   // 完成后才需要标记是否收款
  }

  /* ------------------------------------------------------------------
   * 维修项目（可动态增删）
   * ---------------------------------------------------------------- */

  function itemRowHTML(item = {}) {
    const price = item.price ?? '';
    const qty = item.quantity ?? 1;
    return `
      <div class="item-row">
        <div class="item-top">
          <input class="input item-name" type="text" maxlength="40" placeholder="项目名称，如：人工费" value="${esc(item.name || '')}">
          <button type="button" class="item-del" aria-label="删除这个项目">✕</button>
        </div>
        <div class="item-grid">
          <div>
            <span class="mini-label">单价（元）</span>
            <input class="input item-price" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0" value="${esc(price)}">
          </div>
          <div>
            <span class="mini-label">数量</span>
            <input class="input item-qty" type="number" inputmode="decimal" min="0" step="any" placeholder="1" value="${esc(qty)}">
          </div>
          <div>
            <span class="mini-label">小计</span>
            <div class="item-subtotal">¥0</div>
          </div>
        </div>
      </div>`;
  }

  function rowValues(row) {
    const priceText = $('.item-price', row).value.trim();
    const price = parseFloat(priceText);
    const qty = parseFloat($('.item-qty', row).value);
    return {
      name: $('.item-name', row).value.trim(),
      priceEmpty: priceText === '',
      price: isNaN(price) ? 0 : price,
      qty: isNaN(qty) ? 0 : qty
    };
  }

  function isBlankRow(row) {
    const v = rowValues(row);
    return !v.name && v.priceEmpty;
  }

  function rowSubtotal(row) {
    const v = rowValues(row);
    return v.qty > 0 && v.price >= 0 ? round2(v.price * v.qty) : 0;
  }

  function updateTotal() {
    const total = round2($$('#e-items .item-row').reduce((sum, row) => sum + rowSubtotal(row), 0));
    $('#e-total').textContent = formatMoney(total);
  }

  function updateRow(row) {
    $('.item-subtotal', row).textContent = formatMoney(rowSubtotal(row));
    updateTotal();
  }

  function toggleItemsEmpty() {
    $('#e-items-empty').hidden = $$('#e-items .item-row').length > 0;
  }

  function renderItems(items) {
    $('#e-items').innerHTML = items.map(itemRowHTML).join('');
    $$('#e-items .item-row').forEach((row) => {
      $('.item-subtotal', row).textContent = formatMoney(rowSubtotal(row));
    });
    toggleItemsEmpty();
    updateTotal();
  }

  /** 添加一行；末尾刚好有一行空白行时直接复用，避免出现一堆空行 */
  function addItem(name = '') {
    const rows = $$('#e-items .item-row');
    let row = rows[rows.length - 1];

    if (!row || !isBlankRow(row)) {
      $('#e-items').insertAdjacentHTML('beforeend', itemRowHTML({ name }));
      row = $$('#e-items .item-row').pop();
    } else if (name) {
      $('.item-name', row).value = name;
    }

    toggleItemsEmpty();
    updateRow(row);
    state.dirty = true;

    // 选了快捷项目就直接去填单价，否则先填名称
    (name ? $('.item-price', row) : $('.item-name', row)).focus();
    row.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  /* ------------------------------------------------------------------
   * 打开页面 / 填充表单
   * ---------------------------------------------------------------- */

  function defaultAppointment() {
    const d = new Date();
    d.setMinutes(0, 0, 0);
    d.setHours(d.getHours() + 1);      // 默认下一个整点
    return toLocalInputValue(d);
  }

  function toInputValue(v) {
    if (!v) return '';
    const d = new Date(v);
    return isNaN(d) ? '' : toLocalInputValue(d);
  }

  function clearErrors() {
    $$('#order-form .invalid').forEach((el) => el.classList.remove('invalid'));
  }

  /** 打开编辑页。返回 false 表示要编辑的工单不存在。 */
  function open(orderId, route) {
    const order = orderId ? WorkOrderStore.getById(orderId) : null;
    if (orderId && !order) return false;

    // 从客户页“为 TA 新建工单”进来：#/order/new?customer=<id>
    const preset = !order && route && route.customerId ? CustomerStore.getById(route.customerId) : null;
    state.presetCustomerId = preset ? preset.id : '';

    state.editing = order;
    state.customerId = '';
    state.dirty = false;
    state.saving = false;

    const o = order || {};
    $('#edit-title').textContent = order ? '编辑工单' : '新建工单';
    $('#e-save').textContent = order ? '保存修改' : '保存工单';
    $('#e-delete-wrap').hidden = !order;

    clearErrors();
    hideMatch();

    $('#e-phone').value = o.customerPhone || '';
    $('#e-name').value = o.customerName || '';
    $('#e-address').value = o.address || '';
    $('#e-note').value = o.repairNote || '';
    $('#e-time').value = order ? toInputValue(o.appointmentTime) : defaultAppointment();
    $('#e-paid').checked = Boolean(o.paid);

    renderServiceTypes(o.serviceType || SERVICE_TYPES[0]);
    renderStatus(o.status || STATUS.PENDING);
    renderItems(order ? order.items : [{}]);      // 新建时先放一行空白项目

    // 编辑老工单：如果它关联的客户还在，显示关联提示
    if (preset) {
      $('#e-phone').value = preset.phone || '';
      $('#e-name').value = preset.name || '';
      $('#e-address').value = preset.address || '';
    }
    const customer = preset || (order && order.customerId ? CustomerStore.getById(order.customerId) : null);
    if (customer) {
      state.customerId = customer.id;
      showLinked(customer);
    }
    return true;
  }

  /* ------------------------------------------------------------------
   * 校验与保存
   * ---------------------------------------------------------------- */

  function fail(input, message) {
    input.classList.add('invalid');
    showToast(message);
    input.scrollIntoView({ block: 'center', behavior: 'smooth' });
    input.focus({ preventScroll: true });
    return null;
  }

  /** 读取并校验表单；校验失败时提示并返回 null */
  function collect() {
    const name = $('#e-name').value.trim();
    const phone = $('#e-phone').value.trim();

    if (!name) return fail($('#e-name'), '请填写客户姓名');
    if (phone && digits(phone).length < 7) return fail($('#e-phone'), '电话号码不完整');

    const items = [];
    for (const row of $$('#e-items .item-row')) {
      const v = rowValues(row);
      if (!v.name && v.priceEmpty) continue;                       // 完全空白的行直接忽略
      if (!v.name) return fail($('.item-name', row), '请填写项目名称');
      if (v.price < 0) return fail($('.item-price', row), '单价不能为负数');
      if (!(v.qty > 0)) return fail($('.item-qty', row), '数量要大于 0');
      items.push({ name: v.name, price: v.price, quantity: v.qty });
    }

    return {
      name,
      phone,
      address: $('#e-address').value.trim(),
      serviceType: state.serviceType,
      appointmentTime: $('#e-time').value,
      items,
      status: state.status,
      paid: state.status === STATUS.COMPLETED && $('#e-paid').checked,
      note: $('#e-note').value.trim()
    };
  }

  /** 保存客户：已关联 / 电话相同的更新资料，否则新建。失败返回 null。 */
  function saveCustomer(data) {
    let c = state.customerId ? CustomerStore.getById(state.customerId) : null;
    if (!c && digits(data.phone)) c = findCustomerByPhone(data.phone);
    if (!c && !digits(data.phone)) {
      // 没填电话：姓名 + 地址都一样的当作同一个客户
      c = CustomerStore.getAll().find((x) =>
        !digits(x.phone) && x.name === data.name && x.address === data.address) || null;
    }

    if (c) {
      const patch = { name: data.name, phone: data.phone, address: data.address };
      const changed = patch.name !== c.name || patch.phone !== c.phone || patch.address !== c.address;
      return changed ? CustomerStore.update(c.id, patch) : c;
    }
    return CustomerStore.add(createCustomer({ name: data.name, phone: data.phone, address: data.address }));
  }

  function save() {
    if (state.saving) return;
    const data = collect();
    if (!data) return;

    state.saving = true;
    const customer = saveCustomer(data);
    if (!customer) { state.saving = false; return; }

    const fields = {
      customerId: customer.id,
      customerName: data.name,
      customerPhone: data.phone,
      address: data.address,
      appointmentTime: data.appointmentTime,
      serviceType: data.serviceType,
      items: data.items,
      status: data.status,
      paid: data.paid,
      repairNote: data.note
    };

    const result = state.editing
      ? WorkOrderStore.update(state.editing.id, fields)
      : WorkOrderStore.add(createWorkOrder(fields));

    state.saving = false;
    if (!result) return;          // 保存失败时 Storage 已经弹出提示，留在当前页

    state.dirty = false;
    setFlash(state.editing ? '已保存修改' : '工单已创建');
    goBack(parentHash());
  }

  function remove() {
    if (!state.editing) return;
    if (!confirm('确定删除这张工单吗？删除后无法恢复。')) return;
    if (WorkOrderStore.remove(state.editing.id)) {
      state.dirty = false;
      setFlash('工单已删除');
      goHome();
    }
  }

  /** 返回时的上一级页面：编辑已有工单回详情页，新建回首页 */
  function parentHash() {
    if (state.editing) return '#/order/' + encodeURIComponent(state.editing.id);
    return state.presetCustomerId ? '#/customer/' + encodeURIComponent(state.presetCustomerId) : '#/';
  }

  function back() {
    if (state.dirty && !confirm('有修改还没保存，确定要放弃吗？')) return;
    state.dirty = false;
    goBack(parentHash());
  }

  /* ------------------------------------------------------------------
   * 事件绑定（事件委托）
   * ---------------------------------------------------------------- */

  function bind() {
    const form = $('#order-form');

    // 快捷项目按钮
    $('#e-quick').innerHTML = QUICK_ITEMS.map((n) =>
      `<button type="button" class="quick-chip" data-name="${esc(n)}">＋ ${esc(n)}</button>`).join('');

    form.addEventListener('submit', (e) => e.preventDefault());

    form.addEventListener('input', (e) => {
      const t = e.target;
      state.dirty = true;
      t.classList.remove('invalid');

      if (t.id === 'e-phone') onPhoneInput();

      // 改了姓名/地址：刷新“填入资料”按钮是否显示
      if ((t.id === 'e-name' || t.id === 'e-address') && state.customerId) {
        const linked = CustomerStore.getById(state.customerId);
        if (linked) showLinked(linked);
      }

      const row = t.closest('.item-row');
      if (row) updateRow(row);
    });

    form.addEventListener('click', (e) => {
      const target = e.target;

      const service = target.closest('#e-service .choice');
      if (service) { renderServiceTypes(service.dataset.value); state.dirty = true; return; }

      const status = target.closest('#e-status .choice');
      if (status) { renderStatus(status.dataset.value); state.dirty = true; return; }

      const quick = target.closest('.quick-chip');
      if (quick) { addItem(quick.dataset.name); return; }

      if (target.closest('#e-add-item')) { addItem(); return; }

      const del = target.closest('.item-del');
      if (del) {
        del.closest('.item-row').remove();
        toggleItemsEmpty();
        updateTotal();
        state.dirty = true;
        return;
      }

      const pick = target.closest('[data-pick]');
      if (pick) {
        const c = CustomerStore.getById(pick.dataset.pick);
        if (c) {
          $('#e-phone').value = c.phone;
          linkCustomer(c, true);
          state.dirty = true;
        }
        return;
      }

      const fill = target.closest('[data-fill]');
      if (fill) {
        const c = CustomerStore.getById(fill.dataset.fill);
        if (c) { linkCustomer(c, true); state.dirty = true; }
        return;
      }

      if (target.closest('#e-delete')) remove();
    });

    $('#edit-back').addEventListener('click', back);
    $('#e-save').addEventListener('click', save);
  }

  document.addEventListener('DOMContentLoaded', bind);

  return { open };
})();
