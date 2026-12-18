const socket = io();
let isAdmin = false;

let queues = [];
let products = [];
let currentFilter = 'all';
let currentProductCategory = 'all';
let searchQuery = '';

const DEFAULT_PRODUCT_CATEGORY = 'Lanterns / Bobbers / Halo / ของใช้ทั่วไป';
const PRODUCT_CATEGORIES = [
  'Skin Rob',
  'Companions Skin',
  'Glider',
  'Boats',
  'Lanterns / Bobbers / Halo / ของใช้ทั่วไป'
];

const queueListEl = document.getElementById('queueList');
const emptyStateEl = document.getElementById('emptyState');
const modalBackdrop = document.getElementById('modalBackdrop');
const queueForm = document.getElementById('queueForm');
const btnOpenModal = document.getElementById('btnOpenModal');
const btnCloseModal = document.getElementById('btnCloseModal');
const btnCancelModal = document.getElementById('btnCancelModal');
const btnToggleRole = document.getElementById('btnToggleRole');
const editIdInput = document.getElementById('editId');
const searchInput = document.getElementById('searchInput');
const tabButtons = document.querySelectorAll('.tab-btn');
const catTabButtons = document.querySelectorAll('.cat-tab-btn');
const toastEl = document.getElementById('toast');
const liveStatus = document.getElementById('liveStatus');
const liveStatusText = document.getElementById('liveStatusText');
const monthPicker = document.getElementById('monthPicker');

const coinDisplay = document.getElementById('coinDisplay');
const coinInput = document.getElementById('coinInput');
const btnUpdateCoin = document.getElementById('btnUpdateCoin');

const productGridEl = document.getElementById('productGrid');
const productModalBackdrop = document.getElementById('productModalBackdrop');
const productModalTitle = document.getElementById('productModalTitle');
const btnOpenProductModal = document.getElementById('btnOpenProductModal');
const btnCloseProductModal = document.getElementById('btnCloseProductModal');
const btnCancelProductModal = document.getElementById('btnCancelProductModal');
const productForm = document.getElementById('productForm');
const editProductIdInput = document.getElementById('editProductId');
const productFileLabel = document.getElementById('productFileLabel');
const productFileInput = document.getElementById('productFile');
const productExtraInputs = [document.getElementById('productFile2'), document.getElementById('productFile3')];
const productPreviewBox = document.getElementById('productPreviewBox');
const productPreviewImg = document.getElementById('productPreviewImg');
const btnSaveProduct = document.getElementById('btnSaveProduct');

const CLOUDINARY_CLOUD_NAME = 'wzen4szx';
const CLOUDINARY_UPLOAD_PRESET = 'kirati_yh_preset';
let isSavingProduct = false;
let isProductReorderMode = false;
let productOrderBackup = [];
let productDragState = null;
const productReorderToolbar = document.getElementById('productReorderToolbar');
const btnToggleProductReorder = document.getElementById('btnToggleProductReorder');
const btnAutoSortCategory = document.getElementById('btnAutoSortCategory');
const btnCancelProductReorder = document.getElementById('btnCancelProductReorder');
const btnSaveProductOrder = document.getElementById('btnSaveProductOrder');
const productReorderActions = document.getElementById('productReorderActions');
const productReorderHint = document.getElementById('productReorderHint');


// ==========================================
// 1. เอฟเฟกต์ฟองน้ำ / ละอองแสงใต้น้ำลอยพลิ้ว
// ==========================================
(function initAmbientBubbles() {
  const container = document.getElementById('ambientParticles');
  if (!container) return;
  const bubbleCount = window.innerWidth < 600 ? 14 : 24;

  for (let i = 0; i < bubbleCount; i++) {
    const b = document.createElement('span');
    b.className = 'bubble-particle';
    const size = Math.floor(Math.random() * 14) + 6;
    b.style.width = size + 'px';
    b.style.height = size + 'px';
    b.style.left = (Math.random() * 100) + '%';
    b.style.animationDuration = (Math.random() * 10 + 9) + 's';
    b.style.animationDelay = (Math.random() * 10) + 's';
    container.appendChild(b);
  }
})();

// ==========================================
// 2. เอฟเฟกต์ประกายดาว (Sparkle Burst)
// ==========================================
const sparkleCanvas = document.getElementById('sparkleCanvas');
const sparkleCtx = sparkleCanvas ? sparkleCanvas.getContext('2d') : null;
let sparkles = [];
let sparkleAnimId = null;

function resizeSparkleCanvas() {
  if (!sparkleCanvas) return;
  sparkleCanvas.width = window.innerWidth;
  sparkleCanvas.height = window.innerHeight;
}
window.addEventListener('resize', resizeSparkleCanvas);
resizeSparkleCanvas();

function launchSparkles(x, y) {
  if (!sparkleCtx) return;
  const colors = ['#34d399', '#38bdf8', '#facc15', '#ffffff', '#a78bfa'];
  for (let i = 0; i < 28; i++) {
    const angle = (Math.PI * 2 * i) / 28 + (Math.random() - 0.5) * 0.4;
    const speed = Math.random() * 4.5 + 2;
    sparkles.push({
      x: x || window.innerWidth / 2,
      y: y || window.innerHeight / 2,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 1.5,
      size: Math.random() * 4 + 2,
      alpha: 1,
      color: colors[Math.floor(Math.random() * colors.length)]
    });
  }
  if (!sparkleAnimId) {
    animateSparkles();
  }
}

function animateSparkles() {
  if (!sparkleCtx) return;
  sparkleCtx.clearRect(0, 0, sparkleCanvas.width, sparkleCanvas.height);

  for (let i = sparkles.length - 1; i >= 0; i--) {
    const p = sparkles[i];
    p.x += p.vx;
    p.y += p.vy;
    p.vy += 0.12;
    p.alpha -= 0.024;

    if (p.alpha <= 0) {
      sparkles.splice(i, 1);
      continue;
    }

    sparkleCtx.save();
    sparkleCtx.globalAlpha = p.alpha;
    sparkleCtx.fillStyle = p.color;
    sparkleCtx.shadowBlur = 10;
    sparkleCtx.shadowColor = p.color;
    sparkleCtx.beginPath();
    sparkleCtx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
    sparkleCtx.fill();
    sparkleCtx.restore();
  }

  if (sparkles.length > 0) {
    sparkleAnimId = requestAnimationFrame(animateSparkles);
  } else {
    sparkleAnimId = null;
  }
}

