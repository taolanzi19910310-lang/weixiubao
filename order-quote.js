'use strict';

/* =====================================================================
 * 维修工单 —— order-quote.js（报价单）
 *
 * 一份报价数据（buildQuote）三种用法：
 *   1. 页面上的报价单样式（可以直接截图）
 *   2. 纯文字（复制后粘贴到微信等）
 *   3. canvas 画成图片（保存 / 系统分享）
 *
 * QuotePage.open(orderId)：找不到工单返回 false
 * ===================================================================== */

const QuotePage = (() => {
  let order = null;

  /* ---------------- 报价数据 ---------------- */

  function buildQuote(o, profile) {
    return {
      issuer: profile.name,
      phone: profile.phone,
      no: orderNo(o),
      date: formatDateOnly(new Date()),
      info: [
        ['客户', o.customerName],
        ['电话', formatPhone(o.customerPhone)],
        ['地址', o.address],
        ['服务', o.serviceType],
        ['预约', formatFull(o.appointmentTime)]
      ].filter((row) => row[1]),
      items: (o.items || []).map((it) => ({
        name: it.name,
        price: formatMoney(it.price),
        qty: String(it.quantity),
        sub: formatMoney(it.subtotal)
      })),
      total: formatMoney(o.totalAmount)
    };
  }

  const currentQuote = () => buildQuote(order, getProfile());

  function toText(q) {
    const lines = [`【维修报价单】${q.issuer}`.trim(), `单号：${q.no}　日期：${q.date}`];
    q.info.forEach(([label, value]) => lines.push(`${label}：${value}`));
    lines.push('——— 维修项目 ———');
    if (q.items.length) {
      q.items.forEach((it, i) => lines.push(`${i + 1}. ${it.name}  ${it.price} × ${it.qty} = ${it.sub}`));
    } else {
      lines.push('（暂无收费项目）');
    }
    lines.push(`合计：${q.total}`);
    if (q.issuer || q.phone) lines.push(`师傅：${q.issuer} ${q.phone}`.trim());
    lines.push('（报价仅供参考，以实际维修情况为准）');
    return lines.join('\n');
  }

  /* ---------------- 页面样式 ---------------- */

  function renderSheet() {
    const q = currentQuote();
    const rows = q.items.length
      ? q.items.map((it) => `
          <tr>
            <td class="q-name">${esc(it.name)}</td>
            <td>${esc(it.price)}</td>
            <td>${esc(it.qty)}</td>
            <td class="q-sub">${esc(it.sub)}</td>
          </tr>`).join('')
      : '<tr><td colspan="4" class="q-empty">暂无收费项目</td></tr>';

    $('#q-sheet').innerHTML = `
      <div class="q-head">
        <div class="q-brand">${esc(q.issuer || '维修服务')}</div>
        <div class="q-title">维修报价单</div>
        <div class="q-meta">单号 ${esc(q.no)} · ${esc(q.date)}</div>
      </div>
      <div class="q-body">
        ${q.info.map(([label, value]) => `<div class="q-row"><span>${esc(label)}</span><b>${esc(value)}</b></div>`).join('')}
        <table class="q-table">
          <thead><tr><th>项目</th><th>单价</th><th>数量</th><th>小计</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
        <div class="q-total"><span>合计</span><strong>${esc(q.total)}</strong></div>
        ${(q.issuer || q.phone) ? `<div class="q-foot">师傅：${esc(q.issuer)} ${esc(q.phone)}</div>` : ''}
        <div class="q-tip">本报价仅供参考，以实际维修情况为准</div>
      </div>`;
  }

  /* ---------------- 画成图片 ---------------- */

  /** 排版 + 绘制。draw=false 时只量高度，不画。返回总高度。 */
  function paintQuote(ctx, q, W, draw) {
    const P = 48;
    const LH = 40;
    const FONT = '-apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif';
    const setFont = (size, weight) => { ctx.font = `${weight || 400} ${size}px ${FONT}`; };
    const put = (str, x, y, color, align) => {
      if (!draw) return;
      ctx.fillStyle = color;
      ctx.textAlign = align || 'left';
      ctx.fillText(str, x, y);
    };
    const rect = (x, y, w, h, color) => {
      if (!draw) return;
      ctx.fillStyle = color;
      ctx.fillRect(x, y, w, h);
    };
    const wrap = (str, maxW) => {
      const lines = [];
      let line = '';
      for (const ch of String(str)) {
        if (line && ctx.measureText(line + ch).width > maxW) { lines.push(line); line = ch; }
        else line += ch;
      }
      lines.push(line);
      return lines;
    };

    ctx.textBaseline = 'top';
    if (draw) rect(0, 0, W, 99999, '#ffffff');

    // 顶部色块
    rect(0, 0, W, 250, '#1f6feb');
    setFont(26);       put(q.issuer || '维修服务', P, 56, 'rgba(255,255,255,.88)');
    setFont(54, 700);  put('维修报价单', P, 98, '#ffffff');
    setFont(24);       put(`单号 ${q.no}   ${q.date}`, P, 176, 'rgba(255,255,255,.88)');

    let y = 250 + 36;

    // 客户信息
    q.info.forEach(([label, value]) => {
      setFont(26);
      const lines = wrap(value, W - P * 2 - 132);
      put(label, P, y, '#6b7686');
      lines.forEach((ln, i) => put(ln, P + 132, y + i * LH, '#1c2430'));
      y += lines.length * LH + 12;
    });

    rect(P, y + 8, W - P * 2, 2, '#e4e8ee');
    y += 36;

    // 表头
    const colSub = W - P - 16;
    const colQty = 560;
    const colPrice = 450;
    const nameX = P + 16;
    const nameW = colPrice - 130 - nameX;
    rect(P, y, W - P * 2, 60, '#f1f5f9');
    setFont(24, 600);
    put('项目', nameX, y + 16, '#6b7686');
    put('单价', colPrice, y + 16, '#6b7686', 'right');
    put('数量', colQty, y + 16, '#6b7686', 'right');
    put('小计', colSub, y + 16, '#6b7686', 'right');
    y += 60;

    // 项目行
    if (!q.items.length) {
      setFont(26);
      put('暂无收费项目', W / 2, y + 22, '#6b7686', 'center');
      y += 76;
    }
    q.items.forEach((it) => {
      setFont(28);
      const lines = wrap(it.name, nameW);
      const rowH = Math.max(lines.length, 1) * LH + 30;
      lines.forEach((ln, i) => put(ln, nameX, y + 15 + i * LH, '#1c2430'));
      setFont(26);
      put(it.price, colPrice, y + 17, '#1c2430', 'right');
      put(it.qty, colQty, y + 17, '#1c2430', 'right');
      setFont(28, 700);
      put(it.sub, colSub, y + 15, '#1c2430', 'right');
      rect(P, y + rowH - 2, W - P * 2, 2, '#eef1f5');
      y += rowH;
    });

    // 合计
    y += 28;
    setFont(30, 600); put('合计', nameX, y + 18, '#1c2430');
    setFont(58, 700); put(q.total, colSub, y, '#dc2626', 'right');
    y += 100;

    // 师傅信息 + 提示
    if (q.issuer || q.phone) {
      rect(P, y, W - P * 2, 2, '#e4e8ee');
      y += 24;
      setFont(26);
      put(`师傅：${q.issuer} ${q.phone}`.trim(), P, y, '#6b7686');
      y += LH + 8;
    }
    setFont(22);
    put('本报价仅供参考，以实际维修情况为准', W / 2, y + 12, '#9aa4b2', 'center');
    y += 12 + 22 + 48;

    return y;
  }

  function renderCanvas(q) {
    const W = 750;
    const probe = document.createElement('canvas').getContext('2d');
    const height = Math.ceil(paintQuote(probe, q, W, false));

    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = height;
    paintQuote(canvas.getContext('2d'), q, W, true);
    return canvas;
  }

  const toBlob = (canvas) => new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));

  function fileName() {
    const name = String(order.customerName || '').replace(/[^\p{L}\p{N}_-]/gu, '');
    return `报价单-${name || '客户'}-${orderNo(order)}.png`;
  }

  /* ---------------- 复制 / 保存 / 分享 ---------------- */

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (err) { /* 降级到 execCommand */ }

    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (err) { /* 忽略 */ }
    ta.remove();
    return ok;
  }

  async function onCopy() {
    const ok = await copyText(toText(currentQuote()));
    showToast(ok ? '已复制，可以粘贴到微信发送' : '复制失败，请手动截图');
  }

  async function onSaveImage() {
    const blob = await toBlob(renderCanvas(currentQuote()));
    if (!blob) { showToast('生成图片失败'); return; }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = fileName();
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 3000);
    showToast('报价单图片已保存');
  }

  /** 优先分享图片（微信里最好用）；不支持就分享文字；再不行就复制文字 */
  async function onShare() {
    const q = currentQuote();
    try {
      const blob = await toBlob(renderCanvas(q));
      const file = new File([blob], fileName(), { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: '维修报价单' });
        return;
      }
      if (navigator.share) {
        await navigator.share({ title: '维修报价单', text: toText(q) });
        return;
      }
    } catch (err) {
      if (err && err.name === 'AbortError') return;     // 用户自己取消了分享
    }
    const ok = await copyText(toText(q));
    showToast(ok ? '当前浏览器不支持分享，已复制文字' : '无法分享，请截图发送');
  }

  function onEditProfile() {
    const p = getProfile();
    const name = prompt('报价单上显示的名称（如：王师傅水电维修）', p.name);
    if (name === null) return;
    const phone = prompt('联系电话', p.phone);
    if (phone === null) return;
    saveProfile({ name, phone });
    renderSheet();
    showToast('已保存');
  }

  /* ---------------- 页面入口 ---------------- */

  function open(orderId) {
    const o = WorkOrderStore.getById(orderId);
    if (!o) return false;
    order = o;
    renderSheet();
    return true;
  }

  function bind() {
    $('#quote-back').addEventListener('click', () => {
      if (order) goBack('#/order/' + encodeURIComponent(order.id));
    });
    $('#q-copy').addEventListener('click', onCopy);
    $('#q-image').addEventListener('click', onSaveImage);
    $('#q-share').addEventListener('click', onShare);
    $('#q-profile').addEventListener('click', onEditProfile);
  }

  document.addEventListener('DOMContentLoaded', bind);
  return { open };
})();
