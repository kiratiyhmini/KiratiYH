const socket = io();
let isAdmin = false;
// Stable per-browser chat identity; generated locally and reused for checkout links.
(function initKiratiChatIdentity(){
  try {
    let id = localStorage.getItem('kyh_customer_chat_id');
    if (!/^[a-zA-Z0-9_-]{20,80}$/.test(id || '')) {
      const bytes = new Uint8Array(24);
      if (window.crypto && crypto.getRandomValues) crypto.getRandomValues(bytes);
      else for (let i=0;i<bytes.length;i++) bytes[i]=Math.floor(Math.random()*256);
      id = Array.from(bytes, b => b.toString(16).padStart(2,'0')).join('');
      localStorage.setItem('kyh_customer_chat_id', id);
    }
    window.KYH_CHAT_ID = id;
  } catch (_) {
    window.KYH_CHAT_ID = 'kyh-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
  }
})();

let queues = [];
let products = [];
let currentFilter = 'all';
let currentStoreStatus = { isOpen: true, message: '' };

function renderStoreStatus(status) {
  currentStoreStatus = { isOpen: status && status.isOpen !== false, message: String(status && status.message || '') };
  const bar = document.getElementById('storeStatusBar');
  const value = document.getElementById('storeStatusValue');
  const message = document.getElementById('storeStatusMessage');
  if (!bar || !value || !message) return;
  bar.classList.toggle('is-open', currentStoreStatus.isOpen);
  bar.classList.toggle('is-closed', !currentStoreStatus.isOpen);
  value.textContent = currentStoreStatus.isOpen ? 'ร้านเปิด' : 'ร้านปิด';
  message.textContent = currentStoreStatus.message || (currentStoreStatus.isOpen ? 'ยินดีต้อนรับครับ พร้อมให้บริการ' : 'ขออภัย ขณะนี้ร้านปิดให้บริการ');
  const closed = !currentStoreStatus.isOpen;
  document.querySelectorAll('.kyh-buy-btn').forEach(button => {
    const outOfStock = button.dataset.kyhOutOfStock === 'true';
    button.disabled = closed || outOfStock;
    button.textContent = closed ? '🔒 ร้านปิดรับออเดอร์' : (outOfStock ? 'สินค้าหมด' : '➕ เพิ่มลงตะกร้า');
    button.title = closed ? 'ร้านปิดรับคำสั่งซื้อชั่วคราว' : '';
  });
  const cartButton = document.getElementById('kyhCartButton');
  if (cartButton) {
    cartButton.disabled = closed;
    cartButton.textContent = closed ? '🔒 ร้านปิดรับออเดอร์' : `🛒 ตะกร้า (${document.querySelectorAll('#kyhCartItems .kyh-cart-row').length})`;
  }
  ['kyhCartCheckout','kyhSubmit','kyhCoinSubmit'].forEach(id => {
    const button = document.getElementById(id);
    if (button) button.disabled = closed || (id === 'kyhCartCheckout' && !document.querySelector('#kyhCartItems .kyh-cart-row'));
  });
  document.querySelectorAll('#kyhCartItems [data-cart-inc], #kyhCartItems [data-cart-dec], #kyhCartItems [data-cart-remove]').forEach(button => {
    button.disabled = closed;
  });
}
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