// ==========================================
// 3. ระบบอัปเดต Coin & สถานะแอดมิน
// ==========================================
if (btnUpdateCoin) {
  btnUpdateCoin.onclick = () => {
    if (!isAdmin) return;
    const newCoin = coinInput.value.trim();
    if (!newCoin) return;
    socket.emit('admin_update_coin', newCoin);
    launchSparkles(window.innerWidth * 0.3, 140);
    showToast('🪙 อัพเดทยอด Coin เรียบร้อยแล้ว');
  };
}

socket.on('update_coin', (coinValue) => {
  if (coinDisplay) coinDisplay.textContent = coinValue || '0';
  if (coinInput) coinInput.value = coinValue || '';
});

function applyRoleUI() {
  if (isAdmin) {
    document.body.classList.add('admin-mode');
    btnToggleRole.textContent = '🔓 โหมดแอดมิน (ออกจากระบบ)';
    btnToggleRole.classList.add('is-admin');
  } else {
    document.body.classList.remove('admin-mode');
    isProductReorderMode = false;
    if (productReorderActions) productReorderActions.hidden = true;
    if (btnToggleProductReorder) btnToggleProductReorder.hidden = false;
    if (btnAutoSortCategory) btnAutoSortCategory.hidden = false;
    btnToggleRole.textContent = '🔒 เข้าสู่ระบบแอดมิน';
    btnToggleRole.classList.remove('is-admin');
  }
  updateStats();
  render();
  renderProducts();
}

function loginToServer(password, silent = false) {
  socket.emit('admin_login', password, (res) => {
    if (res && res.success) {
      isAdmin = true;
      sessionStorage.setItem('queue_admin_pass', password);
      if (!silent) {
        launchSparkles(window.innerWidth / 2, 100);
        showToast('🔓 เข้าสู่ระบบแอดมินสำเร็จ');
      }
      applyRoleUI();
    } else {
      isAdmin = false;
      sessionStorage.removeItem('queue_admin_pass');
      if (!silent) alert('รหัสผ่านไม่ถูกต้อง!');
      applyRoleUI();
    }
  });
}

btnToggleRole.onclick = () => {
  if (isAdmin) {
    isAdmin = false;
    sessionStorage.removeItem('queue_admin_pass');
    socket.emit('admin_logout');
    showToast('🔒 ออกจากโหมดแอดมินแล้ว (โหมดดูข้อมูล)');
    applyRoleUI();
  } else {
    const inputPass = prompt('กรุณากรอกรหัสผ่านแอดมิน:');
    if (inputPass === null) return;
    loginToServer(inputPass, false);
  }
};

function localMonthValue(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function updateMonthlySummary() {
  if (!monthPicker) return;
  const selectedMonth = monthPicker.value || localMonthValue();
  const monthlyQueues = queues.filter(q => (q.date || '').slice(0, 7) === selectedMonth);
  const completed = monthlyQueues.filter(q => q.status === 'completed').length;
  const pending = monthlyQueues.length - completed;
  const income = monthlyQueues.reduce((sum, q) => sum + (parseFloat(q.amount) || 0), 0);
  document.getElementById('monthQueueCount').textContent = monthlyQueues.length.toLocaleString('th-TH');
  document.getElementById('monthCompleted').textContent = completed.toLocaleString('th-TH');
  document.getElementById('monthPending').textContent = pending.toLocaleString('th-TH');

  document.getElementById('monthIncome').textContent = isAdmin
    ? '฿' + income.toLocaleString('th-TH')
    : '***';
}

if (monthPicker) {
  monthPicker.value = localMonthValue();
  monthPicker.addEventListener('change', updateMonthlySummary);
}

let toastTimer = null;
function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2600);
}

function updateStats() {
  const total = queues.length;
  const completed = queues.filter(q => q.status === 'completed').length;
  const pending = total - completed;
  const amount = queues.reduce((sum, q) => sum + (parseFloat(q.amount) || 0), 0);

  document.getElementById('statTotal').textContent = total;
  document.getElementById('statCompleted').textContent = completed;
  document.getElementById('statPending').textContent = pending;

  const progressTextEl = document.getElementById('progressText');
  const progressFillEl = document.getElementById('progressBarFill');
  const percent = total > 0 ? Math.round((completed / total) * 100) : 0;
  if (progressTextEl) {
    progressTextEl.textContent = `เสร็จแล้ว ${completed.toLocaleString('th-TH')}/${total.toLocaleString('th-TH')} คิว (${percent}%)`;
  }
  if (progressFillEl) {
    progressFillEl.style.width = `${percent}%`;
  }

  document.getElementById('statIncome').textContent = isAdmin
    ? '฿' + amount.toLocaleString('th-TH')
    : '***';
  updateMonthlySummary();
}

function render() {
  const filtered = queues.filter(q => {
    if (currentFilter === 'pending' && q.status !== 'pending') return false;
    if (currentFilter === 'completed' && q.status !== 'completed') return false;
    if (searchQuery.trim()) {
      const term = searchQuery.toLowerCase();
      const qNo = (q.queueNo || '').toLowerCase();
      const job = (q.jobTitle || '').toLowerCase();
      return qNo.includes(term) || job.includes(term);
    }
    return true;
  });

  if (filtered.length === 0) {
    queueListEl.innerHTML = '';
    emptyStateEl.style.display = 'block';
    return;
  }

  emptyStateEl.style.display = 'none';

  queueListEl.innerHTML = filtered.map((q, index) => {
    const isDone = q.status === 'completed';
    const animDelay = Math.min(index * 0.045, 0.45);

    if (isAdmin) {
      return `
        <div class="queue-card ${isDone ? 'completed' : 'pending'}" style="animation-delay: ${animDelay}s">
          <div class="card-top">
            <span class="card-badge">${escapeHtml(q.queueNo)}</span>
            <span class="card-datetime">📅 ${escapeHtml(q.date)} ⏰ ${escapeHtml(q.time)} น.</span>
          </div>
          <div class="card-job">${escapeHtml(q.jobTitle)}</div>
          ${q.notes ? `<div class="card-notes">📝 ${escapeHtml(q.notes)}</div>` : ''}
          <div class="card-bottom">
            <div class="amount">฿${(parseFloat(q.amount) || 0).toLocaleString('th-TH')}</div>
            <button class="btn-toggle ${isDone ? 'completed' : 'pending'}" onclick="toggleStatus('${q.id}', event)">
              ${isDone ? '🟢 เสร็จแล้ว' : '🔴 ยังไม่เสร็จ'}
            </button>
            <div class="card-actions">
              <button class="btn-icon" title="แก้ไข" onclick="openEdit('${q.id}')">✏️</button>
              <button class="btn-icon" title="ลบ" onclick="deleteQueue('${q.id}')">🗑️</button>
            </div>
          </div>
        </div>
      `;
    }

    return `
      <div class="queue-card ${isDone ? 'completed' : 'pending'}" style="animation-delay: ${animDelay}s">
        <div class="card-top">
          <span class="card-badge">${escapeHtml(q.queueNo)}</span>
          <span class="card-datetime">📅 ${escapeHtml(q.date)} ⏰ ${escapeHtml(q.time)} น.</span>
        </div>
        <div class="card-job">${escapeHtml(q.jobTitle)}</div>
        <div class="card-bottom">
          <span class="status-badge-readonly">
            ${isDone ? '🟢 เสร็จแล้ว' : '🔴 ยังไม่เสร็จ'}
          </span>
        </div>
      </div>
    `;
  }).join('');
}

function getNormalizedCategory(cat) {
  return PRODUCT_CATEGORIES.includes(cat) ? cat : DEFAULT_PRODUCT_CATEGORY;
}

function updateProductCategoryCounts() {
  const allCountEl = document.getElementById('count-all');
  if (allCountEl) allCountEl.textContent = products.length;

  PRODUCT_CATEGORIES.forEach(cat => {
    const countEl = document.getElementById(`count-${cat}`);
    if (countEl) {
      const count = products.filter(p => getNormalizedCategory(p.category) === cat).length;
      countEl.textContent = count;
    }
  });
}

function renderProducts() {
  if (!productGridEl) return;
  updateProductCategoryCounts();

  const filteredProducts = currentProductCategory === 'all'
    ? products
    : products.filter(p => getNormalizedCategory(p.category) === currentProductCategory);

  if (!filteredProducts || filteredProducts.length === 0) {
    productGridEl.innerHTML = `<div class="product-empty">ยังไม่มีรายการสินค้าในหมวดนี้</div>`;
    return;
  }

  productGridEl.innerHTML = filteredProducts.map((p, idx) => {
    const catName = getNormalizedCategory(p.category);
    const shortCat = catName.startsWith('Lanterns') ? 'ของใช้ทั่วไป' : catName;
    const animDelay = Math.min(idx * 0.04, 0.4);
    return `
      <div class="product-card ${isProductReorderMode ? 'product-card-reorder' : ''}" data-product-id="${escapeHtml(p.id)}" style="animation-delay: ${animDelay}s">
        ${isAdmin && isProductReorderMode ? `<button type="button" class="product-drag-handle" aria-label="ลากเพื่อเปลี่ยนตำแหน่ง" title="กดค้างแล้วลาก">⠿</button>` : ''}
        <span class="product-cat-badge" title="${escapeHtml(catName)}">${escapeHtml(shortCat)}</span>
        <div class="product-img-box">
          <img src="${p.image}" alt="${escapeHtml(p.name)}" loading="lazy" decoding="async">
        </div>
        ${(Array.isArray(p.images) ? p.images : [p.image]).filter(Boolean).length > 1 ? `<div class="product-image-thumbs">${(Array.isArray(p.images) ? p.images : [p.image]).filter(Boolean).map((url, i) => `<img src="${url}" alt="${escapeHtml(p.name)} มุมที่ ${i+1}" loading="lazy" decoding="async">`).join('')}</div>` : ''}
        <div class="product-info">
          <div class="product-title" title="${escapeHtml(p.name)}">${escapeHtml(p.name)}</div>
          <div class="product-price">${escapeHtml(p.price)}</div>
          ${isAdmin ? `<div class="product-stock-admin">
            <label>📦 คงเหลือ</label>
            <input type="number" min="0" step="1" value="${Math.max(0, Number(p.stock) || 0)}" id="stock-${escapeHtml(p.id)}" inputmode="numeric">
            <button type="button" class="btn-save-stock" onclick="saveProductStock('${escapeHtml(p.id)}')">บันทึกสต๊อก</button>
          </div>` : ''}
        </div>
        ${isAdmin ? `
          <div class="product-admin-actions">
            <button type="button" class="btn-edit-product" onclick="openEditProduct('${escapeHtml(p.id)}')">✏️ แก้ไข</button>
            <button type="button" class="btn-del-product" onclick="deleteProduct('${escapeHtml(p.id)}')">🗑️ ลบ</button>
          </div>
        ` : ''}
      </div>
    `;
  }).join('');
}


function getVisibleProductCards() {
  return Array.from(productGridEl.querySelectorAll('.product-card[data-product-id]'));
}