// ปรับ URL รูป Cloudinary ที่แสดงบนเว็บให้มีขนาดไม่เกิน 1600x1600px
// ไม่เปลี่ยน URL ต้นฉบับที่บันทึกในข้อมูลสินค้า และไม่แตะผู้ให้บริการรูปอื่น
function optimizeCloudinaryDisplayUrl(imageUrl) {
  if (typeof imageUrl !== 'string' || !imageUrl) return imageUrl || '';
  try {
    const url = new URL(imageUrl, window.location.href);
    if (url.hostname !== 'res.cloudinary.com') return imageUrl;
    if (!url.pathname.includes('/image/upload/')) return imageUrl;

    // ใช้ไฟล์รูปแบบที่เหมาะกับเบราว์เซอร์และคุณภาพอัตโนมัติ
    // พร้อมจำกัดภาพขนาดใหญ่ไว้ไม่เกิน 1600px โดยไม่เปลี่ยน URL ต้นฉบับในฐานข้อมูล
    const uploadMarker = '/image/upload/';
    const markerIndex = url.pathname.indexOf(uploadMarker);
    const prefix = url.pathname.slice(0, markerIndex + uploadMarker.length);
    let transformations = url.pathname.slice(markerIndex + uploadMarker.length);

    const firstSegment = transformations.split('/')[0] || '';
    const hasAutoFormat = /(?:^|,)f_auto(?:,|$)/.test(firstSegment);
    const hasAutoQuality = /(?:^|,)q_auto(?::[^,]+)?(?:,|$)/.test(firstSegment);
    const hasSizeLimit = /(?:^|\/)c_limit,w_1600,h_1600(?:,|\/|$)/.test(transformations);

    const additions = [];
    if (!hasAutoFormat) additions.push('f_auto');
    if (!hasAutoQuality) additions.push('q_auto:good');
    if (!hasSizeLimit) additions.push('c_limit,w_1600,h_1600');

    if (additions.length) {
      url.pathname = prefix + additions.join(',') + '/' + transformations;
    }
    return url.toString();
  } catch (_) {
    return imageUrl;
  }
}
let isSavingProduct = false;
let isProductReorderMode = false;
let productOrderBackup = [];
let productDragState = null;
const productReorderToolbar = document.getElementById('productReorderToolbar');
const btnToggleProductReorder = document.getElementById('btnToggleProductReorder');
const btnAutoSortCategory = document.getElementById('btnAutoSortCategory');
const btnAutoSortOutOfStock = document.getElementById('btnAutoSortOutOfStock');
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
          <img src="${escapeHtml(optimizeCloudinaryDisplayUrl(p.image))}" alt="${escapeHtml(p.name)}" loading="lazy" decoding="async">
        </div>
        ${(Array.isArray(p.images) ? p.images : [p.image]).filter(Boolean).length > 1 ? `<div class="product-image-thumbs">${(Array.isArray(p.images) ? p.images : [p.image]).filter(Boolean).map((url, i) => `<img src="${escapeHtml(optimizeCloudinaryDisplayUrl(url))}" alt="${escapeHtml(p.name)} มุมที่ ${i+1}" loading="lazy" decoding="async">`).join('')}</div>` : ''}
        <div class="product-info">
          <div class="product-title" title="${escapeHtml(p.name)}">${escapeHtml(p.name)}</div>
          <div class="product-price">${escapeHtml(p.price)}</div>
          ${isAdmin ? `<div class="product-stock-admin">
            <label>📦 คงเหลือ</label>
            <input type="number" min="0" step="1" value="${Math.max(0, Number(p.stock) || 0)}" id="stock-${escapeHtml(p.id)}" inputmode="numeric">
            <button type="button" class="btn-save-stock" onclick="saveProductStock('${escapeHtml(p.id)}')">บันทึกสต๊อก</button>
            <div class="product-admin-note">
              <input type="text" id="admin-note-${escapeHtml(p.id)}" value="${escapeHtml(p.adminNote || '')}" placeholder="พิมพ์โน้ตส่วนตัว" aria-label="โน้ตส่วนตัวของแอดมิน" autocomplete="off" spellcheck="false">
              <button type="button" class="btn-save-admin-note" onclick="saveProductAdminNote('${escapeHtml(p.id)}')">บันทึก</button>
            </div>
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
  if (btnAutoSortOutOfStock) btnAutoSortOutOfStock.hidden = isProductReorderMode;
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


// จัดสินค้าที่สต๊อกหมดไปไว้ท้ายรายการ โดยคงลำดับเดิมของสินค้าในแต่ละกลุ่ม
if (btnAutoSortOutOfStock) {
  btnAutoSortOutOfStock.addEventListener('click', async () => {
    if (!isAdmin) return;
    if (!products || products.length < 2) {
      showToast('มีสินค้าไม่เพียงพอสำหรับจัดเรียง');
      return;
    }

    const outOfStockCount = products.filter(item => Math.max(0, Number(item.stock) || 0) <= 0).length;
    if (outOfStockCount === 0) {
      showToast('ไม่มีสินค้าที่สต๊อกหมด');
      return;
    }
    if (!confirm(`ต้องการย้ายสินค้าที่สต๊อกหมด ${outOfStockCount} รายการ ไปไว้ล่างสุด และบันทึกลำดับทันทีใช่หรือไม่?`)) {
      return;
    }

    const sorted = products
      .map((item, index) => ({ item, index }))
      .sort((a, b) => {
        const aOut = Math.max(0, Number(a.item.stock) || 0) <= 0;
        const bOut = Math.max(0, Number(b.item.stock) || 0) <= 0;
        return Number(aOut) - Number(bOut) || a.index - b.index;
      })
      .map(entry => entry.item);

    const originalLabel = btnAutoSortOutOfStock.textContent;
    btnAutoSortOutOfStock.disabled = true;
    btnAutoSortOutOfStock.textContent = '⏳ กำลังจัดเรียง...';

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
      showToast(`📦 ย้ายสินค้าสต๊อกหมด ${outOfStockCount} รายการ ไว้ล่างสุดแล้ว`);
    } catch (error) {
      alert(error.message || 'เกิดข้อผิดพลาดในการจัดเรียงสินค้า');
    } finally {
      btnAutoSortOutOfStock.disabled = false;
      btnAutoSortOutOfStock.textContent = originalLabel;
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

// อัปโหลดรูปแชทโดยส่งไฟล์ต้นฉบับตรงไป Cloudinary เพื่อรองรับรูปจากมือถือ
// (เช่น HEIC/HEIF หรือไฟล์ที่เบราว์เซอร์ถอดรหัสผ่าน canvas ไม่ได้)
async function uploadChatImage(file) {
  if (!file || !file.type || !file.type.startsWith('image/')) {
    throw new Error('กรุณาเลือกไฟล์รูปภาพ');
  }
  const formData = new FormData();
  const safeName = (file.name || 'chat-image').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
  formData.append('file', file, safeName);
  formData.append('upload_preset', CLOUDINARY_UPLOAD_PRESET);

  const response = await fetch(`https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/image/upload`, {
    method: 'POST',
    body: formData
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.secure_url) {
    throw new Error(data.error?.message || `อัปโหลดรูปไม่สำเร็จ (HTTP ${response.status})`);
  }
  return data.secure_url.replace('/upload/', '/upload/f_auto,q_auto/');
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

window.saveProductAdminNote = function(id) {
  if (!isAdmin) return;
  const input = document.getElementById(`admin-note-${id}`);
  if (!input) return;
  const note = String(input.value || '').trim();
  socket.emit('admin_update_product_note', { id, note });
  showToast('บันทึกโน้ตแอดมินแล้ว');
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

socket.on('store_status_update', status => renderStoreStatus(status));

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

  let posX = 20;
  let direction = 1;
  const speed = 1.2;

  function walkLoop() {
    const contactBtn = document.getElementById('btnToggleContact');
    const btnWidth = contactBtn ? contactBtn.offsetWidth + 24 : 185;
    const maxRight = window.innerWidth - btnWidth - 80;
    posX += speed * direction;

    if (posX >= maxRight) {
      posX = maxRight;
      direction = -1;
      petDir.style.transform = 'scaleX(-1)';
    } else if (posX <= 10) {
      posX = 10;
      direction = 1;
      petDir.style.transform = 'scaleX(1)';
    }

    pet.style.left = posX + 'px';
    requestAnimationFrame(walkLoop);
  }

  requestAnimationFrame(walkLoop);
})();

// ==========================================
// 5. ปุ่มติดต่อร้านลอย & คัดลอก Discord
// ==========================================
(function() {
  const wrap = document.getElementById('floatingContact');
  const toggleBtn = document.getElementById('btnToggleContact');
  const discordBtn = document.getElementById('btnCopyDiscord');

  if (toggleBtn && wrap) {
    // ปรับชื่อปุ่มติดต่อหลักตามข้อความที่ต้องการ
    toggleBtn.textContent = 'ช่องทางติดต่อ';
    toggleBtn.setAttribute('aria-label', 'ช่องทางติดต่อ');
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
// 7. ปุ่มเลื่อนขึ้นด้านบนสุด (รองรับมือถือ/Android)
// ==========================================
(function() {
  const scrollBtn = document.getElementById('btnScrollTop');
  if (!scrollBtn) return;

  const updateScrollButton = () => {
    const scrollTop = window.scrollY || document.documentElement.scrollTop || document.body.scrollTop || 0;
    scrollBtn.classList.toggle('visible', scrollTop > 280);
  };

  window.addEventListener('scroll', updateScrollButton, { passive: true });
  document.addEventListener('scroll', updateScrollButton, { passive: true, capture: true });
  window.addEventListener('pageshow', updateScrollButton);
  updateScrollButton();

  const goToTop = (event) => {
    if (event) {
      event.preventDefault();
      event.stopPropagation();
    }
    const scroller = document.scrollingElement || document.documentElement;
    try { scroller.scrollTo({ top: 0, behavior: 'smooth' }); }
    catch (error) { scroller.scrollTop = 0; }
    window.scrollTo(0, 0);
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
  };

  scrollBtn.addEventListener('click', goToTop, true);
  scrollBtn.addEventListener('touchend', goToTop, { passive: false });
})();

applyRoleUI();


// ==========================================
// KiratiYH checkout + manual payment + admin fulfillment
// ==========================================
(() => {
  let checkoutProduct = null;
  let paymentConfig = {};
  const CART_KEY = 'kiratiyh_cart_v1';
  let cart = loadCart();
  function loadCart(){ try { const v=JSON.parse(localStorage.getItem(CART_KEY)||'[]'); return Array.isArray(v)?v:[]; } catch(e){ return []; } }
  function saveCart(){ localStorage.setItem(CART_KEY, JSON.stringify(cart)); updateCartButton(); }
  const money = n => '฿' + Number(n || 0).toLocaleString('th-TH', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  // ส่วนลด 5% เมื่อมีสินค้าอย่างน้อย 2 รายการ (นับชนิดสินค้า ไม่ใช่จำนวนชิ้น)
  function calculateCartTotals(rows = cart) {
    const validRows = rows.filter(row => productById(row.productId) && Number(row.quantity) > 0);
    const subtotal = validRows.reduce((sum, row) => {
      const product = productById(row.productId);
      const price = Number(String(product.price || '').replace(/[^0-9.]/g, '')) || 0;
      return sum + price * Number(row.quantity);
    }, 0);
    const discountRate = validRows.length >= 2 ? 0.05 : 0;
    const discount = Math.round(subtotal * discountRate * 100) / 100;
    return { subtotal: Math.round(subtotal * 100) / 100, discount, total: Math.round((subtotal - discount) * 100) / 100, qualifies: discountRate > 0 };
  }
  const make = (tag, attrs = {}, html = '') => {
    const el = document.createElement(tag);
    Object.entries(attrs).forEach(([k,v]) => el.setAttribute(k,v));
    el.innerHTML = html;
    return el;
  };
  const style = make('style', {}, `
    .kyh-buy-btn{width:100%;margin-top:10px;border:0;border-radius:12px;padding:11px;background:linear-gradient(135deg,#0ea5e9,#2563eb);color:white;font-weight:700;cursor:pointer}
    .product-header{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}.product-header h2{margin-right:auto}.kyh-cart-fab{position:static;z-index:2;flex:0 0 auto;border:2px solid #fff;border-radius:999px;padding:10px 17px;background:linear-gradient(135deg,#ffe066 0%,#ff9800 48%,#f4511e 100%);color:#241300;font-size:15px;font-weight:900;letter-spacing:.2px;text-shadow:0 1px 0 #fff8;box-shadow:0 3px 0 #a83b00,0 5px 15px #0006,0 0 16px #ffb30099;cursor:pointer;min-height:44px;white-space:nowrap}.kyh-cart-fab:active{transform:translateY(2px);box-shadow:0 1px 0 #a83b00,0 2px 8px #0006}.product-header .kyh-cart-fab{margin-left:auto}@media(max-width:600px){.product-header{gap:8px}.product-header .kyh-cart-fab{padding:9px 13px;font-size:14px;min-height:40px}}
    .kyh-cart-row{display:grid;grid-template-columns:88px minmax(0,1fr);gap:12px;align-items:center;padding:12px;border:1px solid #475569;border-radius:12px;margin:8px 0;background:#1e293b}.kyh-cart-thumb{width:88px;height:88px;object-fit:cover;border-radius:10px;border:1px solid #64748b;background:#0f172a}.kyh-cart-info{min-width:0}.kyh-cart-name{font-weight:800;overflow-wrap:anywhere;margin-bottom:4px}.kyh-cart-controls{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-top:8px}@media(max-width:420px){.kyh-cart-row{grid-template-columns:72px minmax(0,1fr);gap:9px;padding:9px}.kyh-cart-thumb{width:72px;height:72px}}.kyh-cart-controls button{padding:6px 10px!important;background:#334155;color:white}.kyh-cart-total{font-size:19px;font-weight:800;text-align:right;margin:14px 0}.kyh-discount-summary{display:grid;gap:8px;margin-top:12px;padding:12px;border:1px solid #3b6384;border-radius:12px;background:#13243a;text-align:left;font-size:14px}.kyh-discount-summary>div{display:flex;justify-content:space-between;gap:12px;align-items:center}.kyh-discount-line{color:#86efac}.kyh-discount-grand{padding-top:9px;border-top:1px solid #49617b;font-weight:900}.kyh-discount-grand strong{font-size:23px;color:#7dd3fc}.kyh-checkout-summary-title{display:block;margin-bottom:9px}.kyh-checkout-item{display:grid;grid-template-columns:62px minmax(0,1fr);gap:10px;align-items:center;padding:8px 0;border-bottom:1px solid #3b4d65}.kyh-checkout-item img{width:62px;height:62px;object-fit:cover;border-radius:9px;border:1px solid #64748b;background:#0f172a}.kyh-checkout-item div{display:grid;gap:4px;min-width:0}.kyh-checkout-item b{overflow-wrap:anywhere}.kyh-checkout-item span{font-size:13px;color:#cbd5e1}
    .kyh-buy-btn:disabled{opacity:.45;cursor:not-allowed}
    .kyh-modal{position:fixed;inset:0;z-index:10050;background:#020617c9;display:none;align-items:center;justify-content:center;padding:14px;overflow:auto}
    .kyh-modal.open{display:flex}.kyh-panel{width:min(560px,100%);max-height:94vh;overflow:auto;background:#0f172a;color:#f8fafc;border:1px solid #38bdf8;border-radius:20px;padding:20px;box-shadow:0 20px 70px #000a}
    .kyh-panel h2{margin:0 0 14px}.kyh-panel label{display:block;margin:10px 0 5px;font-size:14px;color:#bae6fd}
    .kyh-panel input,.kyh-panel textarea,.kyh-panel select{width:100%;padding:11px;border-radius:10px;border:1px solid #475569;background:#1e293b;color:white}
    .kyh-actions{display:flex;gap:8px;margin-top:16px;flex-wrap:wrap}.kyh-actions button,.kyh-panel button{border:0;border-radius:10px;padding:10px 14px;font-weight:700;cursor:pointer}
    .kyh-primary{background:#0284c7;color:white}.kyh-secondary{background:#334155;color:white}
    .kyh-pay-choice{display:flex;gap:8px;margin:12px 0;flex-wrap:wrap}.kyh-pay-choice label{min-width:105px}.kyh-pay-choice label{flex:1;border:1px solid #475569;border-radius:12px;padding:10px;cursor:pointer}
    .kyh-pay-choice input{width:auto}.kyh-pay-info{background:#1e293b;padding:12px;border-radius:12px;margin:10px 0;overflow-wrap:anywhere}
    .kyh-qr{display:block;max-width:220px;max-height:220px;object-fit:contain;margin:10px auto;background:white;padding:8px;border-radius:12px}
    .kyh-admin-box{margin:18px 0;padding:16px;background:#0f172acc;border:1px solid #38bdf8;border-radius:16px;color:white}
    .kyh-order{border:1px solid #475569;border-radius:12px;padding:12px;margin:10px 0;background:#1e293b}
    .kyh-slip-head{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin:10px 0}
    .kyh-slip-badge{display:inline-flex;align-items:center;gap:6px;border-radius:999px;padding:6px 12px;font-size:13px;font-weight:800;border:1px solid currentColor}
    .kyh-slip-badge.pending{color:#facc15;background:#713f1226}.kyh-slip-badge.processing{color:#60a5fa;background:#1d4ed826}.kyh-slip-badge.verified{color:#4ade80;background:#14532d33}.kyh-slip-badge.rejected,.kyh-slip-badge.error{color:#f87171;background:#7f1d1d33}.kyh-slip-badge.needs_review{color:#fb923c;background:#7c2d1233}.kyh-slip-box{margin:12px 0;padding:13px;border:1px solid #25618b;border-radius:14px;background:linear-gradient(145deg,#102b46,#122238);}
    .kyh-slip-title{display:flex;align-items:center;gap:9px;font-weight:800;margin-bottom:5px}.kyh-slip-sub{font-size:13px;color:#cbd5e1;margin-bottom:10px}.kyh-slip-run{width:100%;padding:12px 14px!important;border:1px solid #38bdf8!important;border-radius:11px!important;background:linear-gradient(110deg,#0284c7,#2563eb)!important;color:#fff!important;font-size:15px;font-weight:800}.kyh-slip-result{margin-top:10px;padding:11px;border:1px dashed #64748b;border-radius:11px;background:#0f1c30;overflow-wrap:anywhere;font-size:13px}.kyh-slip-result b{display:block;margin-bottom:4px;font-size:14px}.kyh-slip-result.pending{border-color:#eab308}.kyh-slip-result.processing{border-color:#3b82f6}.kyh-slip-result.verified{border-color:#22c55e}.kyh-slip-result.rejected,.kyh-slip-result.error{border-color:#ef4444}.kyh-slip-result.needs_review{border-color:#f97316;background:#2b1b18}.kyh-slip-meta{color:#cbd5e1;margin-top:5px;font-size:12px}
    .kyh-order-items{display:grid;gap:9px;margin:12px 0}.kyh-order-item{display:grid;grid-template-columns:104px minmax(0,1fr);gap:11px;align-items:center;padding:9px;border:1px solid #475569;border-radius:10px;background:#172538}.kyh-order-product-img,.kyh-order-product-noimg{width:104px;height:104px;object-fit:contain;display:flex;align-items:center;justify-content:center;border-radius:8px;background:#0b1220;border:1px solid #64748b;color:#94a3b8;font-size:12px}.kyh-order-item-info{min-width:0;display:grid;gap:4px;overflow-wrap:anywhere}.kyh-order-item-info strong{color:#7dd3fc}.kyh-order-delete{background:#b91c1c!important;color:#fff!important}.kyh-store-status-controls{display:grid;gap:10px}.kyh-store-status-actions{display:flex;flex-wrap:wrap;gap:8px}.kyh-store-status-controls input{width:100%;padding:11px;border-radius:10px;border:1px solid #475569;background:#1e293b;color:white}.kyh-store-status-controls button:disabled{opacity:.55}@media(max-width:420px){.kyh-order-item{grid-template-columns:88px minmax(0,1fr);gap:8px;padding:7px}.kyh-order-product-img,.kyh-order-product-noimg{width:88px;height:88px}}
    .kyh-payment-admin-section{margin-top:14px;padding:18px;border:1px solid #2876a7;border-radius:18px;background:linear-gradient(145deg,rgba(12,35,62,.96),rgba(8,26,48,.98));box-shadow:inset 0 1px 0 #ffffff0c,0 12px 28px #02061740}
    .kyh-payment-admin-heading{display:flex;align-items:flex-start;gap:13px;margin-bottom:16px}.kyh-payment-admin-icon{font-size:34px;line-height:1.1;filter:drop-shadow(0 3px 7px #f59e0b55)}.kyh-payment-admin-heading h2{margin:0 0 8px;font-size:clamp(26px,2.8vw,36px);font-weight:900;line-height:1.2;color:#f8fafc}.kyh-payment-admin-heading p{margin:0;color:#d5e4f3;font-size:17px;line-height:1.6}
    .kyh-payment-admin-section details{margin:10px 0 16px;padding:10px 12px;border:1px solid #24577c;border-radius:12px;background:#0c2944}.kyh-payment-admin-section details summary{cursor:pointer;color:#67d8ff;font-weight:800;font-size:19px}.kyh-payment-admin-section details form{padding-top:10px}
    .kyh-refresh-orders-wrap{display:grid;gap:7px;margin:16px 0 20px;padding:10px;border:1px solid #28628a;border-radius:15px;background:linear-gradient(145deg,#0b2c4a,#10243b)}.kyh-refresh-orders-btn{display:flex;align-items:center;justify-content:center;gap:12px;width:100%;min-height:68px;padding:15px 20px;border:2px solid #16c8f5;border-radius:14px;background:linear-gradient(100deg,#0876c9,#079af0);color:#fff;font-size:25px;font-weight:900;box-shadow:0 5px 18px #0284c755;cursor:pointer}.kyh-refresh-orders-icon{font-size:30px;line-height:1}.kyh-refresh-orders-hint{text-align:center;color:#d7e8f8;font-size:17px}
    .kyh-order-redesign{margin:16px 0;padding:20px;border:1px solid #3d6791;border-radius:16px;background:linear-gradient(145deg,#1b2e49,#101f36);box-shadow:0 8px 20px #02061735}.kyh-order-heading{margin:0 0 13px;padding:2px 0 12px;border-bottom:1px solid #426083}.kyh-order-number{display:flex;align-items:center;gap:10px;flex-wrap:wrap;font-size:23px}.kyh-order-number b{font-weight:900;color:#f8fafc}.kyh-order-number strong{color:#facc15;font-size:23px}.kyh-order-heading .kyh-slip-badge{padding:9px 16px;font-size:17px}.kyh-order-layout{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.08fr);gap:20px;align-items:center}.kyh-order-left,.kyh-order-right{min-width:0}.kyh-order-summary{padding-bottom:10px;border-bottom:1px solid #47617e}.kyh-order-items{margin:0 0 8px}.kyh-order-item{grid-template-columns:140px minmax(0,1fr);gap:14px;padding:11px;background:#10243d;border-color:#385779}.kyh-order-product-img,.kyh-order-product-noimg{width:140px;height:140px}.kyh-order-item-info{font-size:18px;gap:7px}.kyh-order-item-info b{font-size:21px;line-height:1.35}.kyh-order-item-info strong{font-size:25px}.kyh-order-total{padding:10px 4px 0;font-size:23px;font-weight:800}.kyh-order-total strong{color:#7dd3fc;font-size:30px}.kyh-order-discount-detail{font-size:14px;color:#86efac;font-weight:700;margin-bottom:4px}.kyh-order-meta{padding:10px 4px 0;display:grid;gap:5px}.kyh-order-meta p{margin:0;font-size:18px;line-height:1.5}.kyh-slip-link{width:max-content;color:#168bff;font-weight:800;text-decoration:underline;font-size:19px}.kyh-order-meta .kyh-muted{font-size:13px}.kyh-order-right .kyh-slip-box{margin:0;padding:15px;border-radius:16px;background:linear-gradient(145deg,#102b46,#122238);border-color:#28618b}.kyh-slip-shield{display:inline-grid;place-items:center;width:35px;height:35px;border-radius:50%;background:#064e3b;color:#4ade80;font-size:22px;box-shadow:0 0 16px #10b98155}.kyh-order-right .kyh-slip-title{font-size:22px}.kyh-order-right .kyh-slip-sub{font-size:17px}.kyh-order-right .kyh-slip-run{min-height:68px;font-size:24px}.kyh-order-right .kyh-slip-result{padding:16px;font-size:17px}.kyh-order-right .kyh-slip-result b{font-size:20px}.kyh-order-right .kyh-slip-meta{font-size:12px;line-height:1.5}.kyh-order-admin-controls{margin-top:15px}.kyh-order-admin-controls label{display:block;margin:0 0 8px;font-size:18px;color:#e2e8f0}.kyh-order-admin-controls input{width:100%;min-height:56px;padding:13px 15px;border:1px solid #426083;border-radius:11px;background:#0d1b31;color:#fff;font-size:15px}.kyh-order-admin-controls .kyh-actions{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:9px;margin-top:14px}.kyh-order-admin-controls .kyh-actions button{min-height:64px;padding:12px 10px;font-size:18px;border-radius:12px}.kyh-order-admin-controls .kyh-primary{background:linear-gradient(110deg,#087bd8,#075de0);border:1px solid #17c6ff}.kyh-order-admin-controls .kyh-secondary{background:linear-gradient(110deg,#334b67,#263d58);border:1px solid #496986}.kyh-order-admin-controls .kyh-order-delete{background:linear-gradient(110deg,#ef2929,#b90f1c)!important;border:1px solid #ff5151!important}
    /* Final order-card polish: clear status, stronger CheckSlips panel, and reliable phone layout. */
    .kyh-order-heading .kyh-slip-badge.pending{background:linear-gradient(180deg,#ffe66b,#facc15);color:#172033;border:1px solid #fff0a6;box-shadow:0 3px 12px #facc1545;font-weight:900}
    .kyh-order-right .kyh-slip-box{border:1px solid #38a8e8;box-shadow:inset 0 1px 0 #ffffff12,0 8px 20px #02061745}
    .kyh-order-right .kyh-slip-run{min-height:72px;border:2px solid #22d3ee!important;box-shadow:0 5px 16px #0284c755;font-size:24px}
    .kyh-order-admin-controls .kyh-actions button{font-weight:900;letter-spacing:.1px;box-shadow:0 3px 9px #02061735}
    @media(max-width:1100px){.kyh-payment-admin-section{padding:14px}.kyh-payment-admin-heading{gap:9px}.kyh-payment-admin-heading p{font-size:15px}.kyh-refresh-orders-btn{min-height:58px;font-size:20px}.kyh-order-redesign{padding:13px}.kyh-order-layout{grid-template-columns:1fr;gap:14px;align-items:stretch}.kyh-order-right .kyh-slip-box{padding:14px}.kyh-order-item{grid-template-columns:116px minmax(0,1fr);gap:11px}.kyh-order-product-img,.kyh-order-product-noimg{width:116px;height:116px}.kyh-order-item-info b{font-size:18px}.kyh-order-item-info{font-size:15px}.kyh-order-item-info strong{font-size:21px}.kyh-order-meta p{font-size:16px}.kyh-order-admin-controls .kyh-actions{grid-template-columns:repeat(2,minmax(0,1fr))}.kyh-order-admin-controls .kyh-actions button{font-size:15px;min-height:58px}}
    @media(max-width:380px){.kyh-payment-admin-heading h2{font-size:18px}.kyh-payment-admin-icon{font-size:27px}.kyh-order-number,.kyh-order-number strong{font-size:16px}.kyh-order-item{grid-template-columns:96px minmax(0,1fr);gap:9px}.kyh-order-product-img,.kyh-order-product-noimg{width:96px;height:96px}.kyh-order-admin-controls .kyh-actions{grid-template-columns:1fr 1fr}.kyh-order-admin-controls .kyh-actions button{padding:9px 5px;font-size:12px;min-height:50px}}
    .kyh-muted{font-size:13px;color:#cbd5e1}.kyh-status{color:#fde68a;font-weight:700}
    .kyh-coin-panel{background:radial-gradient(ellipse at top,#075985 0%,#0f172a 62%);border-color:#67e8f9}
    .kyh-coin-heading{display:flex;align-items:center;gap:12px;margin-bottom:14px}
    .kyh-coin-heading h2{margin:0 0 3px}.kyh-coin-heading p{margin:0;color:#bae6fd;font-size:13px}
    .kyh-coin-badge{display:grid;place-items:center;width:52px;height:52px;border-radius:16px;background:linear-gradient(135deg,#fef08a,#f59e0b);font-size:28px;box-shadow:0 0 22px #fbbf2466}
    .kyh-coin-rate{padding:12px;border-radius:14px;background:#082f49;border:1px solid #0ea5e9;margin:10px 0 14px}
    .kyh-coin-rate-grid{display:grid;grid-template-columns:1fr 1fr;gap:7px;margin-top:8px;color:#e0f2fe;font-size:13px}
    .kyh-coin-total{margin:12px 0;padding:14px;border-radius:14px;background:linear-gradient(110deg,#082f49,#164e63);border:1px solid #22d3ee;display:grid;gap:4px}
    .kyh-coin-total span{font-size:13px;color:#bae6fd}.kyh-coin-total strong{font-size:30px;color:#fde047;text-shadow:0 0 14px #facc1566}.kyh-coin-total small{color:#bae6fd}
    .kyh-coin-order-line{padding:12px;border:1px solid #fbbf24;border-radius:12px;background:linear-gradient(120deg,#422006,#1e293b);color:#fef3c7;margin:10px 0}
    .kyh-relic-badge img{width:42px;height:42px;object-fit:contain;border-radius:10px;filter:drop-shadow(0 2px 5px rgba(0,0,0,.45))}
    .kyh-relic-admin-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin:12px 0}
    .kyh-relic-admin-item{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:9px;border:1px solid rgba(125,211,252,.3);border-radius:10px;background:rgba(8,47,73,.65);color:#e0f2fe;min-width:0}
    .kyh-relic-admin-item span{display:grid;gap:3px;min-width:0}.kyh-relic-admin-item b{font-size:11px}.kyh-relic-admin-item small{font-size:10px;color:#bae6fd}
    .kyh-relic-admin-item button{font-size:10px;padding:7px 8px;border:0;border-radius:8px;color:white;font-weight:800;white-space:nowrap}
    .kyh-relic-admin-on{background:linear-gradient(90deg,#059669,#10b981)}.kyh-relic-admin-off{background:linear-gradient(90deg,#b91c1c,#ef4444)}
    .kyh-relic-choice.is-sold-out{opacity:.55;filter:grayscale(.85)}.kyh-relic-sold-out{color:#fca5a5!important;font-weight:800}
    @media(max-width:420px){.kyh-relic-admin-grid{grid-template-columns:1fr}}
    .kyh-relic-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:10px;max-height:340px;overflow:auto;padding-right:3px}
    .kyh-relic-choice{display:grid;grid-template-columns:48px minmax(0,1fr) 54px;align-items:center;gap:7px;padding:8px;border:1px solid rgba(125,211,252,.35);border-radius:11px;background:linear-gradient(145deg,rgba(12,65,91,.94),rgba(8,35,62,.96));color:#e0f2fe;min-width:0}
    .kyh-relic-choice span{display:grid;gap:4px;min-width:0}.kyh-relic-choice b{font-size:11px;line-height:1.2;overflow-wrap:anywhere}.kyh-relic-choice small{font-size:10px;color:#bae6fd;white-space:nowrap}
    .kyh-relic-choice input{width:54px;min-width:0;padding:8px 3px;text-align:center;border-radius:8px;border:1px solid #38bdf8;background:#082f49;color:#fff;font-weight:800}
    .kyh-relic-stone{width:48px;height:48px;border-radius:9px;background-image:url('/relic-icons-sprite.jpg');background-size:600% 300%;background-repeat:no-repeat;border:1px solid rgba(255,255,255,.45);box-shadow:0 2px 7px rgba(0,0,0,.28)}
    @media(max-width:420px){.kyh-relic-grid{gap:6px}.kyh-relic-choice{grid-template-columns:42px minmax(0,1fr) 48px;gap:5px;padding:6px}.kyh-relic-choice b{font-size:10px}.kyh-relic-choice small{font-size:9px}.kyh-relic-choice input{width:48px;padding:7px 2px}.kyh-relic-stone{width:42px;height:42px}}
    @media(max-width:420px){.kyh-coin-rate-grid{font-size:12px}.kyh-coin-total strong{font-size:27px}}
  `);
  document.head.appendChild(style);

  const modal = make('div',{class:'kyh-modal',id:'kyhCheckout'},`
    <div class="kyh-panel">
      <h2>🛒 สั่งซื้อสินค้า</h2>
      <div id="kyhProductSummary" class="kyh-pay-info"></div>
      <form id="kyhOrderForm">
        <label>ชื่อในเกม *</label><input name="gameName" required maxlength="100" placeholder="กรอกชื่อในเกมสำหรับส่งมอบสินค้า">
        <label>เลือกวิธีชำระเงิน *</label>
        <div class="kyh-pay-choice">
          <label><input type="radio" name="paymentMethod" value="qr" checked> 📱 QR Code</label>
          <label><input type="radio" name="paymentMethod" value="wallet"> 👛 Wallet</label>
          <label><input type="radio" name="paymentMethod" value="bank"> 🏦 ธนาคาร</label>
        </div>
        <div id="kyhPaymentInfo" class="kyh-pay-info"></div>
        <label>แนบสลิปโอนเงิน *</label><input id="kyhSlip" type="file" accept="image/*" required>
        <label>หมายเหตุ</label><textarea name="note" rows="2" maxlength="500" placeholder="รายละเอียดเพิ่มเติม"></textarea>
        <div class="kyh-actions"><button class="kyh-primary" type="submit" id="kyhSubmit">ส่งคำสั่งซื้อ</button><button class="kyh-secondary" type="button" id="kyhClose">ปิด</button></div>
        <p class="kyh-muted">หลังส่งคำสั่งซื้อ แอดมินจะตรวจสอบสลิปและดำเนินการส่งมอบด้วยตนเอง</p>
      </form>
    </div>`);
  document.body.appendChild(modal);

  // KYH Coin Fisch order modal — launched directly from the homepage Coin banner.
  const coinOrderModal = make('div', { class: 'kyh-modal', id: 'kyhCoinOrderModal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'kyhCoinTitle' }, `
    <div class="kyh-panel kyh-coin-panel">
      <div class="kyh-coin-heading"><span class="kyh-coin-badge">🪙</span><div><h2 id="kyhCoinTitle">สั่งซื้อ Coin Fisch</h2><p>กรอกจำนวน C$ ที่ต้องการ ระบบคำนวณราคาให้อัตโนมัติ</p></div></div>
      <div class="kyh-coin-rate">
        <b>เรทราคา</b>
        <div class="kyh-coin-rate-grid">
          <span>1M = 1 บาท</span><span>50M = 45 บาท</span><span>100M = 90 บาท</span>
        </div>
      </div>
      <form id="kyhCoinOrderForm">
        <label>จำนวน Coin (หน่วยล้าน C$) *</label>
        <input id="kyhCoinAmountM" name="amountM" type="number" min="1" max="1000000" step="1" inputmode="numeric" placeholder="เช่น 1, 50, 100, 500" required>
        <div class="kyh-coin-total"><span>ยอดที่ต้องชำระ</span><strong id="kyhCoinPrice">฿0</strong><small id="kyhCoinBreakdown">กรอกจำนวน Coin เพื่อคำนวณราคา</small></div>
        <label>ชื่อในเกม Fisch / Roblox *</label>
        <input name="gameName" maxlength="100" required placeholder="กรอกชื่อผู้เล่นสำหรับรับ Coin">
        <label>เลือกวิธีชำระเงิน *</label>
        <div class="kyh-pay-choice">
          <label><input type="radio" name="paymentMethod" value="qr" checked> 📱 QR Code</label>
          <label><input type="radio" name="paymentMethod" value="wallet"> 👛 Wallet</label>
          <label><input type="radio" name="paymentMethod" value="bank"> 🏦 ธนาคาร</label>
        </div>
        <div id="kyhCoinPaymentInfo" class="kyh-pay-info"></div>
        <label>แนบสลิปโอนเงิน *</label><input id="kyhCoinSlip" type="file" accept="image/*" required>
        <label>หมายเหตุ (ไม่บังคับ)</label><textarea name="note" rows="2" maxlength="500" placeholder="รายละเอียดเพิ่มเติม"></textarea>
        <div class="kyh-actions"><button class="kyh-primary" type="submit" id="kyhCoinSubmit">ยืนยันสั่งซื้อ Coin</button><button class="kyh-secondary" type="button" id="kyhCoinClose">ปิด</button></div>
        <p class="kyh-muted">หลังส่งคำสั่งซื้อ แอดมินจะตรวจสอบสลิปและยืนยันยอดก่อนส่ง Coin ให้ในเกม</p>
      </form>
    </div>`);
  document.body.appendChild(coinOrderModal);


  // Relic Fisch order modal — customer can select multiple relics and enter quantities.
  const relicPriceList = [
    ['Enchant Relic', 0.5], ['Exalted Relic', 2], ['Cosmic Relic', 2], ['Twisted Relic', 6],
    ['Invincible Relic', 10], ['Song of the Deep', 9], ['Hex Relic', 6], ['Sovereign Relic', 8],
    ['Crested Relic', 8], ['Empyrean Relic', 25], ['Santa Relic', 40], ['Beach Relic', 10],
    ['Tropical Relic', 15], ['Paradise Relic', 13], ['Admin Relic', 20], ['Frightful Relic', 50],
    ['Chaotic Relic', 7], ['Abyssal Relic', 6]
  ];
  const relicOrderModal = make('div', { class: 'kyh-modal', id: 'kyhRelicOrderModal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'kyhRelicTitle' }, `
    <div class="kyh-panel kyh-coin-panel kyh-relic-panel">
      <div class="kyh-coin-heading"><span class="kyh-coin-badge kyh-relic-badge"><img src="/relic-icon.png" alt="Relic stone"></span><div><h2 id="kyhRelicTitle">สั่งซื้อ Relic Fisch</h2><p>เลือก Relic ที่ต้องการและใส่จำนวนได้เอง</p></div></div>
      <div class="kyh-coin-rate"><b>เลือกรายการและจำนวน</b><div class="kyh-relic-grid">
        ${relicPriceList.map(([name, price], index) => `<label class="kyh-relic-choice"><span class="kyh-relic-stone" role="img" aria-label="รูป ${escapeHtml(name)}" style="background-position:${(index % 6) * 20}% ${Math.floor(index / 6) * 50}%"></span><span><b>${escapeHtml(name)}</b><small>${price.toLocaleString('th-TH')} บาท / ชิ้น</small></span><input type="number" min="0" max="10000" step="1" inputmode="numeric" value="0" data-relic-name="${escapeHtml(name)}" aria-label="จำนวน ${escapeHtml(name)}"></label>`).join('')}
      </div></div>
      <div class="kyh-coin-total"><span>ยอดที่ต้องชำระ</span><strong id="kyhRelicPrice">฿0</strong><small id="kyhRelicBreakdown">ใส่จำนวน Relic อย่างน้อย 1 รายการ</small></div>
      <form id="kyhRelicOrderForm">
        <label>ชื่อในเกม Fisch / Roblox *</label><input name="gameName" maxlength="100" required placeholder="กรอกชื่อผู้เล่นสำหรับรับ Relic">
        <label>เลือกวิธีชำระเงิน *</label>
        <div class="kyh-pay-choice"><label><input type="radio" name="paymentMethod" value="qr" checked> 📱 QR Code</label><label><input type="radio" name="paymentMethod" value="wallet"> 👛 Wallet</label><label><input type="radio" name="paymentMethod" value="bank"> 🏦 ธนาคาร</label></div>
        <div id="kyhRelicPaymentInfo" class="kyh-pay-info"></div>
        <label>แนบสลิปโอนเงิน *</label><input id="kyhRelicSlip" type="file" accept="image/*" required>
        <label>หมายเหตุ (ไม่บังคับ)</label><textarea name="note" rows="2" maxlength="500" placeholder="รายละเอียดเพิ่มเติม"></textarea>
        <div class="kyh-actions"><button class="kyh-primary" type="submit" id="kyhRelicSubmit">ยืนยันสั่งซื้อ Relic</button><button class="kyh-secondary" type="button" id="kyhRelicClose">ปิด</button></div>
        <p class="kyh-muted">หลังส่งคำสั่งซื้อ แอดมินจะตรวจสอบสลิปและยืนยันยอดก่อนส่ง Relic ให้ในเกม</p>
      </form>
    </div>`);
  document.body.appendChild(relicOrderModal);
  const relicPriceByName = Object.fromEntries(relicPriceList);
  let relicAvailability = Object.fromEntries(relicPriceList.map(([name]) => [name, true]));
  const relicInputs = [...relicOrderModal.querySelectorAll('[data-relic-name]')];
  function renderRelicAvailabilityAdmin() {
    const box = document.getElementById('kyhRelicAvailabilityControls');
    if (!box) return;
    box.innerHTML = relicPriceList.map(([name, price]) => {
      const available = relicAvailability[name] !== false;
      return `<div class="kyh-relic-admin-item"><span><b>${escapeHtml(name)}</b><small>${price.toLocaleString('th-TH')} บาท/ชิ้น</small></span><button type="button" class="${available?'kyh-relic-admin-on':'kyh-relic-admin-off'}" data-relic-toggle="${escapeHtml(name)}">${available?'🟢 เปิดขาย':'🔴 ปิดขาย'}</button></div>`;
    }).join('');
  }
  async function loadRelicAvailability() {
    try {
      const response = await fetch('/api/relic-availability', { cache: 'no-store' });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'โหลดสถานะ Relic ไม่สำเร็จ');
      relicAvailability = Object.fromEntries(relicPriceList.map(([name]) => [name, result.availability?.[name] !== false]));
      renderRelicAvailabilityAdmin();
      updateRelicAvailabilityCustomer();
    } catch (error) { console.warn(error); }
  }
  async function saveRelicAvailability(name, isAvailable, button) {
    if (!isAdmin) return;
    button.disabled = true;
    const feedback = document.getElementById('kyhRelicAvailabilityFeedback');
    if (feedback) feedback.textContent = 'กำลังบันทึกสถานะ...';
    try {
      const response = await fetch('/api/relic-availability', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: sessionStorage.getItem('queue_admin_pass') || '', name, isAvailable }) });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'บันทึกสถานะไม่สำเร็จ');
      relicAvailability = Object.fromEntries(relicPriceList.map(([itemName]) => [itemName, result.availability?.[itemName] !== false]));
      renderRelicAvailabilityAdmin();
      updateRelicAvailabilityCustomer();
      if (feedback) feedback.textContent = `${name}: ${isAvailable ? 'เปิดขายแล้ว' : 'ปิดขายแล้ว'}`;
    } catch (error) {
      if (feedback) feedback.textContent = error.message;
      alert(error.message);
      renderRelicAvailabilityAdmin();
    }
  }
  // The admin panel is created later in this script. Bind its controls only
  // after settingsBox has been inserted into the document (see below).

  function getRelicSelection() {
    return relicInputs.map(input => ({ name: input.dataset.relicName, quantity: Number(input.value) || 0 })).filter(item => Number.isSafeInteger(item.quantity) && item.quantity > 0);
  }
  function updateRelicAvailabilityCustomer() {
    relicInputs.forEach(input => {
      const available = relicAvailability[input.dataset.relicName] !== false;
      const card = input.closest('.kyh-relic-choice');
      input.disabled = !available;
      if (!available) input.value = '0';
      if (card) {
        card.classList.toggle('is-sold-out', !available);
        let badge = card.querySelector('.kyh-relic-sold-out');
        if (!available && !badge) {
          badge = document.createElement('small');
          badge.className = 'kyh-relic-sold-out';
          badge.textContent = 'หมดชั่วคราว';
          card.querySelector('span:nth-of-type(2)')?.appendChild(badge);
        } else if (available && badge) badge.remove();
      }
    });
    updateRelicPrice();
  }
  function updateRelicPrice() {
    const selected = getRelicSelection();
    const total = selected.reduce((sum, item) => sum + relicPriceByName[item.name] * item.quantity, 0);
    document.getElementById('kyhRelicPrice').textContent = money(total);
    document.getElementById('kyhRelicBreakdown').textContent = selected.length ? selected.map(item => `${item.name} × ${item.quantity}`).join(' · ') : 'ใส่จำนวน Relic อย่างน้อย 1 รายการ';
    document.getElementById('kyhRelicSubmit').disabled = !currentStoreStatus.isOpen || !selected.length;
  }
  function updateRelicPaymentInfo() {
    const method = relicOrderModal.querySelector('[name="paymentMethod"]:checked')?.value || 'qr';
    const box = document.getElementById('kyhRelicPaymentInfo');
    if (method === 'qr') box.innerHTML = `<b>ชำระด้วย QR PromptPay</b>${paymentConfig.qrImageUrl ? `<img class="kyh-qr" src="${escapeHtml(paymentConfig.qrImageUrl)}" alt="QR สำหรับชำระเงิน">` : '<p class="kyh-muted">ร้านค้ายังไม่ได้ตั้งค่ารูป QR กรุณาติดต่อแอดมิน</p>'}${paymentConfig.instructions ? `<p>${escapeHtml(paymentConfig.instructions)}</p>` : ''}`;
    else if (method === 'wallet') box.innerHTML = `<b>ชำระผ่าน Wallet</b><p>เบอร์ Wallet: <b>${escapeHtml(paymentConfig.walletNumber || 'ยังไม่ได้ตั้งค่า')}</b></p><p>ชื่อบัญชี: ${escapeHtml(paymentConfig.walletName || 'ยังไม่ได้ตั้งค่า')}</p>${paymentConfig.instructions ? `<p>${escapeHtml(paymentConfig.instructions)}</p>` : ''}`;
    else box.innerHTML = `<b>โอนผ่านบัญชีธนาคาร</b><p>ธนาคาร: ${escapeHtml(paymentConfig.bankName || 'ยังไม่ได้ตั้งค่า')}</p><p>ชื่อบัญชี: ${escapeHtml(paymentConfig.accountName || 'ยังไม่ได้ตั้งค่า')}</p><p>เลขบัญชี: <b>${escapeHtml(paymentConfig.accountNumber || 'ยังไม่ได้ตั้งค่า')}</b></p>${paymentConfig.instructions ? `<p>${escapeHtml(paymentConfig.instructions)}</p>` : ''}`;
  }
  function openRelicOrderModal() {
    if (!currentStoreStatus.isOpen) { showToast(currentStoreStatus.message || '🔒 ร้านปิดรับคำสั่งซื้อชั่วคราว'); return; }
    relicOrderModal.querySelector('form').reset();
    relicInputs.forEach(input => { input.value = '0'; });
    loadRelicAvailability().then(() => updateRelicAvailabilityCustomer()); updateRelicPrice(); updateRelicPaymentInfo(); relicOrderModal.classList.add('open');
  }
  relicInputs.forEach(input => input.addEventListener('input', updateRelicPrice));
  relicOrderModal.querySelectorAll('[name="paymentMethod"]').forEach(input => input.addEventListener('change', updateRelicPaymentInfo));
  document.addEventListener('click', event => {
    const banner = event.target.closest('[data-open-relic-order]');
    if (!banner) return;
    event.preventDefault();
    if (!currentStoreStatus.isOpen) { showToast(currentStoreStatus.message || '🔒 ร้านปิดรับคำสั่งซื้อชั่วคราว'); return; }
    openRelicOrderModal();
  });
  document.getElementById('kyhRelicClose').addEventListener('click', () => relicOrderModal.classList.remove('open'));
  relicOrderModal.addEventListener('click', event => { if (event.target === relicOrderModal) relicOrderModal.classList.remove('open'); });
  document.getElementById('kyhRelicOrderForm').addEventListener('submit', async event => {
    event.preventDefault();
    if (!currentStoreStatus.isOpen) { alert(currentStoreStatus.message || 'ร้านปิดรับคำสั่งซื้อชั่วคราว'); return; }
    const form = event.currentTarget, submit = document.getElementById('kyhRelicSubmit'), file = document.getElementById('kyhRelicSlip').files[0];
    const selected = getRelicSelection();
    if (!selected.length) { alert('กรุณาเลือก Relic และใส่จำนวนอย่างน้อย 1 ชิ้น'); return; }
    if (selected.some(item => relicAvailability[item.name] === false)) { alert('มี Relic ที่ปิดขายหรือสินค้าหมดอยู่ กรุณาตรวจสอบรายการอีกครั้ง'); return; }
    if (selected.some(item => item.quantity > 10000)) { alert('จำนวนต่อ Relic ต้องไม่เกิน 10,000 ชิ้น'); return; }
    if (!file) { alert('กรุณาแนบสลิปโอนเงิน'); return; }
    const fd = new FormData(form);
    submit.disabled = true; submit.textContent = 'กำลังส่งคำสั่งซื้อ...';
    try {
      const slipUrl = await uploadToCloudinary(file);
      const response = await fetch('/api/relic-orders', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items: selected, gameName: fd.get('gameName'), paymentMethod: fd.get('paymentMethod'), slipUrl, note: fd.get('note'), chatId: window.KYH_CHAT_ID || '' }) });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'ส่งคำสั่งซื้อ Relic ไม่สำเร็จ');
      relicOrderModal.classList.remove('open'); form.reset(); relicInputs.forEach(input => { input.value = '0'; }); updateRelicPrice();
      alert(`ส่งคำสั่งซื้อ Relic สำเร็จ\nเลขที่คำสั่งซื้อ: ${result.order.orderNo}\n${selected.map(item => `${item.name} × ${item.quantity}`).join('\n')}\nยอดชำระ: ${money(result.order.total)}\nสถานะ: รอแอดมินตรวจสอบสลิป`);
      if (isAdmin) loadOrders();
    } catch (error) { alert('เกิดข้อผิดพลาด: ' + error.message); }
    finally { submit.disabled = false; submit.textContent = 'ยืนยันสั่งซื้อ Relic'; updateRelicPrice(); }
  });

  const cartModal = make('div',{class:'kyh-modal',id:'kyhCart'},`<div class="kyh-panel"><h2>🛒 ตะกร้าสินค้าของคุณ</h2><div id="kyhCartItems"></div><div id="kyhCartTotal" class="kyh-cart-total"></div><div class="kyh-actions"><button class="kyh-primary" id="kyhCartCheckout" type="button">ดำเนินการชำระเงิน</button><button class="kyh-secondary" id="kyhCartClear" type="button">ล้างตะกร้า</button><button class="kyh-secondary" id="kyhCartClose" type="button">ปิด</button></div></div>`);
  document.body.appendChild(cartModal);
  const cartButton=make('button',{type:'button',class:'kyh-cart-fab',id:'kyhCartButton'},'🛒 ตะกร้า (0)');
  const productHeader=document.querySelector('.product-section .product-header');
  if(productHeader) productHeader.appendChild(cartButton); else { const productSectionFallback=document.querySelector('.product-section'); if(productSectionFallback) productSectionFallback.prepend(cartButton); else document.body.appendChild(cartButton); }
  function productById(id){ return products.find(p=>String(p.id)===String(id)); }
  function cartCount(){ return cart.reduce((n,x)=>n+Number(x.quantity||0),0); }
  function updateCartButton(){ cartButton.textContent=currentStoreStatus.isOpen?`🛒 ตะกร้า (${cartCount()})`:'🔒 ร้านปิดรับออเดอร์'; cartButton.disabled=!currentStoreStatus.isOpen; }
  function addToCart(id){ if(!currentStoreStatus.isOpen){showToast(currentStoreStatus.message||'🔒 ร้านปิดรับคำสั่งซื้อชั่วคราว');return;} const p=productById(id); if(!p)return; const stock=Math.max(0,Number(p.stock)||0); const row=cart.find(x=>String(x.productId)===String(id)); const next=(row?Number(row.quantity)||0:0)+1; if(stock<1){showToast('สินค้าหมดสต๊อกแล้ว');return;} if(next>stock){showToast(`สินค้าเหลือเพียง ${stock} ชิ้น`);return;} if(next>20){showToast('เลือกได้ไม่เกิน 20 ชิ้นต่อสินค้า');return;} if(row)row.quantity=next; else cart.push({productId:id,quantity:1}); saveCart(); showToast('เพิ่มสินค้าลงตะกร้าแล้ว'); }
  function renderCart(){
    const host=document.getElementById('kyhCartItems');
    cart=cart.filter(x=>productById(x.productId));
    if(!cart.length){host.innerHTML='<p class="kyh-muted">ยังไม่มีสินค้าในตะกร้า</p>';document.getElementById('kyhCartTotal').textContent='';document.getElementById('kyhCartCheckout').disabled=true;saveCart();return;}
    host.innerHTML=cart.map(row=>{const p=productById(row.productId);const price=Number(String(p.price||'').replace(/[^0-9.]/g,''))||0;const line=price*row.quantity;return `<div class="kyh-cart-row"><img class="kyh-cart-thumb" src="${escapeHtml(optimizeCloudinaryDisplayUrl(p.image))}" alt="${escapeHtml(p.name)}" loading="lazy"><div class="kyh-cart-info"><div class="kyh-cart-name">${escapeHtml(p.name)}</div><div class="kyh-muted">${escapeHtml(p.price)} × ${row.quantity} = ${money(line)}</div><div class="kyh-muted">คงเหลือ ${Number(p.stock||0)}</div><div class="kyh-cart-controls"><button type="button" data-cart-dec="${escapeHtml(row.productId)}" ${currentStoreStatus.isOpen?"":"disabled"}>−</button><b>${row.quantity}</b><button type="button" data-cart-inc="${escapeHtml(row.productId)}" ${currentStoreStatus.isOpen?"":"disabled"}>+</button><button type="button" data-cart-remove="${escapeHtml(row.productId)}" ${currentStoreStatus.isOpen?"":"disabled"}>ลบ</button></div></div></div>`;}).join('');
    const totals=calculateCartTotals();
    document.getElementById('kyhCartTotal').innerHTML=`<div class="kyh-discount-summary"><div><span>ยอดรวม</span><b>${money(totals.subtotal)}</b></div><div class="kyh-discount-line"><span>ส่วนลด ${totals.qualifies?'5%':'5% (เมื่อเลือกสินค้า 2 รายการ)'}</span><b>-${money(totals.discount)}</b></div><div class="kyh-discount-grand"><span>ยอดชำระสุทธิ</span><strong>${money(totals.total)}</strong></div></div>`;
    document.getElementById('kyhCartCheckout').disabled=!currentStoreStatus.isOpen;
  }
  cartButton.onclick=()=>{renderCart();cartModal.classList.add('open')};
  document.getElementById('kyhCartClose').onclick=()=>cartModal.classList.remove('open');
  cartModal.addEventListener('click',e=>{if(e.target===cartModal)cartModal.classList.remove('open')});
  document.getElementById('kyhCartItems').addEventListener('click',e=>{const id=e.target.dataset.cartInc||e.target.dataset.cartDec||e.target.dataset.cartRemove;if(!id)return;const row=cart.find(x=>String(x.productId)===String(id));if(!row)return;if(e.target.dataset.cartInc){const p=productById(id);const stock=Math.max(0,Number(p&&p.stock)||0);if(row.quantity>=stock){showToast(stock<1?'สินค้าหมดสต๊อกแล้ว':`สินค้าเหลือเพียง ${stock} ชิ้น`);return;}if(row.quantity>=20){showToast('เลือกได้ไม่เกิน 20 ชิ้นต่อสินค้า');return;}row.quantity++;}if(e.target.dataset.cartDec)row.quantity-=1;if(e.target.dataset.cartRemove||row.quantity<1)cart=cart.filter(x=>String(x.productId)!==String(id));saveCart();renderCart();});
  document.getElementById('kyhCartClear').onclick=()=>{if(confirm('ล้างสินค้าทั้งหมดในตะกร้า?')){cart=[];saveCart();renderCart();}};
  document.getElementById('kyhCartCheckout').onclick=()=>{if(!cart.length)return;cartModal.classList.remove('open');openCheckout();};

  const settingsBox = make('section',{class:'kyh-admin-box admin-only',id:'kyhAdminPanel'},`
    <h2>🏪 จัดการสถานะร้านค้า</h2>
    <div class="kyh-store-status-controls">
      <p class="kyh-muted">เลือกเปิดหรือปิดร้านด้วยตนเอง ไม่ต้องกำหนดเวลา ระบบจะแสดงผลให้ลูกค้าทันที</p>
      <div class="kyh-store-status-actions">
        <button type="button" class="kyh-primary" id="kyhStoreOpenBtn">🟢 เปิดร้าน</button>
        <button type="button" class="kyh-secondary" id="kyhStoreCloseBtn">🔴 ปิดร้าน</button>
      </div>
      <label for="kyhStoreStatusMessage">ข้อความแจ้งลูกค้า (ไม่บังคับ)</label>
      <input id="kyhStoreStatusMessage" type="text" maxlength="180" placeholder="เช่น วันนี้เปิดช้า / พักร้านชั่วคราว">
      <button type="button" class="kyh-primary" id="kyhSaveStoreMessage">บันทึกข้อความ</button>
      <small id="kyhStoreStatusFeedback" class="kyh-muted" aria-live="polite"></small>
    </div>
    <hr>
    <h2>💎 จัดการสถานะ Relic</h2>
    <p class="kyh-muted">เปิด/ปิดรับสั่งซื้อ Relic แยกแต่ละชนิดได้ เมื่อปิด ลูกค้าจะเห็นว่าสินค้าหมดและสั่งรายการนั้นไม่ได้</p>
    <div id="kyhRelicAvailabilityControls" class="kyh-relic-admin-grid"><p class="kyh-muted">กำลังโหลดสถานะ Relic...</p></div>
    <small id="kyhRelicAvailabilityFeedback" class="kyh-muted" aria-live="polite"></small>
    <hr>
    <section class="kyh-promo-admin-section" id="kyhPromoAdminSection">
      <h2>🖼️ จัดการแบนเนอร์โปรโมชั่น 3 ช่อง</h2>
      <p class="kyh-muted">เลือกรูปจากมือถือได้แต่ละช่อง ระบบจะย่อและบีบอัดเป็น WebP พร้อมจัดให้อยู่ในกรอบอัตโนมัติ</p>
      <div class="kyh-promo-admin-grid">
        <div class="kyh-promo-admin-card"><b>ช่องที่ 1</b><img id="kyhPromoPreview1" alt="ตัวอย่างโปรโมชั่นช่องที่ 1"><label class="kyh-promo-upload-btn" for="kyhPromoUpload1">📤 อัปโหลดรูป</label><input id="kyhPromoUpload1" type="file" accept="image/*"><button type="button" class="kyh-promo-delete-btn" data-promo-clear="0">🗑️ ลบรูป</button></div>
        <div class="kyh-promo-admin-card"><b>ช่องที่ 2</b><img id="kyhPromoPreview2" alt="ตัวอย่างโปรโมชั่นช่องที่ 2"><label class="kyh-promo-upload-btn" for="kyhPromoUpload2">📤 อัปโหลดรูป</label><input id="kyhPromoUpload2" type="file" accept="image/*"><button type="button" class="kyh-promo-delete-btn" data-promo-clear="1">🗑️ ลบรูป</button></div>
        <div class="kyh-promo-admin-card"><b>ช่องที่ 3</b><img id="kyhPromoPreview3" alt="ตัวอย่างโปรโมชั่นช่องที่ 3"><label class="kyh-promo-upload-btn" for="kyhPromoUpload3">📤 อัปโหลดรูป</label><input id="kyhPromoUpload3" type="file" accept="image/*"><button type="button" class="kyh-promo-delete-btn" data-promo-clear="2">🗑️ ลบรูป</button></div>
      </div>
      <small id="kyhPromoFeedback" class="kyh-muted" aria-live="polite">อัปโหลดหรือลบรูปแล้วระบบจะบันทึกให้อัตโนมัติ</small>
    </section>
    <hr>
    <section class="kyh-payment-admin-section" id="kyhPaymentAdminSection">
      <div class="kyh-payment-admin-heading">
        <span class="kyh-payment-admin-icon" aria-hidden="true">📦</span>
        <div><h2>จัดการคำสั่งซื้อและการชำระเงิน</h2>
          <p>ระบบตรวจสอบสลิปอัตโนมัติด้วย CheckSlips โดยต้องตั้งค่า CHECKSLIPS_TENANT_ID และ CHECKSLIPS_API_KEY ใน Environment ร้านใน CheckSlips ก่อนใช้งาน หากยังไม่ได้ตั้งค่า แอดมินยังตรวจสอบยอดเงินจริงและยืนยันด้วยตนเองได้</p>
        </div>
      </div>
    <details><summary style="cursor:pointer;color:#7dd3fc;font-weight:700">ตั้งค่า QR และบัญชีธนาคาร</summary>
      <form id="kyhSettingsForm">
        <label>รูป QR PromptPay</label><input id="kyhQrUpload" type="file" accept="image/*"><input name="qrImageUrl" type="url" placeholder="URL รูป QR (ระบบเติมให้อัตโนมัติเมื่ออัปโหลด)">
        <label>เบอร์ Wallet</label><input name="walletNumber" placeholder="เบอร์วอลเล็ต">
        <label>ชื่อบัญชี Wallet</label><input name="walletName" placeholder="ชื่อบัญชีวอลเล็ต">
        <label>ธนาคาร</label><input name="bankName" placeholder="เช่น กสิกรไทย">
        <label>ชื่อบัญชี</label><input name="accountName">
        <label>เลขบัญชี</label><input name="accountNumber">
        <label>คำแนะนำการชำระเงิน</label><textarea name="instructions" rows="2"></textarea>
        <button class="kyh-primary" type="submit">บันทึกช่องทางชำระเงิน</button>
      </form>
    </details>
      <div class="kyh-refresh-orders-wrap"><button class="kyh-refresh-orders-btn" id="kyhRefreshOrders" type="button"><span class="kyh-refresh-orders-icon" aria-hidden="true">↻</span><span>รีเฟรชคำสั่งซื้อ</span></button><span class="kyh-refresh-orders-hint">กดเพื่อโหลดรายการล่าสุด</span></div>
      <div id="kyhOrders"><p class="kyh-muted">เข้าสู่ระบบแอดมินเพื่อดูคำสั่งซื้อ</p></div>
    </section>
  `);
  const productSection = document.querySelector('.product-section');
  // Keep admin order/payment tools and the customer inbox ABOVE the product categories.
  // settingsBox contains the inbox too, so moving this one section moves both together.
  if (productSection && productSection.parentNode) {
    productSection.parentNode.insertBefore(settingsBox, productSection);
  } else {
    document.body.appendChild(settingsBox);
  }

  // Admin-managed vertical promotion banners: each slot is saved immediately after upload/delete.
  const promoBannerState = ['', '', ''];
  const promoGallery = document.getElementById('kyhPromoGallery');
  const promoAdminStyle = document.createElement('style');
  promoAdminStyle.textContent = `
    .kyh-promo-admin-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin:12px 0}
    .kyh-promo-admin-card{min-width:0;padding:10px;border:1px solid rgba(125,211,252,.42);border-radius:14px;background:linear-gradient(160deg,rgba(10,58,86,.9),rgba(7,31,55,.94));display:flex;flex-direction:column;gap:9px;box-shadow:0 5px 14px rgba(0,0,0,.16)}
    .kyh-promo-admin-card b{color:#e8f8ff;font-size:14px}
    .kyh-promo-admin-card img{display:block;width:100%;aspect-ratio:3/4;object-fit:contain;background:rgba(0,0,0,.2);border:1px solid rgba(125,211,252,.2);border-radius:9px}
    .kyh-promo-admin-card input{position:absolute;width:1px;height:1px;opacity:0;pointer-events:none}
    .kyh-promo-upload-btn,.kyh-promo-delete-btn{display:flex;align-items:center;justify-content:center;gap:5px;width:100%;min-height:40px;padding:8px 5px;border:1px solid transparent;border-radius:10px;font-weight:800;font-size:12px;text-align:center;cursor:pointer;box-sizing:border-box;transition:filter .15s,transform .15s}
    .kyh-promo-upload-btn{color:#fff;background:linear-gradient(135deg,#0ea5e9,#0877bd);border-color:rgba(125,211,252,.5);box-shadow:0 3px 9px rgba(2,132,199,.24)}
    .kyh-promo-delete-btn{color:#fff;background:linear-gradient(135deg,#ef4444,#b91c1c);border-color:rgba(252,165,165,.45);box-shadow:0 3px 9px rgba(185,28,28,.2)}
    .kyh-promo-upload-btn:active,.kyh-promo-delete-btn:active{transform:scale(.98);filter:brightness(1.08)}
    .kyh-promo-upload-btn:focus-within,.kyh-promo-delete-btn:focus-visible{outline:2px solid #bae6fd;outline-offset:2px}
    @media(max-width:600px){.kyh-promo-admin-grid{grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}.kyh-promo-admin-card{padding:6px;gap:7px;border-radius:11px}.kyh-promo-admin-card b{font-size:12px}.kyh-promo-admin-card img{aspect-ratio:3/4}.kyh-promo-upload-btn,.kyh-promo-delete-btn{font-size:10px;min-height:38px;padding:6px 2px}}
  `;
  document.head.appendChild(promoAdminStyle);

  function renderPromoBanners() {
    if (!promoGallery) return;
    promoGallery.querySelectorAll('.kyh-promo-slot').forEach((slot, index) => {
      const url = promoBannerState[index];
      const img = slot.querySelector('img');
      if (url) { img.src = optimizeCloudinaryDisplayUrl(url); slot.classList.remove('is-empty'); }
      else { img.removeAttribute('src'); slot.classList.add('is-empty'); }
    });
  }
  async function savePromoBannerState() {
    const response = await fetch('/api/promo-banners',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({password:sessionStorage.getItem('queue_admin_pass')||'',banners:promoBannerState})});
    const data = await response.json().catch(()=>({}));
    if (!response.ok || !data.success) throw new Error(data.error || 'บันทึกแบนเนอร์ไม่สำเร็จ');
    renderPromoBanners();
  }
  async function loadPromoBanners() {
    try {
      const response = await fetch('/api/promo-banners', { cache: 'no-store' }); const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'โหลดแบนเนอร์ไม่สำเร็จ');
      [0,1,2].forEach(i => { promoBannerState[i] = String((data.banners || [])[i] || ''); const preview = document.getElementById(`kyhPromoPreview${i+1}`); if (preview) { if (promoBannerState[i]) preview.src = optimizeCloudinaryDisplayUrl(promoBannerState[i]); else preview.removeAttribute('src'); } });
      renderPromoBanners();
    } catch (error) { console.warn('โหลดแบนเนอร์โปรโมชั่นไม่สำเร็จ:', error); }
  }
  function resizePromoImage(file) {
    return new Promise((resolve, reject) => {
      if (!file || !file.type.startsWith('image/')) return reject(new Error('กรุณาเลือกไฟล์รูปภาพ'));
      const reader = new FileReader(); reader.onerror = () => reject(new Error('อ่านรูปภาพไม่สำเร็จ'));
      reader.onload = event => { const img = new Image(); img.onerror = () => reject(new Error('เปิดรูปภาพไม่สำเร็จ'));
        img.onload = () => { const canvas = document.createElement('canvas'); canvas.width = 900; canvas.height = 1200; const ctx = canvas.getContext('2d'); if (!ctx) return reject(new Error('เบราว์เซอร์ไม่รองรับการแปลงรูป'));
          ctx.fillStyle = '#082f49'; ctx.fillRect(0,0,900,1200); const scale = Math.min(900/img.width,1200/img.height); const w = Math.round(img.width*scale), h = Math.round(img.height*scale); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high'; ctx.drawImage(img,Math.round((900-w)/2),Math.round((1200-h)/2),w,h);
          canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('บีบอัดรูปภาพไม่สำเร็จ')), 'image/webp', .86);
        }; img.src = event.target.result;
      }; reader.readAsDataURL(file);
    });
  }
  async function uploadPromoImage(file) {
    const blob = await resizePromoImage(file); const form = new FormData(); form.append('file',blob,'promotion.webp'); form.append('upload_preset',CLOUDINARY_UPLOAD_PRESET);
    const response = await fetch(`https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/image/upload`,{method:'POST',body:form}); const data = await response.json().catch(()=>({}));
    if (!response.ok || !data.secure_url) throw new Error(data.error?.message || 'อัปโหลดรูปโปรโมชั่นไม่สำเร็จ'); return data.secure_url.replace('/upload/','/upload/f_auto,q_auto/');
  }
  [0,1,2].forEach(index => {
    const input = document.getElementById(`kyhPromoUpload${index+1}`); if (!input) return;
    input.addEventListener('change', async event => {
      const file = event.target.files && event.target.files[0]; if (!file) return;
      const feedback = document.getElementById('kyhPromoFeedback'); const preview = document.getElementById(`kyhPromoPreview${index+1}`); const previous = promoBannerState[index];
      feedback.textContent = `กำลังย่อและอัปโหลดรูปช่องที่ ${index+1}...`; input.disabled = true;
      try { const uploadedUrl = await uploadPromoImage(file); promoBannerState[index] = uploadedUrl; await savePromoBannerState(); if (preview) preview.src = optimizeCloudinaryDisplayUrl(uploadedUrl); feedback.textContent = `บันทึกรูปช่องที่ ${index+1} เรียบร้อยแล้ว`; showToast(`อัปโหลดโปรโมชั่นช่องที่ ${index+1} แล้ว`); }
      catch(error) { promoBannerState[index] = previous; renderPromoBanners(); if (preview) { if (previous) preview.src = optimizeCloudinaryDisplayUrl(previous); else preview.removeAttribute('src'); } alert(error.message); feedback.textContent = 'อัปโหลดหรือบันทึกไม่สำเร็จ'; }
      finally { input.disabled = false; input.value = ''; }
    });
  });
  document.getElementById('kyhPromoAdminSection').addEventListener('click', async event => {
    const clear = event.target.closest('[data-promo-clear]'); if (!clear) return;
    const index = Number(clear.dataset.promoClear); if (!isAdmin) return;
    if (!promoBannerState[index]) { document.getElementById('kyhPromoFeedback').textContent = `ช่องที่ ${index+1} ยังไม่มีรูป`; return; }
    if (!confirm(`ต้องการลบรูปโปรโมชั่นช่องที่ ${index+1} ใช่หรือไม่?`)) return;
    const feedback = document.getElementById('kyhPromoFeedback'); const previous = promoBannerState[index]; clear.disabled = true; feedback.textContent = `กำลังลบรูปช่องที่ ${index+1}...`;
    try { promoBannerState[index] = ''; await savePromoBannerState(); const preview = document.getElementById(`kyhPromoPreview${index+1}`); if (preview) preview.removeAttribute('src'); const input = document.getElementById(`kyhPromoUpload${index+1}`); if (input) input.value = ''; feedback.textContent = `ลบรูปช่องที่ ${index+1} เรียบร้อยแล้ว`; showToast(`ลบรูปโปรโมชั่นช่องที่ ${index+1} แล้ว`); }
    catch(error) { promoBannerState[index] = previous; renderPromoBanners(); const preview = document.getElementById(`kyhPromoPreview${index+1}`); if (preview) preview.src = optimizeCloudinaryDisplayUrl(previous); alert(error.message); feedback.textContent = 'ลบรูปไม่สำเร็จ'; }
    finally { clear.disabled = false; }
  });
  loadPromoBanners();

  // The Relic controls live inside settingsBox, so initialize them only after
  // the panel exists. Delegation also keeps the buttons working after rerender.
  const relicAvailabilityControls = document.getElementById('kyhRelicAvailabilityControls');
  if (relicAvailabilityControls) {
    relicAvailabilityControls.addEventListener('click', event => {
      const button = event.target.closest('[data-relic-toggle]');
      if (!button || !relicAvailabilityControls.contains(button)) return;
      const name = button.dataset.relicToggle;
      saveRelicAvailability(name, relicAvailability[name] === false, button);
    });
    loadRelicAvailability();
  }

  async function saveStoreStatus(isOpen, message) {
    if (!isAdmin) return;
    const feedback = document.getElementById('kyhStoreStatusFeedback');
    const buttons = ['kyhStoreOpenBtn','kyhStoreCloseBtn','kyhSaveStoreMessage'].map(id => document.getElementById(id));
    buttons.forEach(button => { if (button) button.disabled = true; });
    if (feedback) feedback.textContent = 'กำลังบันทึก...';
    try {
      const response = await fetch('/api/store-status', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: sessionStorage.getItem('queue_admin_pass') || '', isOpen, message: String(message || '').trim() }) });
      const raw = await response.text();
      let result; try { result = JSON.parse(raw); } catch (_) { throw new Error(`เซิร์ฟเวอร์ตอบกลับไม่ใช่ JSON (HTTP ${response.status}) กรุณาตรวจสอบว่า Deploy server.js เวอร์ชันล่าสุดแล้ว`); }
      if (!response.ok) throw new Error(result.error || 'บันทึกสถานะไม่สำเร็จ');
      renderStoreStatus(result.storeStatus);
      const input = document.getElementById('kyhStoreStatusMessage'); if (input) input.value = result.storeStatus.message || '';
      if (feedback) feedback.textContent = 'บันทึกสถานะร้านค้าแล้ว';
      showToast(isOpen ? '🟢 เปิดร้านแล้ว' : '🔴 ปิดร้านแล้ว');
    } catch (error) { if (feedback) feedback.textContent = error.message; alert(error.message); }
    finally { buttons.forEach(button => { if (button) button.disabled = false; }); }
  }
  document.getElementById('kyhStoreOpenBtn').addEventListener('click', () => saveStoreStatus(true, document.getElementById('kyhStoreStatusMessage').value));
  document.getElementById('kyhStoreCloseBtn').addEventListener('click', () => saveStoreStatus(false, document.getElementById('kyhStoreStatusMessage').value));
  document.getElementById('kyhSaveStoreMessage').addEventListener('click', () => saveStoreStatus(currentStoreStatus.isOpen, document.getElementById('kyhStoreStatusMessage').value));
  async function loadStoreStatus() {
    try {
      const response = await fetch('/api/store-status', { cache: 'no-store' });
      const raw = await response.text();
      let status; try { status = JSON.parse(raw); } catch (_) { throw new Error(`โหลดสถานะร้านค้าไม่ได้: เซิร์ฟเวอร์ตอบ HTML แทน JSON (HTTP ${response.status})`); }
      if (!response.ok) throw new Error(status.error || 'โหลดสถานะร้านค้าไม่สำเร็จ');
      renderStoreStatus(status);
      const input = document.getElementById('kyhStoreStatusMessage'); if (input) input.value = status.message || '';
    } catch (error) { console.warn(error); }
  }

  async function loadPaymentSettings(){
    try { const r=await fetch('/api/payment-settings'); paymentConfig=await r.json(); }
    catch(e){ paymentConfig={}; }
  }
  function updatePaymentInfo(){
    const method=modal.querySelector('[name="paymentMethod"]:checked')?.value || 'qr';
    const box=document.getElementById('kyhPaymentInfo');
    if(method==='qr'){
      box.innerHTML = `<b>ชำระด้วย QR PromptPay</b>${paymentConfig.qrImageUrl ? `<img class="kyh-qr" src="${escapeHtml(paymentConfig.qrImageUrl)}" alt="QR สำหรับชำระเงิน">` : '<p class="kyh-muted">ร้านค้ายังไม่ได้ตั้งค่ารูป QR กรุณาติดต่อแอดมิน</p>'}${paymentConfig.instructions?`<p>${escapeHtml(paymentConfig.instructions)}</p>`:''}`;
    } else if(method==='wallet'){
      box.innerHTML = `<b>ชำระผ่าน Wallet</b><p>เบอร์ Wallet: <b>${escapeHtml(paymentConfig.walletNumber||'ยังไม่ได้ตั้งค่า')}</b></p><p>ชื่อบัญชี: ${escapeHtml(paymentConfig.walletName||'ยังไม่ได้ตั้งค่า')}</p>${paymentConfig.instructions?`<p>${escapeHtml(paymentConfig.instructions)}</p>`:''}`;
    } else {
      box.innerHTML = `<b>โอนผ่านบัญชีธนาคาร</b><p>ธนาคาร: ${escapeHtml(paymentConfig.bankName||'ยังไม่ได้ตั้งค่า')}</p><p>ชื่อบัญชี: ${escapeHtml(paymentConfig.accountName||'ยังไม่ได้ตั้งค่า')}</p><p>เลขบัญชี: <b>${escapeHtml(paymentConfig.accountNumber||'ยังไม่ได้ตั้งค่า')}</b></p>${paymentConfig.instructions?`<p>${escapeHtml(paymentConfig.instructions)}</p>`:''}`;
    }
  }

  function calculateCoinPrice(amountM) {
    const n = Number(amountM);
    if (!Number.isSafeInteger(n) || n < 1) return 0;
    return Math.max(1, Math.round(n * 0.9 * 100) / 100);
  }
  const coinAmountInput = document.getElementById('kyhCoinAmountM');
  const coinPriceOutput = document.getElementById('kyhCoinPrice');
  const coinBreakdown = document.getElementById('kyhCoinBreakdown');
  function updateCoinPrice() {
    const amountM = Number(coinAmountInput.value);
    const price = calculateCoinPrice(amountM);
    coinPriceOutput.textContent = money(price);
    coinBreakdown.textContent = amountM >= 1 && Number.isSafeInteger(amountM)
      ? `${amountM.toLocaleString('en-US')}M C$` 
      : 'กรอกจำนวนเต็มตั้งแต่ 1M ขึ้นไป';
  }
  coinAmountInput.addEventListener('input', updateCoinPrice);
  function updateCoinPaymentInfo() {
    const method = coinOrderModal.querySelector('[name="paymentMethod"]:checked')?.value || 'qr';
    const box = document.getElementById('kyhCoinPaymentInfo');
    if (method === 'qr') {
      box.innerHTML = `<b>ชำระด้วย QR PromptPay</b>${paymentConfig.qrImageUrl ? `<img class="kyh-qr" src="${escapeHtml(paymentConfig.qrImageUrl)}" alt="QR สำหรับชำระเงิน">` : '<p class="kyh-muted">ร้านค้ายังไม่ได้ตั้งค่ารูป QR กรุณาติดต่อแอดมิน</p>'}${paymentConfig.instructions ? `<p>${escapeHtml(paymentConfig.instructions)}</p>` : ''}`;
    } else if (method === 'wallet') {
      box.innerHTML = `<b>ชำระผ่าน Wallet</b><p>เบอร์ Wallet: <b>${escapeHtml(paymentConfig.walletNumber || 'ยังไม่ได้ตั้งค่า')}</b></p><p>ชื่อบัญชี: ${escapeHtml(paymentConfig.walletName || 'ยังไม่ได้ตั้งค่า')}</p>${paymentConfig.instructions ? `<p>${escapeHtml(paymentConfig.instructions)}</p>` : ''}`;
    } else {
      box.innerHTML = `<b>โอนผ่านบัญชีธนาคาร</b><p>ธนาคาร: ${escapeHtml(paymentConfig.bankName || 'ยังไม่ได้ตั้งค่า')}</p><p>ชื่อบัญชี: ${escapeHtml(paymentConfig.accountName || 'ยังไม่ได้ตั้งค่า')}</p><p>เลขบัญชี: <b>${escapeHtml(paymentConfig.accountNumber || 'ยังไม่ได้ตั้งค่า')}</b></p>${paymentConfig.instructions ? `<p>${escapeHtml(paymentConfig.instructions)}</p>` : ''}`;
    }
  }
  function openCoinOrderModal() {
    if (!currentStoreStatus.isOpen) { showToast(currentStoreStatus.message || '🔒 ร้านปิดรับคำสั่งซื้อชั่วคราว'); return; }
    document.getElementById('kyhCoinOrderForm').reset();
    updateCoinPrice();
    updateCoinPaymentInfo();
    coinOrderModal.classList.add('open');
    setTimeout(() => coinAmountInput.focus(), 50);
  }
  document.addEventListener('click', event => {
    const banner = event.target.closest('[data-open-coin-order]');
    if (!banner) return;
    event.preventDefault();
    if (!currentStoreStatus.isOpen) { showToast(currentStoreStatus.message || '🔒 ร้านปิดรับคำสั่งซื้อชั่วคราว'); return; }
    openCoinOrderModal();
  });
  document.getElementById('kyhCoinClose').addEventListener('click', () => coinOrderModal.classList.remove('open'));
  coinOrderModal.addEventListener('click', event => { if (event.target === coinOrderModal) coinOrderModal.classList.remove('open'); });
  coinOrderModal.querySelectorAll('[name="paymentMethod"]').forEach(input => input.addEventListener('change', updateCoinPaymentInfo));
  document.getElementById('kyhCoinOrderForm').addEventListener('submit', async event => {
    event.preventDefault();
    if (!currentStoreStatus.isOpen) { alert(currentStoreStatus.message || 'ร้านปิดรับคำสั่งซื้อชั่วคราว'); return; }
    const form = event.currentTarget;
    const submit = document.getElementById('kyhCoinSubmit');
    const file = document.getElementById('kyhCoinSlip').files[0];
    const fd = new FormData(form);
    const amountM = Number(fd.get('amountM'));
    const price = calculateCoinPrice(amountM);
    if (!price || !Number.isSafeInteger(amountM)) { alert('กรุณากรอกจำนวน Coin เป็นจำนวนเต็มตั้งแต่ 1M'); return; }
    if (!file) { alert('กรุณาแนบสลิปโอนเงิน'); return; }
    submit.disabled = true;
    submit.textContent = 'กำลังส่งคำสั่งซื้อ...';
    try {
      const slipUrl = await uploadToCloudinary(file);
      const response = await fetch('/api/coin-orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amountM,
          gameName: fd.get('gameName'),
          paymentMethod: fd.get('paymentMethod'),
          slipUrl,
          note: fd.get('note'),
          chatId: window.KYH_CHAT_ID || ''
        })
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'ส่งคำสั่งซื้อ Coin ไม่สำเร็จ');
      coinOrderModal.classList.remove('open');
      form.reset();
      alert(`ส่งคำสั่งซื้อ Coin สำเร็จ\\nเลขที่คำสั่งซื้อ: ${result.order.orderNo}\\nจำนวน: ${Number(result.order.coinAmountM).toLocaleString('en-US')}M C$\\nยอดชำระ: ${money(result.order.total)}\\nสถานะ: รอแอดมินตรวจสอบสลิป`);
      if (isAdmin) loadOrders();
    } catch (error) {
      alert('เกิดข้อผิดพลาด: ' + error.message);
    } finally {
      submit.disabled = false;
      submit.textContent = 'ยืนยันสั่งซื้อ Coin';
    }
  });

  function openCheckout(id){
    if(!currentStoreStatus.isOpen){showToast(currentStoreStatus.message||'🔒 ร้านปิดรับคำสั่งซื้อชั่วคราว');return;}
    if(id){ addToCart(id); }
    if(!cart.length)return;
    for(const row of cart){const p=productById(row.productId);if(!p||Number(row.quantity)>Math.max(0,Number(p.stock)||0)){alert(`สต๊อกสินค้า ${p?p.name:'บางรายการ'} ไม่เพียงพอ กรุณาปรับจำนวนในตะกร้า`);renderCart();return;}}
    checkoutProduct=null;
    const summary=cart.map(row=>{const p=productById(row.productId);const line=(Number(String(p.price||'').replace(/[^0-9.]/g,''))||0)*row.quantity;return `<div class="kyh-checkout-item"><img src="${escapeHtml(optimizeCloudinaryDisplayUrl(p.image))}" alt="${escapeHtml(p.name)}" loading="lazy"><div><b>${escapeHtml(p.name)}</b><span>${escapeHtml(p.price)} × ${row.quantity} = ${money(line)}</span></div></div>`;}).join('');
    const totals=calculateCartTotals();
    document.getElementById('kyhProductSummary').innerHTML=`<b class="kyh-checkout-summary-title">🛍️ รายการสินค้าที่สั่ง</b>${summary}<div class="kyh-discount-summary"><div><span>ยอดรวม</span><b>${money(totals.subtotal)}</b></div><div class="kyh-discount-line"><span>ส่วนลด ${totals.qualifies?'5%':'5% (เมื่อเลือกสินค้า 2 รายการ)'}</span><b>-${money(totals.discount)}</b></div><div class="kyh-discount-grand"><span>ยอดชำระสุทธิ</span><strong>${money(totals.total)}</strong></div></div>`;
    document.getElementById('kyhOrderForm').reset();
    modal.classList.add('open'); updatePaymentInfo();
  }
  document.getElementById('kyhClose').onclick=()=>modal.classList.remove('open');
  modal.addEventListener('click',e=>{if(e.target===modal)modal.classList.remove('open')});
  modal.querySelectorAll('[name="paymentMethod"]').forEach(el=>el.addEventListener('change',updatePaymentInfo));
  document.getElementById('kyhOrderForm').addEventListener('submit',async e=>{
    e.preventDefault();
    if(!currentStoreStatus.isOpen){alert(currentStoreStatus.message||'ร้านปิดรับคำสั่งซื้อชั่วคราว');return;}
    if(!cart.length)return;
    const form=e.currentTarget, btn=document.getElementById('kyhSubmit'), file=document.getElementById('kyhSlip').files[0];
    if(!file){alert('กรุณาแนบสลิป');return}
    btn.disabled=true;btn.textContent='กำลังส่งคำสั่งซื้อ...';
    try{
      const slipUrl=await uploadToCloudinary(file);
      const fd=new FormData(form);
      const payload={gameName:fd.get('gameName'),items:cart.map(row=>({productId:row.productId,quantity:Number(row.quantity)})),paymentMethod:fd.get('paymentMethod'),slipUrl,note:fd.get('note'),chatId:window.KYH_CHAT_ID||''};
      const response=await fetch('/api/orders',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
      const result=await response.json();
      if(!response.ok)throw new Error(result.error||'ไม่สามารถส่งคำสั่งซื้อได้');
      modal.classList.remove('open');form.reset();
      alert(`ส่งคำสั่งซื้อสำเร็จ\\nเลขที่คำสั่งซื้อ: ${result.order.orderNo}\\nสถานะ: รอแอดมินตรวจสอบการชำระเงิน`);
      checkoutProduct=null; cart=[]; saveCart();
    }catch(err){alert('เกิดข้อผิดพลาด: '+err.message)}
    finally{btn.disabled=false;btn.textContent='ส่งคำสั่งซื้อ'}
  });

  async function loadOrders(){
    const target=document.getElementById('kyhOrders');
    if(!isAdmin){target.innerHTML='<p class="kyh-muted">เข้าสู่ระบบแอดมินเพื่อดูคำสั่งซื้อ</p>';return}
    try{
      const r=await fetch('/api/admin/orders',{headers:{'x-admin-password':sessionStorage.getItem('queue_admin_pass')||''}});
      const raw=await r.text();
      let data; try { data=JSON.parse(raw); } catch (_) { throw new Error(`โหลดออเดอร์ไม่ได้: เซิร์ฟเวอร์ตอบ HTML แทน JSON (HTTP ${r.status})`); }
      if(!r.ok)throw new Error(data.error||'ไม่สามารถโหลดคำสั่งซื้อได้');
      target.innerHTML=data.orders.length?data.orders.map(o=>`
        <article class="kyh-order kyh-order-redesign">
          <div class="kyh-slip-head kyh-order-heading">
            <div class="kyh-order-number"><b>${escapeHtml(o.orderNo)}</b><span>·</span><strong>${({awaiting_review:'รอตรวจสอบ',paid:'ชำระแล้ว',delivered:'ส่งมอบแล้ว',rejected:'ปฏิเสธ'})[o.status]||o.status}</strong></div>
            ${(o.status==='awaiting_review' || (o.status==='paid' && (['manual_confirmed','processing','verified','needs_review','rejected','error'].includes(o.paymentVerification?.status)))) ? `<span class="kyh-slip-badge ${o.paymentVerification?.status==='processing'?'processing':o.paymentVerification?.status==='verified'?'verified':o.paymentVerification?.status==='needs_review'?'needs_review':['rejected','error'].includes(o.paymentVerification?.status)?'rejected':'pending'}">${o.paymentVerification?.status==='processing'?'◷ กำลังตรวจสอบ':o.paymentVerification?.status==='verified'?'✓ ตรวจสอบผ่าน':o.paymentVerification?.status==='needs_review'?'● ต้องตรวจสอบเพิ่มเติม':['rejected','error'].includes(o.paymentVerification?.status)?'✕ ตรวจสอบไม่ผ่าน':'◷ รอตรวจสอบสลิป'}</span>` : ''}
          </div>
          <div class="kyh-order-layout">
            <div class="kyh-order-left">
              <div class="kyh-order-summary">
                ${o.orderType==='coin' ? `<div class="kyh-coin-order-line"><b>🪙 Coin Fisch</b><br>จำนวน ${Number(o.coinAmountM||o.quantity||0).toLocaleString('en-US')}M C$<br>ยอดชำระ ${money(o.total)}</div>` : o.orderType==='relic' ? `<div class="kyh-coin-order-line kyh-relic-order-line"><b>💎 Fisch Relic</b><br>${(Array.isArray(o.items)?o.items:[]).map(i=>`${escapeHtml(i.productName)} × ${Number(i.quantity)||0} = ${money(i.total)}`).join('<br>')}<br><b>รวม ${money(o.total)}</b></div>` : `<div class="kyh-order-items">${(Array.isArray(o.items)?o.items:[{productName:o.productName,quantity:o.quantity,total:o.total,imageUrl:o.imageUrl}]).map(i=>`<div class="kyh-order-item">${i.imageUrl?`<img class="kyh-order-product-img" src="${escapeHtml(i.imageUrl)}" alt="${escapeHtml(i.productName||'รูปสินค้า')}" loading="lazy" referrerpolicy="no-referrer" onerror="this.style.display='none';this.nextElementSibling.style.display='flex'"><div class="kyh-order-product-noimg" style="display:none">ไม่มีรูปสินค้า</div>`:'<div class="kyh-order-product-noimg">ไม่มีรูปสินค้า</div>'}<div class="kyh-order-item-info"><b>${escapeHtml(i.productName||'สินค้า')}</b><span>จำนวน ${Number(i.quantity)||0} ชิ้น</span><span>${money(i.unitPrice||((Number(i.total)||0)/(Number(i.quantity)||1)))} / ชิ้น</span><strong>${money(i.total)}</strong></div></div>`).join('')}</div><div class="kyh-order-total">${Number(o.discount||0)>0?`<div class="kyh-order-discount-detail">ยอดรวม ${money(o.subtotal)} · ส่วนลด 5% -${money(o.discount)}</div>`:''}รวม <strong>${money(o.total)}</strong></div>`}
              </div>
              <div class="kyh-order-meta">
                <p>ชื่อในเกม: <b>${escapeHtml(o.gameName||'-')}</b></p>
                <p>วิธีชำระ: <b>${{qr:'QR PromptPay',wallet:'Wallet',bank:'บัญชีธนาคาร'}[o.paymentMethod]||o.paymentMethod}</b></p>
                <a class="kyh-slip-link" href="${escapeHtml(o.slipUrl)}" target="_blank" rel="noopener">ดูสลิปนี้ ↗</a>
                <p class="kyh-muted">${new Date(o.createdAt).toLocaleString('th-TH')}</p>
              </div>
            </div>
            <div class="kyh-order-right">
              ${['qr','bank','wallet'].includes(o.paymentMethod) ? `<section class="kyh-slip-box"><div class="kyh-slip-title"><span class="kyh-slip-shield">✓</span>ระบบตรวจสอบสลิป (CheckSlips)</div><div class="kyh-slip-sub">ตรวจสอบยอดเงิน ผู้รับเงิน และสลิปซ้ำอัตโนมัติ</div>${(o.status==='awaiting_review' || (o.status==='paid' && (o.paymentVerification?.status==='manual_confirmed' || (o.paymentVerification?.provider==='checkslips' && o.paymentVerification?.verificationId && ['processing','rejected','needs_review','error'].includes(o.paymentVerification?.status))))) ? `<button class="kyh-slip-run" onclick="kyhVerifySlip('${escapeHtml(o.id)}')">⌕　${o.paymentVerification?.status==='processing'?'ติดตามผลตรวจสอบ':o.paymentVerification?.verificationId?'ดึงผลตรวจเดิม':'ตรวจสอบสลิปเงิน'}</button>` : ''}<div class="kyh-slip-result ${o.paymentVerification?.status==='processing'?'processing':o.paymentVerification?.status==='verified'?'verified':o.paymentVerification?.status==='needs_review'?'needs_review':['rejected','error'].includes(o.paymentVerification?.status)?'rejected':'pending'}"><b>${o.paymentVerification?.status==='processing'?'🔵 กำลังตรวจสอบ':o.paymentVerification?.status==='verified'?'🟢 ตรวจสอบผ่าน':o.paymentVerification?.status==='needs_review'?'🟠 ต้องตรวจสอบเพิ่มเติม':o.paymentVerification?.status==='manual_confirmed'?'🟡 ยืนยันด้วยตนเอง · ยังไม่ได้ตรวจด้วย CheckSlips':['rejected','error'].includes(o.paymentVerification?.status)?'🔴 ตรวจสอบไม่ผ่าน':'ⓘ ยังไม่ได้ตรวจสอบ'}</b><span>${o.paymentVerification?.message ? escapeHtml(o.paymentVerification.message) : o.paymentVerification?.status==='verified' ? 'CheckSlips ยืนยันผลตรวจแล้ว' : o.paymentVerification?.status==='processing' ? 'กำลังส่งสลิปไปตรวจสอบ สามารถกดติดตามผลรายการเดิมได้' : ['rejected','error'].includes(o.paymentVerification?.status) ? 'โปรดอ่านรายละเอียดผลตรวจด้านล่างและตรวจสอบด้วยตนเองก่อนดำเนินการ' : 'กดปุ่ม “ตรวจสอบสลิปเงิน” เพื่อเริ่มตรวจสอบ'}</span>${o.paymentVerification ? `<div class="kyh-slip-meta">${o.paymentVerification.amount!=null?`ยอดจากสลิป: ${money(o.paymentVerification.amount)} · `:''}${o.paymentVerification.transRef?`เลขอ้างอิง: ${escapeHtml(o.paymentVerification.transRef)} · `:''}${o.paymentVerification.receiverName?`ผู้รับตามสลิป: ${escapeHtml(o.paymentVerification.receiverName)} · `:''}${o.paymentVerification.receiverSummary?`ผลผู้รับ: ${escapeHtml(o.paymentVerification.receiverSummary)} · `:''}${o.paymentVerification.paymentAssessmentSummary?`เงื่อนไขรับชำระ: ${escapeHtml(o.paymentVerification.paymentAssessmentSummary)} · `:''}${o.paymentVerification.requirementsMissing?.length?`เงื่อนไขที่ยังขาด: ${escapeHtml(o.paymentVerification.requirementsMissing.join(', '))} · `:''}${o.paymentVerification.flags?.length?`Flags: ${escapeHtml(o.paymentVerification.flags.join(', '))} · `:''}${o.paymentVerification.verificationId?`รหัสตรวจ: ${escapeHtml(o.paymentVerification.verificationId)} · `:''}${o.paymentVerification.checkedAt?`ตรวจเมื่อ: ${new Date(o.paymentVerification.checkedAt).toLocaleString('th-TH')}`:''}</div>`:''}</div></section>` : (o.paymentVerification ? `<div class="kyh-pay-info">ผลตรวจสลิป: ${escapeHtml(o.paymentVerification.status||'-')}</div>` : '')}
            </div>
          </div>
          <div class="kyh-order-admin-controls">
            <label for="kyh-note-${escapeHtml(o.id)}">รายละเอียดส่งมอบ / หมายเหตุแอดมิน</label>
            <input id="kyh-note-${escapeHtml(o.id)}" value="${escapeHtml(o.deliveryNote||'')}" placeholder="รายละเอียดส่งมอบ">
            <div class="kyh-actions">
              <button class="kyh-secondary" onclick="kyhSetOrder('${escapeHtml(o.id)}','paid')">♙　ยืนยันด้วยตนเอง</button>
              <button class="kyh-primary" onclick="kyhSetOrder('${escapeHtml(o.id)}','delivered')">ส่งมอบแล้ว</button>
              <button class="kyh-secondary" onclick="kyhSetOrder('${escapeHtml(o.id)}','rejected')">⊗　ปฏิเสธ / คืนสต๊อก</button>
              <button class="kyh-order-delete" onclick="kyhDeleteOrder('${escapeHtml(o.id)}','${escapeHtml(o.orderNo)}')">▤　ลบออเดอร์</button>
            </div>
          </div>
        </article>`).join(''):'<p class="kyh-muted">ยังไม่มีคำสั่งซื้อ</p>';
    }catch(err){target.textContent=err.message}
  }
  window.kyhVerifySlip=async(id)=>{
    if(!confirm('ต้องการส่งสลิปนี้ไปตรวจสอบกับ CheckSlips ใช่หรือไม่? ระบบจะยืนยันรับเงินเฉพาะเมื่อสลิปแท้ ยอดตรง บัญชีผู้รับตรง และไม่ใช่สลิปซ้ำ หากกำลังตรวจอยู่จะติดตามรหัสเดิมโดยไม่ส่งรูปซ้ำ'))return;
    try{
      const r=await fetch('/api/admin/orders/'+encodeURIComponent(id)+'/verify-slip',{method:'POST',headers:{'x-admin-password':sessionStorage.getItem('queue_admin_pass')||''}});
      const data=await r.json().catch(()=>({}));
      if(!r.ok && !data.verification)throw new Error(data.error||'ตรวจสอบสลิปไม่สำเร็จ');
      if(!r.ok && data.error)throw new Error(data.error);
      await loadOrders();
      if(data.success)showToast('ตรวจสอบผ่าน ยืนยันรับเงินแล้ว');
      else if(data.pending)showToast(data.message||'กำลังตรวจสอบสลิป');
      else alert(data.message||data.error||'ยังไม่สามารถยืนยันการชำระเงินได้');
    }catch(e){alert(e.message)}
  };
  window.kyhSetOrder=async(id,status)=>{
    const deliveryNote=document.getElementById('kyh-note-'+id)?.value||'';
    if(status==='paid' && !confirm('ยืนยันว่าตรวจสอบยอดเงินเข้าบัญชีร้านจริงแล้วใช่หรือไม่? การกดนี้เป็นการยืนยันด้วยตนเอง ไม่ใช่ผลตรวจอัตโนมัติ'))return;
    try{
      const r=await fetch('/api/admin/orders/'+encodeURIComponent(id),{method:'PATCH',headers:{'Content-Type':'application/json','x-admin-password':sessionStorage.getItem('queue_admin_pass')||''},body:JSON.stringify({status,deliveryNote,manualConfirm:status==='paid'})});
      const data=await r.json();if(!r.ok)throw new Error(data.error||'บันทึกไม่สำเร็จ');
      await loadOrders();showToast('อัปเดตสถานะคำสั่งซื้อแล้ว');
    }catch(e){alert(e.message)}
  };
  window.kyhDeleteOrder=async(id,orderNo)=>{
    if(!confirm(`ยืนยันลบออเดอร์ ${orderNo||''}?\nรายการนี้จะถูกลบออกจากระบบถาวร`))return;
    try{
      const r=await fetch('/api/admin/orders/'+encodeURIComponent(id),{method:'DELETE',headers:{'x-admin-password':sessionStorage.getItem('queue_admin_pass')||''}});
      const raw=await r.text();let data;try{data=JSON.parse(raw)}catch(_){throw new Error(`ลบออเดอร์ไม่ได้: เซิร์ฟเวอร์ตอบ HTML แทน JSON (HTTP ${r.status})`)}
      if(!r.ok)throw new Error(data.error||'ลบออเดอร์ไม่สำเร็จ');
      await loadOrders();showToast(data.stockRestored?'ลบออเดอร์แล้ว และคืนสต๊อกสินค้า':'ลบออเดอร์แล้ว');
    }catch(e){alert(e.message)}
  };
  const refreshOrdersBtn=document.getElementById('kyhRefreshOrders');
  refreshOrdersBtn.onclick=async()=>{
    if(refreshOrdersBtn.disabled)return;
    refreshOrdersBtn.disabled=true;
    refreshOrdersBtn.classList.add('is-loading');
    refreshOrdersBtn.setAttribute('aria-busy','true');
    try{await loadOrders();}
    finally{refreshOrdersBtn.disabled=false;refreshOrdersBtn.classList.remove('is-loading');refreshOrdersBtn.removeAttribute('aria-busy');}
  };
  document.getElementById('kyhQrUpload').addEventListener('change',async e=>{
    const file=e.target.files&&e.target.files[0];if(!file)return;
    try{const url=await uploadToCloudinary(file);document.querySelector('#kyhSettingsForm [name="qrImageUrl"]').value=url;paymentConfig.qrImageUrl=url;alert('อัปโหลด QR แล้ว อย่าลืมกดบันทึกช่องทางชำระเงิน');}
    catch(err){alert('อัปโหลด QR ไม่สำเร็จ: '+err.message)}
  });
  document.getElementById('kyhSettingsForm').addEventListener('submit',async e=>{
    e.preventDefault();if(!isAdmin)return;
    const fd=new FormData(e.currentTarget), payload=Object.fromEntries(fd.entries());
    try{
      const r=await fetch('/api/payment-settings',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({...payload,password:sessionStorage.getItem('queue_admin_pass')||''})});
      const d=await r.json();if(!r.ok)throw new Error(d.error||'บันทึกไม่สำเร็จ');
      paymentConfig=d.settings;updatePaymentInfo();alert('บันทึกช่องทางชำระเงินแล้ว');
    }catch(err){alert(err.message)}
  });
  const oldApplyRoleUI=applyRoleUI;
  // Keep the existing role UI and refresh the admin-only order tools.
  const roleObserver=new MutationObserver(()=>{settingsBox.style.display=isAdmin?'block':'none';if(isAdmin)loadOrders()});
  roleObserver.observe(document.body,{attributes:true,attributeFilter:['class']});
  document.getElementById('kyhAdminPanel').style.display=isAdmin?'block':'none';
  document.getElementById('kyhSettingsForm').addEventListener('focusin',()=>{
    const f=document.getElementById('kyhSettingsForm');
    if(!f.dataset.loaded){Object.entries(paymentConfig).forEach(([k,v])=>{if(f.elements[k])f.elements[k].value=v||''});f.dataset.loaded='1'}
  });
  const originalRenderProducts=renderProducts;
  // Add purchase buttons after the store's own product renderer runs.
  const renderObserver=new MutationObserver(()=>{
    if(isAdmin)return;
    productGridEl.querySelectorAll('.product-card[data-product-id]').forEach(card=>{
      if(card.querySelector('.kyh-buy-btn'))return;
      const id=card.dataset.productId, product=products.find(p=>String(p.id)===String(id));
      if(!product)return;
      const btn=make('button',{type:'button',class:'kyh-buy-btn'},'➕ เพิ่มลงตะกร้า');
      btn.dataset.kyhOutOfStock=product.available===false?'true':'false';
      btn.disabled=!currentStoreStatus.isOpen || product.available===false;
      btn.textContent=!currentStoreStatus.isOpen?'🔒 ร้านปิดรับออเดอร์':(btn.disabled?'สินค้าหมด':'➕ เพิ่มลงตะกร้า');
      btn.addEventListener('click',()=>addToCart(id));
      card.appendChild(btn);
    });
  });
  if(productGridEl)renderObserver.observe(productGridEl,{childList:true,subtree:true});
  updateCartButton();
  loadStoreStatus();
  loadPaymentSettings().then(()=>{
    const f=document.getElementById('kyhSettingsForm');
    Object.entries(paymentConfig).forEach(([k,v])=>{if(f.elements[k])f.elements[k].value=v||''});
    f.dataset.loaded='1';
  });


})();