function setProductReorderMode(enabled) {
  if (!isAdmin) return;
  isProductReorderMode = Boolean(enabled);
  if (productReorderActions) productReorderActions.hidden = !isProductReorderMode;
  if (btnToggleProductReorder) btnToggleProductReorder.hidden = isProductReorderMode;
  if (btnAutoSortCategory) btnAutoSortCategory.hidden = isProductReorderMode;
  if (productReorderHint) {
    productReorderHint.textContent = isProductReorderMode
      ? 'กดค้างที่ปุ่ม ⠿ แล้วลากสินค้าไปตำแหน่งที่ต้องการ จากนั้นกดบันทึก'
      : 'จัดลำดับสินค้าได้ด้วยการลากบนมือถือหรือคอมพิวเตอร์';
  }
  renderProducts();
}


if (btnAutoSortCategory) {
  btnAutoSortCategory.addEventListener('click', async () => {
    if (!isAdmin) return;
    if (!products || products.length < 2) {
      showToast('มีสินค้าน้อยกว่า 2 รายการ ไม่จำเป็นต้องจัดเรียง');
      return;
    }
    if (!confirm('ต้องการจัดเรียงสินค้าทั้งหมดตามหมวดหมู่ (Skin Rob → Companions Skin → Glider → Boats → ของใช้ทั่วไป) และบันทึกทันทีใช่หรือไม่?')) {
      return;
    }

    const sorted = [...products].sort((a, b) => {
      const idxA = PRODUCT_CATEGORIES.indexOf(getNormalizedCategory(a.category));
      const idxB = PRODUCT_CATEGORIES.indexOf(getNormalizedCategory(b.category));
      return idxA - idxB;
    });

    const originalLabel = btnAutoSortCategory.textContent;
    btnAutoSortCategory.disabled = true;
    btnAutoSortCategory.textContent = '⏳ กำลังจัดเรียง...';

    try {
      const response = await fetch('/api/products/reorder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          password: sessionStorage.getItem('queue_admin_pass') || '',
          productIds: sorted.map(item => item.id)
        })
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.success) {
        throw new Error(result.error || 'จัดเรียงสินค้าไม่สำเร็จ');
      }
      products = Array.isArray(result.products) ? result.products : sorted;
      renderProducts();
      launchSparkles(window.innerWidth / 2, window.innerHeight * 0.35);
      showToast('✨ จัดเรียงสินค้าตามหมวดหมู่เรียบร้อยแล้ว');
    } catch (error) {
      alert(error.message || 'เกิดข้อผิดพลาดในการจัดเรียงสินค้า');
    } finally {
      btnAutoSortCategory.disabled = false;
      btnAutoSortCategory.textContent = originalLabel;
    }
  });
}

if (btnToggleProductReorder) {
  btnToggleProductReorder.addEventListener('click', () => {
    productOrderBackup = products.map(item => ({...item}));
    setProductReorderMode(true);
  });
}
if (btnCancelProductReorder) {
  btnCancelProductReorder.addEventListener('click', () => {
    products = productOrderBackup.map(item => ({...item}));
    setProductReorderMode(false);
    showToast('ยกเลิกการจัดเรียงแล้ว');
  });
}

if (productGridEl) {
  // ป้องกันมือถือเด้งเมนูคัดลอก/เลือกรูปภาพตอนอยู่ในโหมดจัดเรียง
  productGridEl.addEventListener('contextmenu', (event) => {
    if (isAdmin && isProductReorderMode) event.preventDefault();
  });
  productGridEl.addEventListener('selectstart', (event) => {
    if (isAdmin && isProductReorderMode) event.preventDefault();
  });

  productGridEl.addEventListener('pointerdown', (event) => {
    const handle = event.target.closest('.product-drag-handle');
    if (!handle || !isAdmin || !isProductReorderMode) return;
    const card = handle.closest('.product-card');
    if (!card) return;
    event.preventDefault();
    productDragState = { card, pointerId: event.pointerId, moved: false };
    card.classList.add('product-dragging');
    if (navigator.vibrate) navigator.vibrate(25);
  });

  document.addEventListener('pointermove', (event) => {
    if (!productDragState || event.pointerId !== productDragState.pointerId) return;
    const target = document.elementFromPoint(event.clientX, event.clientY);
    const overCard = target && target.closest ? target.closest('.product-card[data-product-id]') : null;
    if (!overCard || overCard === productDragState.card || overCard.parentElement !== productGridEl) return;
    const rect = overCard.getBoundingClientRect();
    const insertAfter = event.clientY > rect.top + rect.height / 2;
    if (insertAfter) {
      if (overCard.nextElementSibling !== productDragState.card) {
        productGridEl.insertBefore(productDragState.card, overCard.nextElementSibling);
        productDragState.moved = true;
      }
    } else if (overCard !== productDragState.card.nextElementSibling) {
      productGridEl.insertBefore(productDragState.card, overCard);
      productDragState.moved = true;
    }
  }, { passive: true });

  const finishProductDrag = (event) => {
    if (!productDragState || (event && event.pointerId !== productDragState.pointerId)) return;
    productDragState.card.classList.remove('product-dragging');
    productDragState = null;
  };
  document.addEventListener('pointerup', finishProductDrag);
  document.addEventListener('pointercancel', finishProductDrag);
}

if (btnSaveProductOrder) {
  btnSaveProductOrder.addEventListener('click', async () => {
    if (!isAdmin || !isProductReorderMode) return;
    const visibleIds = getVisibleProductCards().map(card => String(card.dataset.productId || ''));
    const visibleSet = new Set(visibleIds);
    const byId = new Map(products.map(item => [String(item.id || ''), item]));
    let cursor = 0;
    const reordered = products.map(item => {
      const itemId = String(item.id || '');
      return visibleSet.has(itemId) ? byId.get(visibleIds[cursor++]) : item;
    });
    // Guard against accidental partial reorder if the visible list changed while dragging.
    if (cursor !== visibleIds.length || reordered.some(item => !item)) {
      alert('ไม่สามารถจัดเรียงรายการได้ กรุณาลองใหม่อีกครั้ง');
      return;
    }
    const originalLabel = btnSaveProductOrder.textContent;
    btnSaveProductOrder.disabled = true;
    btnSaveProductOrder.textContent = '⏳ กำลังบันทึก...';
    try {
      const response = await fetch('/api/products/reorder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          password: sessionStorage.getItem('queue_admin_pass') || '',
          productIds: reordered.map(item => item.id)
        })
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.success) throw new Error(result.error || 'บันทึกลำดับสินค้าไม่สำเร็จ');
      products = Array.isArray(result.products) ? result.products : reordered;
      setProductReorderMode(false);
      showToast('บันทึกลำดับสินค้าเรียบร้อยแล้ว ✨');
    } catch (error) {
      alert(error.message || 'เกิดข้อผิดพลาดในการบันทึก');
      products = productOrderBackup.map(item => ({...item}));
      setProductReorderMode(false);
      renderProducts();
    } finally {
      btnSaveProductOrder.disabled = false;
      btnSaveProductOrder.textContent = originalLabel;
    }
  });
}

catTabButtons.forEach(btn => {
  btn.onclick = () => {
    catTabButtons.forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    currentProductCategory = btn.dataset.cat;
    renderProducts();
  };
});

// ลดขนาดไฟล์ก่อนอัปโหลด แต่รักษาความคมชัดไว้ให้มากที่สุด
// ไม่ย่อภาพที่มีด้านยาวไม่เกิน 1600px และใช้ WebP คุณภาพสูงเมื่อเบราว์เซอร์รองรับ
function resizeImageForUpload(file, maxDimension = 1600) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const scale = Math.min(1, maxDimension / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('เบราว์เซอร์ไม่สามารถประมวลผลรูปภาพได้'));
          return;
        }
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, w, h);

        // WebP quality 0.94 ให้ขนาดไฟล์เล็กลงโดยคุณภาพภาพยังสูง
        // หากเบราว์เซอร์ไม่รองรับ WebP ให้สำรองเป็น JPEG คุณภาพ 0.92
        canvas.toBlob((webpBlob) => {
          if (webpBlob && webpBlob.type === 'image/webp') {
            resolve(webpBlob);
            return;
          }
          canvas.toBlob((jpegBlob) => {
            if (jpegBlob) resolve(jpegBlob);
            else reject(new Error('แปลงไฟล์รูปภาพไม่สำเร็จ'));
          }, 'image/jpeg', 0.92);
        }, 'image/webp', 0.94);
      };
      img.onerror = () => reject(new Error('อ่านไฟล์รูปภาพไม่สำเร็จ'));
      img.src = e.target.result;
    };
    reader.onerror = () => reject(new Error('อ่านไฟล์รูปภาพไม่สำเร็จ'));
    reader.readAsDataURL(file);
  });
}

async function uploadToCloudinary(file) {
  const resizedBlob = await resizeImageForUpload(file, 1600);

  const formData = new FormData();
  const extension = resizedBlob.type === 'image/webp' ? 'webp' : 'jpg';
  formData.append('file', resizedBlob, `product.${extension}`);
  formData.append('upload_preset', CLOUDINARY_UPLOAD_PRESET);

  const response = await fetch(
    `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/image/upload`,
    {
      method: 'POST',
      body: formData
    }
  );

  if (!response.ok) {
    const errData = await response.json().catch(() => ({}));
    throw new Error(errData.error?.message || 'อัปโหลดรูปขึ้น Cloudinary ไม่สำเร็จ');
  }

  const data = await response.json();
  return data.secure_url.replace('/upload/', '/upload/f_auto,q_auto/');
}

[productFileInput, ...productExtraInputs].forEach((input, i) => { if (!input) return; input.addEventListener('change', e => { const file = e.target.files && e.target.files[0]; if (!file) return; const box = i === 0 ? productPreviewBox : document.getElementById(`productPreviewBox${i+1}`); const img = i === 0 ? productPreviewImg : document.getElementById(`productPreviewImg${i+1}`); if (img && box) { img.src = URL.createObjectURL(file); box.style.display = 'block'; } }); });

function resetProductForm() {
  if (productForm) productForm.reset();
  if (editProductIdInput) editProductIdInput.value = '';
  const stockInput = document.getElementById('productStockInput');
  if (stockInput) stockInput.value = '0';
  if (productModalTitle) productModalTitle.textContent = 'เพิ่มสินค้าใหม่';
  if (productFileLabel) productFileLabel.textContent = 'เลือกรูปสินค้าจากเครื่อง *';
  if (productFileInput) productFileInput.required = true;
  productExtraInputs.forEach((input, i) => { if (input) input.value = ''; const box = document.getElementById(`productPreviewBox${i+2}`); const img = document.getElementById(`productPreviewImg${i+2}`); if (box) box.style.display = 'none'; if (img) img.src = ''; });
  if (btnSaveProduct) btnSaveProduct.textContent = 'บันทึกสินค้า';
  if (productPreviewBox) productPreviewBox.style.display = 'none';
  if (productPreviewImg) productPreviewImg.src = '';

  const categorySelect = document.getElementById('productCategoryInput');
  if (categorySelect && currentProductCategory !== 'all') {
    categorySelect.value = currentProductCategory;
  }
}

function closeProductModal() {
  if (!productModalBackdrop) return;
  productModalBackdrop.classList.remove('open');
  resetProductForm();
}

if (btnOpenProductModal) {
  btnOpenProductModal.onclick = () => {
    if (!isAdmin) return;
    resetProductForm();
    productModalBackdrop.classList.add('open');
  };
}
if (btnCloseProductModal) btnCloseProductModal.onclick = closeProductModal;
if (btnCancelProductModal) btnCancelProductModal.onclick = closeProductModal;

// เปิดหน้าต่างแก้ไขสินค้า พร้อมดึงข้อมูลเดิมมาแสดง
window.openEditProduct = function(id) {
  if (!isAdmin) return;
  const prod = products.find(item => item.id === id);
  if (!prod) return;

  resetProductForm();

  if (editProductIdInput) editProductIdInput.value = prod.id;
  if (productModalTitle) productModalTitle.textContent = `แก้ไขสินค้า: ${prod.name}`;
  if (productFileLabel) productFileLabel.textContent = 'เปลี่ยนรูปสินค้า (เว้นว่างไว้หากใช้รูปเดิม)';
  if (productFileInput) productFileInput.required = false;
  if (btnSaveProduct) btnSaveProduct.textContent = 'บันทึกการแก้ไข';

  const categorySelect = document.getElementById('productCategoryInput');
  const nameInput = document.getElementById('productNameInput');
  const priceInput = document.getElementById('productPriceInput');

  if (categorySelect) categorySelect.value = getNormalizedCategory(prod.category);
  if (nameInput) nameInput.value = prod.name || '';
  if (priceInput) priceInput.value = prod.price || '';
  const stockInput = document.getElementById('productStockInput');
  if (stockInput) stockInput.value = Math.max(0, Number(prod.stock) || 0);

  const savedImages = Array.isArray(prod.images) && prod.images.length ? prod.images : [prod.image];
  if (savedImages[0] && productPreviewImg && productPreviewBox) { productPreviewImg.src = savedImages[0]; productPreviewBox.style.display = 'block'; }
  savedImages.slice(1, 3).forEach((url, i) => { const box = document.getElementById(`productPreviewBox${i+2}`); const img = document.getElementById(`productPreviewImg${i+2}`); if (url && box && img) { img.src = url; box.style.display = 'block'; } });

  productModalBackdrop.classList.add('open');
};

async function handleSaveProduct(e) {
  if (e) e.preventDefault();
  if (isSavingProduct) return;

  if (!isAdmin) {
    alert('กรุณาเข้าสู่ระบบแอดมินก่อนจัดการสินค้า');
    return;
  }

  const editingId = editProductIdInput ? editProductIdInput.value.trim() : '';
  const isEditing = Boolean(editingId);
  const existingProduct = isEditing ? products.find(p => p.id === editingId) : null;

  const files = [productFileInput, ...productExtraInputs].map(input => input && input.files ? input.files[0] : null);
  const file = files[0];
  const categoryInput = document.getElementById('productCategoryInput');
  const nameInput = document.getElementById('productNameInput');
  const priceInput = document.getElementById('productPriceInput');
  const category = categoryInput ? categoryInput.value : DEFAULT_PRODUCT_CATEGORY;
  const name = nameInput ? nameInput.value.trim() : '';
  const price = priceInput ? priceInput.value.trim() : '';
  const stockInput = document.getElementById('productStockInput');
  const stock = stockInput ? Math.max(0, Math.floor(Number(stockInput.value) || 0)) : (existingProduct ? Number(existingProduct.stock) || 0 : 0);

  if (!isEditing && !file) {
    alert('กรุณาเลือกรูปสินค้าจากเครื่องก่อนกดบันทึก');
    return;
  }
  if (!name || !price) {
    alert('กรุณากรอกชื่อสินค้าและราคาสินค้าให้ครบ');
    return;
  }

  isSavingProduct = true;
  if (btnSaveProduct) { btnSaveProduct.disabled = true; btnSaveProduct.textContent = files.some(Boolean) ? '⏳ กำลังอัปโหลดรูป...' : '💾 กำลังบันทึกข้อมูล...'; }

  try {
    const oldImages = existingProduct && Array.isArray(existingProduct.images) && existingProduct.images.length ? existingProduct.images : (existingProduct && existingProduct.image ? [existingProduct.image] : []);
    const finalImages = [...oldImages];
    for (let i = 0; i < files.length; i++) { if (files[i]) finalImages[i] = await uploadToCloudinary(files[i]); }
    while (finalImages.length && !finalImages[finalImages.length - 1]) finalImages.pop();
    const finalImageUrl = finalImages[0] || '';

    if (!finalImageUrl) {
      throw new Error('ไม่พบรูปภาพสินค้า');
    }

    if (btnSaveProduct) {
      btnSaveProduct.textContent = '💾 กำลังบันทึกข้อมูล...';
    }

    const endpoint = isEditing ? `/api/products/${encodeURIComponent(editingId)}` : '/api/products';
    const method = isEditing ? 'PUT' : 'POST';

    const res = await fetch(endpoint, {
      method: method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        password: sessionStorage.getItem('queue_admin_pass') || '',
        category: category,
        image: finalImageUrl,
        images: finalImages,
        name: name,
        price: price,
        stock: stock
      })
    });

    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data.products)) {
        products = data.products;
        renderProducts();
      }
      launchSparkles(window.innerWidth / 2, window.innerHeight * 0.35);
      showToast(isEditing ? '✏️ แก้ไขสินค้าเรียบร้อยแล้ว' : '✅ บันทึกสินค้าเรียบร้อยแล้ว');
      closeProductModal();
    } else {
      if (isEditing) {
        socket.emit('admin_edit_product', {
          id: editingId,
          category: category,
          image: finalImageUrl,
          images: finalImages,
          name: name,
          price: price
        });
        showToast('✏️ ส่งข้อมูลแก้ไขสินค้าแล้ว');
      } else {
        socket.emit('admin_add_product', {
          category: category,
          image: finalImageUrl,
          images: finalImages,
          name: name,
          price: price
        });
        showToast('✅ ส่งข้อมูลเพิ่มสินค้าแล้ว');
      }
      closeProductModal();
    }
  } catch (err) {
    alert('❌ เกิดข้อผิดพลาด: ' + err.message);
  } finally {
    isSavingProduct = false;
    if (btnSaveProduct) {
      btnSaveProduct.disabled = false;
      btnSaveProduct.textContent = isEditing ? 'บันทึกการแก้ไข' : 'บันทึกสินค้า';
    }
  }
}

if (productForm) {
  productForm.onsubmit = handleSaveProduct;
}

window.saveProductStock = function(id) {
  if (!isAdmin) return;
  const input = document.getElementById(`stock-${id}`);
  const stock = Number(input && input.value);
  if (!Number.isInteger(stock) || stock < 0) { alert('กรุณาใส่จำนวนตั้งแต่ 0 ชิ้นขึ้นไป'); return; }
  socket.emit('admin_update_product_stock', { id, stock });
  showToast('📦 บันทึกจำนวนสต๊อกแล้ว');
};

window.deleteProduct = function(id) {
  if (!isAdmin) return;
  if (confirm('ต้องการลบสินค้าชิ้นนี้ออกจากรายการใช่หรือไม่?')) {
    socket.emit('admin_delete_product', id);
    showToast('🗑️ ลบสินค้าเรียบร้อยแล้ว');
  }
};

function escapeHtml(str) {
  const d = document.createElement('div');
  d.textContent = str || '';
  return d.innerHTML;
}

socket.on('connect', () => {
  if (liveStatus) liveStatus.classList.remove('disconnected');
  if (liveStatusText) liveStatusText.textContent = 'เชื่อมต่อ Real-Time แล้ว';

  if (!sessionStorage.getItem('visited_counted')) {
    sessionStorage.setItem('visited_counted', '1');
    socket.emit('register_visit');
  }

  const savedPass = sessionStorage.getItem('queue_admin_pass');
  if (savedPass) {
    loginToServer(savedPass, true);
  }
});

socket.on('visitor_count', (count) => {
  const badgeEl = document.getElementById('visitorBadge');
  const countEl = document.getElementById('visitorCount');
  if (countEl) countEl.textContent = Number(count || 0).toLocaleString('th-TH');
  if (badgeEl) badgeEl.style.display = 'inline-flex';
});

socket.on('disconnect', () => {
  if (liveStatus) liveStatus.classList.add('disconnected');
  if (liveStatusText) liveStatusText.textContent = 'ขาดการเชื่อมต่อ';
});

socket.on('init_data', data => {
  queues = data;
  updateStats();
  render();
});

socket.on('update_products', data => {
  products = Array.isArray(data) ? data : [];
  renderProducts();
});

socket.on('queue_added', item => {
  queues.unshift(item);
  updateStats();
  render();
  launchSparkles(window.innerWidth / 2, 160);
  showToast(`⚡ มีคิวใหม่: ${item.queueNo}`);
});

socket.on('status_updated', ({ id, status }) => {
  const item = queues.find(q => q.id === id);
  if (item) {
    item.status = status;
    updateStats();
    render();
    if (status === 'completed') {
      launchSparkles(window.innerWidth / 2, window.innerHeight * 0.45);
    }
    showToast(`🔄 คิว ${item.queueNo} เปลี่ยนสถานะแล้ว`);
  }
});

socket.on('queue_updated', item => {
  const idx = queues.findIndex(q => q.id === item.id);
  if (idx !== -1) {
    queues[idx] = item;
    updateStats();
    render();
    showToast(`✏️ อัพเดตคิว ${item.queueNo}`);
  }
});

socket.on('queue_deleted', id => {
  queues = queues.filter(q => q.id !== id);
  updateStats();
  render();
  showToast('🗑️ ลบคิวเรียบร้อย');
});

window.toggleStatus = function(id, event) {
  if (!isAdmin) return;
  if (navigator.vibrate) navigator.vibrate(40);
  if (event && event.clientX) {
    launchSparkles(event.clientX, event.clientY);
  }
  socket.emit('toggle_status', id);
};

window.deleteQueue = function(id) {
  if (!isAdmin) return;
  if (confirm('คุณต้องการลบคิวนี้หรือไม่?')) {
    socket.emit('delete_queue', id);
  }
};

window.openEdit = function(id) {
  if (!isAdmin) return;
  const q = queues.find(item => item.id === id);
  if (!q) return;
  document.getElementById('modalTitle').textContent = `แก้ไขคิว: ${q.queueNo}`;
  editIdInput.value = q.id;
  document.getElementById('queueNo').value = q.queueNo;
  document.getElementById('amount').value = q.amount;
  document.getElementById('date').value = q.date;
  document.getElementById('time').value = q.time;
  document.getElementById('jobTitle').value = q.jobTitle;
  document.getElementById('notes').value = q.notes || '';
  modalBackdrop.classList.add('open');
};

btnOpenModal.onclick = () => {
  if (!isAdmin) return;
  document.getElementById('modalTitle').textContent = 'เพิ่มคิวงานใหม่';
  queueForm.reset();
  editIdInput.value = '';
  const now = new Date();
  document.getElementById('date').value = now.toISOString().split('T')[0];
  document.getElementById('time').value = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  document.getElementById('queueNo').value = `Q-${String(queues.length + 1).padStart(3, '0')}`;
  modalBackdrop.classList.add('open');
};

function closeModal() { modalBackdrop.classList.remove('open'); }
btnCloseModal.onclick = closeModal;
btnCancelModal.onclick = closeModal;

queueForm.onsubmit = e => {
  e.preventDefault();
  if (!isAdmin) return;
  const id = editIdInput.value;
  const data = {
    queueNo: document.getElementById('queueNo').value.trim(),
    amount: parseFloat(document.getElementById('amount').value) || 0,
    date: document.getElementById('date').value,
    time: document.getElementById('time').value,
    jobTitle: document.getElementById('jobTitle').value.trim(),
    notes: document.getElementById('notes').value.trim()
  };

  if (id) {
    socket.emit('update_queue', { id, ...data });
  } else {
    socket.emit('add_queue', {
      id: 'q-' + Date.now(),
      ...data,
      status: 'pending'
    });
  }
  closeModal();
};

searchInput.oninput = e => {
  searchQuery = e.target.value;
  render();
};

tabButtons.forEach(btn => {
  btn.onclick = () => {
    tabButtons.forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    currentFilter = btn.dataset.filter;
    render();
  };
});

// ==========================================
// 4. สัตว์เลี้ยงเดินเล่นด้านล่าง (Giftie)
// ==========================================
(function() {
  const pet = document.getElementById('web-pet-container');
  const petDir = document.getElementById('web-pet-direction');
  if (!pet || !petDir) return;

  // Keep the decorative pet, but avoid a layout-triggering `left` write on every frame.
  let posX = 20;
  let direction = 1;
  const speedPer60HzFrame = 1.2;
  const frameInterval = 1000 / 30; // 30fps is sufficient for this small decoration.
  let rafId = null;
  let lastFrameTime = 0;
  let lastMoveTime = 0;
  let lastMaxRight = 0;

  pet.style.left = '0px';
  pet.style.willChange = 'transform';

  function stopWalkLoop() {
    if (rafId !== null) cancelAnimationFrame(rafId);
    rafId = null;
    lastFrameTime = 0;
  }

  function walkLoop(now) {
    rafId = null;
    if (document.hidden) return;
    if (now - lastFrameTime < frameInterval) {
      rafId = requestAnimationFrame(walkLoop);
      return;
    }
    const elapsedFrames = lastFrameTime ? Math.min((now - lastFrameTime) / (1000 / 60), 2) : 1;
    lastFrameTime = now;

    // Read layout only occasionally, not on every animation frame.
    if (now - lastMoveTime > 500 || !lastMaxRight) {
      const contactBtn = document.getElementById('btnToggleContact');
      const btnWidth = contactBtn ? contactBtn.offsetWidth + 24 : 185;
      lastMaxRight = Math.max(10, window.innerWidth - btnWidth - 80);
      lastMoveTime = now;
    }
    posX += speedPer60HzFrame * elapsedFrames * direction;

    if (posX >= lastMaxRight) {
      posX = lastMaxRight;
      direction = -1;
      petDir.style.transform = 'scaleX(-1)';
    } else if (posX <= 10) {
      posX = 10;
      direction = 1;
      petDir.style.transform = 'scaleX(1)';
    }

    pet.style.transform = `translate3d(${posX}px, 0, 0)`;
    rafId = requestAnimationFrame(walkLoop);
  }

  function startWalkLoop() {
    if (rafId === null && !document.hidden) rafId = requestAnimationFrame(walkLoop);
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopWalkLoop();
    else startWalkLoop();
  });
  window.addEventListener('resize', () => { lastMaxRight = 0; });
  startWalkLoop();
})();

// ==========================================
// 5. ปุ่มติดต่อร้านลอย & คัดลอก Discord
// ==========================================
(function() {
  const wrap = document.getElementById('floatingContact');
  const toggleBtn = document.getElementById('btnToggleContact');
  const discordBtn = document.getElementById('btnCopyDiscord');

  if (toggleBtn && wrap) {
    toggleBtn.addEventListener('click', function(e) {
      e.stopPropagation();
      wrap.classList.toggle('open');
    });

    document.addEventListener('click', function(e) {
      if (!wrap.contains(e.target)) {
        wrap.classList.remove('open');
      }
    });
  }

  if (discordBtn) {
    discordBtn.addEventListener('click', function() {
      const discordId = '10_kirati';
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(discordId);
      } else {
        const temp = document.createElement('input');
        temp.value = discordId;
        document.body.appendChild(temp);
        temp.select();
        document.execCommand('copy');
        document.body.removeChild(temp);
      }
      showToast('📋 คัดลอก Discord: ' + discordId + ' แล้ว!');
    });
  }
})();

// ==========================================
// 6. ระบบ Lightbox กดดูรูปสินค้าขนาดใหญ่
// ==========================================
(function() {
  const productGrid = document.getElementById('productGrid');
  const lightbox = document.getElementById('productLightbox');
  const lightboxImg = document.getElementById('lightboxImg');
  const lightboxTitle = document.getElementById('lightboxTitle');
  const lightboxPrice = document.getElementById('lightboxPrice');
  const lightboxCaption = document.getElementById('lightboxCaption');
  const closeBtn = document.getElementById('btnCloseLightbox');

  if (!productGrid || !lightbox || !lightboxImg) return;

  function openLightbox(imgSrc, title, price) {
    lightboxImg.src = imgSrc;
    lightboxTitle.textContent = title || '';
    lightboxPrice.textContent = price || '';
    lightboxCaption.style.display = (title || price) ? 'block' : 'none';
    lightbox.classList.add('active');
    lightbox.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
  }

  function closeLightbox() {
    lightbox.classList.remove('active');
    lightbox.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
  }

  productGrid.addEventListener('click', function(e) {
    // ไม่เปิด Lightbox เมื่อคลิกส่วนจัดการสินค้าในหน้าแอดมิน
    // โดยเฉพาะช่องกรอกจำนวนสต๊อกและปุ่มบันทึก ซึ่งอยู่ภายในการ์ดสินค้า
    if (e.target.closest('.product-stock-admin, .product-admin-actions, .btn-del-product, .btn-edit-product, input, button, select, textarea, label')) return;
    const card = e.target.closest('.product-card');
    if (!card) return;

    const img = e.target.closest('.product-image-thumbs img') || card.querySelector('.product-img-box img, img');
    if (!img || !img.src) return;

    const titleEl = card.querySelector('.product-title');
    const priceEl = card.querySelector('.product-price');
    openLightbox(
      img.src,
      titleEl ? titleEl.textContent.trim() : '',
      priceEl ? priceEl.textContent.trim() : ''
    );
  });

  if (closeBtn) {
    closeBtn.addEventListener('click', closeLightbox);
  }

  lightbox.addEventListener('click', function(e) {
    if (e.target === lightbox) {
      closeLightbox();
    }
  });

  document.addEventListener('keydown', function(e) {
    if (e.key === 'Escape' && lightbox.classList.contains('active')) {
      closeLightbox();
    }
  });
})();

// ==========================================
// 7. ปุ่มเลื่อนขึ้นด้านบนสุด
// ==========================================
(function() {
  const scrollBtn = document.getElementById('btnScrollTop');
  if (!scrollBtn) return;

  window.addEventListener('scroll', () => {
    if (window.scrollY > 280) {
      scrollBtn.classList.add('visible');
    } else {
      scrollBtn.classList.remove('visible');
    }
  });

  scrollBtn.addEventListener('click', () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });
})();

applyRoleUI();
