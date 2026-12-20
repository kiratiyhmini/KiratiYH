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
    if (/\/image\/upload\/(?:[^/]*,)?c_limit,w_1600,h_1600(?:,|\/)/.test(url.pathname)) return imageUrl;
    url.pathname = url.pathname.replace('/image/upload/', '/image/upload/c_limit,w_1600,h_1600/');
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
  const money = n => '฿' + Number(n || 0).toLocaleString('th-TH');
  const make = (tag, attrs = {}, html = '') => {
    const el = document.createElement(tag);
    Object.entries(attrs).forEach(([k,v]) => el.setAttribute(k,v));
    el.innerHTML = html;
    return el;
  };
  const style = make('style', {}, `
    .kyh-buy-btn{width:100%;margin-top:10px;border:0;border-radius:12px;padding:11px;background:linear-gradient(135deg,#0ea5e9,#2563eb);color:white;font-weight:700;cursor:pointer}
    .product-header{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}.product-header h2{margin-right:auto}.kyh-cart-fab{position:static;z-index:2;flex:0 0 auto;border:2px solid #fff;border-radius:999px;padding:10px 17px;background:linear-gradient(135deg,#ffe066 0%,#ff9800 48%,#f4511e 100%);color:#241300;font-size:15px;font-weight:900;letter-spacing:.2px;text-shadow:0 1px 0 #fff8;box-shadow:0 3px 0 #a83b00,0 5px 15px #0006,0 0 16px #ffb30099;cursor:pointer;min-height:44px;white-space:nowrap}.kyh-cart-fab:active{transform:translateY(2px);box-shadow:0 1px 0 #a83b00,0 2px 8px #0006}.product-header .kyh-cart-fab{margin-left:auto}@media(max-width:600px){.product-header{gap:8px}.product-header .kyh-cart-fab{padding:9px 13px;font-size:14px;min-height:40px}}
    .kyh-cart-row{display:grid;grid-template-columns:88px minmax(0,1fr);gap:12px;align-items:center;padding:12px;border:1px solid #475569;border-radius:12px;margin:8px 0;background:#1e293b}.kyh-cart-thumb{width:88px;height:88px;object-fit:cover;border-radius:10px;border:1px solid #64748b;background:#0f172a}.kyh-cart-info{min-width:0}.kyh-cart-name{font-weight:800;overflow-wrap:anywhere;margin-bottom:4px}.kyh-cart-controls{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-top:8px}@media(max-width:420px){.kyh-cart-row{grid-template-columns:72px minmax(0,1fr);gap:9px;padding:9px}.kyh-cart-thumb{width:72px;height:72px}}.kyh-cart-controls button{padding:6px 10px!important;background:#334155;color:white}.kyh-cart-total{font-size:19px;font-weight:800;text-align:right;margin:14px 0}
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
    .kyh-order-items{display:grid;gap:9px;margin:12px 0}.kyh-order-item{display:grid;grid-template-columns:104px minmax(0,1fr);gap:11px;align-items:center;padding:9px;border:1px solid #475569;border-radius:10px;background:#172538}.kyh-order-product-img,.kyh-order-product-noimg{width:104px;height:104px;object-fit:contain;display:flex;align-items:center;justify-content:center;border-radius:8px;background:#0b1220;border:1px solid #64748b;color:#94a3b8;font-size:12px}.kyh-order-item-info{min-width:0;display:grid;gap:4px;overflow-wrap:anywhere}.kyh-order-item-info strong{color:#7dd3fc}.kyh-order-delete{background:#b91c1c!important;color:#fff!important}.kyh-store-status-controls{display:grid;gap:10px}.kyh-store-status-actions{display:flex;flex-wrap:wrap;gap:8px}.kyh-store-status-controls input{width:100%;padding:11px;border-radius:10px;border:1px solid #475569;background:#1e293b;color:white}.kyh-store-status-controls button:disabled{opacity:.55}@media(max-width:420px){.kyh-order-item{grid-template-columns:88px minmax(0,1fr);gap:8px;padding:7px}.kyh-order-product-img,.kyh-order-product-noimg{width:88px;height:88px}}
    .kyh-muted{font-size:13px;color:#cbd5e1}.kyh-status{color:#fde68a;font-weight:700}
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
  const cartModal = make('div',{class:'kyh-modal',id:'kyhCart'},`<div class="kyh-panel"><h2>🛒 ตะกร้าสินค้าของคุณ</h2><div id="kyhCartItems"></div><div id="kyhCartTotal" class="kyh-cart-total"></div><div class="kyh-actions"><button class="kyh-primary" id="kyhCartCheckout" type="button">ดำเนินการชำระเงิน</button><button class="kyh-secondary" id="kyhCartClear" type="button">ล้างตะกร้า</button><button class="kyh-secondary" id="kyhCartClose" type="button">ปิด</button></div></div>`);
  document.body.appendChild(cartModal);
  const cartButton=make('button',{type:'button',class:'kyh-cart-fab',id:'kyhCartButton'},'🛒 ตะกร้า (0)');
  const productHeader=document.querySelector('.product-section .product-header');
  if(productHeader) productHeader.appendChild(cartButton); else { const productSectionFallback=document.querySelector('.product-section'); if(productSectionFallback) productSectionFallback.prepend(cartButton); else document.body.appendChild(cartButton); }
  function productById(id){ return products.find(p=>String(p.id)===String(id)); }
  function cartCount(){ return cart.reduce((n,x)=>n+Number(x.quantity||0),0); }
  function updateCartButton(){ cartButton.textContent=`🛒 ตะกร้า (${cartCount()})`; }
  function addToCart(id){ const p=productById(id); if(!p)return; const stock=Math.max(0,Number(p.stock)||0); const row=cart.find(x=>String(x.productId)===String(id)); const next=(row?Number(row.quantity)||0:0)+1; if(stock<1){showToast('สินค้าหมดสต๊อกแล้ว');return;} if(next>stock){showToast(`สินค้าเหลือเพียง ${stock} ชิ้น`);return;} if(next>20){showToast('เลือกได้ไม่เกิน 20 ชิ้นต่อสินค้า');return;} if(row)row.quantity=next; else cart.push({productId:id,quantity:1}); saveCart(); showToast('เพิ่มสินค้าลงตะกร้าแล้ว'); }
  function renderCart(){
    const host=document.getElementById('kyhCartItems');
    cart=cart.filter(x=>productById(x.productId));
    if(!cart.length){host.innerHTML='<p class="kyh-muted">ยังไม่มีสินค้าในตะกร้า</p>';document.getElementById('kyhCartTotal').textContent='';document.getElementById('kyhCartCheckout').disabled=true;saveCart();return;}
    let total=0;
    host.innerHTML=cart.map(row=>{const p=productById(row.productId);const price=Number(String(p.price||'').replace(/[^0-9.]/g,''))||0;const line=price*row.quantity;total+=line;return `<div class="kyh-cart-row"><img class="kyh-cart-thumb" src="${escapeHtml(optimizeCloudinaryDisplayUrl(p.image))}" alt="${escapeHtml(p.name)}" loading="lazy"><div class="kyh-cart-info"><div class="kyh-cart-name">${escapeHtml(p.name)}</div><div class="kyh-muted">${escapeHtml(p.price)} × ${row.quantity} = ${money(line)}</div><div class="kyh-muted">คงเหลือ ${Number(p.stock||0)}</div><div class="kyh-cart-controls"><button type="button" data-cart-dec="${escapeHtml(row.productId)}">−</button><b>${row.quantity}</b><button type="button" data-cart-inc="${escapeHtml(row.productId)}">+</button><button type="button" data-cart-remove="${escapeHtml(row.productId)}">ลบ</button></div></div></div>`;}).join('');
    document.getElementById('kyhCartTotal').textContent='รวม '+money(total);document.getElementById('kyhCartCheckout').disabled=false;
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
    <h2>📦 จัดการคำสั่งซื้อและการชำระเงิน</h2>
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
  `);
  const productSection = document.querySelector('.product-section');
  // Keep admin order/payment tools and the customer inbox ABOVE the product categories.
  // settingsBox contains the inbox too, so moving this one section moves both together.
  if (productSection && productSection.parentNode) {
    productSection.parentNode.insertBefore(settingsBox, productSection);
  } else {
    document.body.appendChild(settingsBox);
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
  function openCheckout(id){
    if(id){ addToCart(id); }
    if(!cart.length)return;
    for(const row of cart){const p=productById(row.productId);if(!p||Number(row.quantity)>Math.max(0,Number(p.stock)||0)){alert(`สต๊อกสินค้า ${p?p.name:'บางรายการ'} ไม่เพียงพอ กรุณาปรับจำนวนในตะกร้า`);renderCart();return;}}
    checkoutProduct=null;
    const summary=cart.map(row=>{const p=productById(row.productId);return `<div>${escapeHtml(p.name)} × ${row.quantity} = ${money((Number(String(p.price||'').replace(/[^0-9.]/g,''))||0)*row.quantity)}</div>`;}).join('');
    const total=cart.reduce((sum,row)=>{const p=productById(row.productId);return sum+(Number(String(p.price||'').replace(/[^0-9.]/g,''))||0)*row.quantity;},0);
    document.getElementById('kyhProductSummary').innerHTML=summary+`<hr><b>ยอดรวม ${money(total)}</b>`;
    document.getElementById('kyhOrderForm').reset();
    modal.classList.add('open'); updatePaymentInfo();
  }
  document.getElementById('kyhClose').onclick=()=>modal.classList.remove('open');
  modal.addEventListener('click',e=>{if(e.target===modal)modal.classList.remove('open')});
  modal.querySelectorAll('[name="paymentMethod"]').forEach(el=>el.addEventListener('change',updatePaymentInfo));
  document.getElementById('kyhOrderForm').addEventListener('submit',async e=>{
    e.preventDefault();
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
        <article class="kyh-order">
          <b>${escapeHtml(o.orderNo)}</b> · <span class="kyh-status">${({awaiting_review:'รอตรวจสอบ',paid:'ชำระแล้ว',delivered:'ส่งมอบแล้ว',rejected:'ปฏิเสธ'})[o.status]||o.status}</span>
          <div class="kyh-order-items">${(Array.isArray(o.items)?o.items:[{productName:o.productName,quantity:o.quantity,total:o.total,imageUrl:o.imageUrl}]).map(i=>`<div class="kyh-order-item">${i.imageUrl?`<img class="kyh-order-product-img" src="${escapeHtml(i.imageUrl)}" alt="${escapeHtml(i.productName||'รูปสินค้า')}" loading="lazy" referrerpolicy="no-referrer">`:'<div class="kyh-order-product-noimg">ไม่มีรูปสินค้า</div>'}<div class="kyh-order-item-info"><b>${escapeHtml(i.productName||'สินค้า')}</b><span>จำนวน ${Number(i.quantity)||0} ชิ้น</span><span>${money(i.unitPrice||((Number(i.total)||0)/(Number(i.quantity)||1)))} / ชิ้น</span><strong>${money(i.total)}</strong></div></div>`).join('')}</div><b>รวม ${money(o.total)}</b>
          <p>ชื่อในเกม: <b>${escapeHtml(o.gameName||'-')}</b></p>
          <p>วิธีชำระ: ${{qr:'QR PromptPay',wallet:'Wallet',bank:'บัญชีธนาคาร'}[o.paymentMethod]||o.paymentMethod}</p>
          <a href="${escapeHtml(o.slipUrl)}" target="_blank" rel="noopener">เปิดดูสลิป</a>
          <p class="kyh-muted">${new Date(o.createdAt).toLocaleString('th-TH')}</p>
          <label>รายละเอียดส่งมอบ / หมายเหตุแอดมิน</label><input id="kyh-note-${escapeHtml(o.id)}" value="${escapeHtml(o.deliveryNote||'')}" placeholder="รายละเอียดส่งมอบ">
          <div class="kyh-actions">
            <button class="kyh-primary" onclick="kyhSetOrder('${escapeHtml(o.id)}','paid')">ยืนยันรับเงิน</button>
            <button class="kyh-primary" onclick="kyhSetOrder('${escapeHtml(o.id)}','delivered')">ส่งมอบแล้ว</button>
            <button class="kyh-secondary" onclick="kyhSetOrder('${escapeHtml(o.id)}','rejected')">ปฏิเสธ / คืนสต๊อก</button>
            <button class="kyh-order-delete" onclick="kyhDeleteOrder('${escapeHtml(o.id)}','${escapeHtml(o.orderNo)}')">🗑️ ลบออเดอร์</button>
          </div>
        </article>`).join(''):'<p class="kyh-muted">ยังไม่มีคำสั่งซื้อ</p>';
    }catch(err){target.textContent=err.message}
  }
  window.kyhSetOrder=async(id,status)=>{
    const deliveryNote=document.getElementById('kyh-note-'+id)?.value||'';
    try{
      const r=await fetch('/api/admin/orders/'+encodeURIComponent(id),{method:'PATCH',headers:{'Content-Type':'application/json','x-admin-password':sessionStorage.getItem('queue_admin_pass')||''},body:JSON.stringify({status,deliveryNote})});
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
      btn.disabled=product.available===false;
      btn.textContent=btn.disabled?'สินค้าหมด':'➕ เพิ่มลงตะกร้า';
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

  // KiratiYH native live chat (Socket.IO + JSONBin history; no third-party widget).
  (function initKiratiNativeChat(){
    const contactWrap = document.getElementById('floatingContact');
    const contactButton = document.getElementById('btnToggleContact');
    const scrollTop = document.getElementById('btnScrollTop');
    if (!contactWrap || !contactButton) return;

    const chatPanel = document.createElement('section');
    chatPanel.id = 'kyhChatPanel';
    chatPanel.setAttribute('aria-label', 'แชทสดกับร้าน');
    chatPanel.innerHTML = `
      <header class="kyh-chat-head"><div><b>💬 แชทสดกับร้าน</b><small id="kyhChatStatus">กำลังเชื่อมต่อ...</small></div><button type="button" id="kyhChatClose" aria-label="ปิดแชท">✕</button></header>
      <div class="kyh-chat-messages" id="kyhChatMessages"><p class="kyh-chat-empty">สวัสดีครับ 😊 พิมพ์ข้อความเพื่อพูดคุยกับร้านได้เลย</p></div>
      <form class="kyh-chat-compose" id="kyhChatForm"><label class="kyh-chat-attach" for="kyhChatFile" title="แนบรูปภาพ">📷</label><input id="kyhChatFile" type="file" accept="image/*" hidden><input id="kyhChatInput" maxlength="2000" autocomplete="off" placeholder="พิมพ์ข้อความ..." aria-label="ข้อความแชท"><button type="submit">ส่ง</button></form>`;
    document.body.appendChild(chatPanel);

    const dock = document.createElement('div'); dock.id = 'kyhFloatingDock';
    const topSlot = document.createElement('div'); topSlot.id = 'kyhFloatingTop';
    const bottomRow = document.createElement('div'); bottomRow.id = 'kyhFloatingRow';
    if (scrollTop) topSlot.appendChild(scrollTop);
    bottomRow.appendChild(contactWrap);
    const chatButton = document.createElement('button');
    chatButton.type='button'; chatButton.id='kyhNativeChatButton'; chatButton.textContent='💬 แชทสดกับร้าน';
    chatButton.setAttribute('aria-label','เปิดหรือปิดแชทสดกับร้าน');
    bottomRow.appendChild(chatButton); dock.append(topSlot,bottomRow); document.body.appendChild(dock);

    const style=document.createElement('style');
    style.textContent=`
      .kyh-refresh-orders-wrap{display:flex;flex-direction:column;align-items:flex-start;gap:6px;margin:16px 0 12px!important}
      #kyhRefreshOrders.kyh-refresh-orders-btn{display:inline-flex!important;align-items:center!important;justify-content:center!important;gap:10px!important;min-height:48px!important;padding:0 20px!important;border:1px solid rgba(125,211,252,.75)!important;border-radius:15px!important;background:linear-gradient(135deg,#22d3ee 0%,#0891b2 48%,#2563eb 100%)!important;color:#fff!important;font:700 15px/1.2 Prompt,sans-serif!important;letter-spacing:.1px!important;box-shadow:0 7px 20px rgba(8,145,178,.32),inset 0 1px 0 rgba(255,255,255,.28)!important;text-shadow:0 1px 2px rgba(8,47,73,.25)!important;cursor:pointer!important;transition:transform .18s ease,box-shadow .18s ease,filter .18s ease!important;-webkit-tap-highlight-color:transparent}
      #kyhRefreshOrders.kyh-refresh-orders-btn:active{transform:translateY(1px) scale(.97)!important;box-shadow:0 3px 10px rgba(8,145,178,.28)!important}
      #kyhRefreshOrders.kyh-refresh-orders-btn:hover{filter:brightness(1.08)!important;box-shadow:0 9px 24px rgba(8,145,178,.42),inset 0 1px 0 rgba(255,255,255,.3)!important}
      #kyhRefreshOrders .kyh-refresh-orders-icon{display:inline-flex;align-items:center;justify-content:center;width:27px;height:27px;border-radius:9px;background:rgba(255,255,255,.2);font:800 23px/1 sans-serif}
      #kyhRefreshOrders.is-loading .kyh-refresh-orders-icon{animation:kyhRefreshSpin .8s linear infinite}
      #kyhRefreshOrders:disabled{opacity:.82;cursor:wait!important}
      .kyh-refresh-orders-hint{padding-left:3px;color:#bae6fd;font-size:11px;opacity:.78}
      @keyframes kyhRefreshSpin{to{transform:rotate(360deg)}}
      #kyhFloatingDock{position:fixed!important;left:0!important;right:0!important;bottom:calc(12px + env(safe-area-inset-bottom))!important;z-index:2147482000!important;display:flex!important;flex-direction:column!important;align-items:center!important;gap:8px!important;width:100%!important;padding:0 8px!important;box-sizing:border-box!important;pointer-events:none!important}
      #kyhFloatingTop{display:flex!important;justify-content:flex-end!important;width:100%!important;min-height:46px!important;padding-right:12px!important;box-sizing:border-box!important;pointer-events:none!important}
      #kyhFloatingRow{display:flex!important;align-items:center!important;justify-content:center!important;gap:8px!important;max-width:100%!important;pointer-events:auto!important}
      #kyhFloatingRow #floatingContact{position:relative!important;inset:auto!important;display:block!important;width:auto!important;margin:0!important;z-index:3!important;pointer-events:auto!important}
      #kyhFloatingRow #btnToggleContact,#kyhNativeChatButton{position:relative!important;display:inline-flex!important;align-items:center!important;justify-content:center!important;width:auto!important;max-width:calc(50vw - 16px)!important;height:46px!important;min-height:46px!important;margin:0!important;padding:0 13px!important;border:0!important;border-radius:999px!important;color:#fff!important;font-size:13px!important;font-weight:900!important;white-space:nowrap!important;box-sizing:border-box!important;touch-action:manipulation!important}
      #kyhFloatingRow #btnToggleContact{background:linear-gradient(135deg,#0284c7,#1d4ed8)!important;box-shadow:0 5px 16px #1d4ed866!important}
      #kyhNativeChatButton{background:linear-gradient(135deg,#ef4444,#b91c1c)!important;box-shadow:0 5px 16px #dc262666!important;cursor:pointer!important}
      #kyhFloatingTop #btnScrollTop{position:static!important;display:none!important;flex:0 0 44px!important;width:44px!important;height:44px!important;border-radius:50%!important;pointer-events:auto!important}
      #kyhFloatingTop #btnScrollTop.visible{display:flex!important;align-items:center!important;justify-content:center!important}
      #floatingContact .contact-menu{position:fixed!important;left:50%!important;right:auto!important;bottom:calc(72px + env(safe-area-inset-bottom))!important;transform:translateX(-50%)!important;width:min(340px,calc(100vw - 24px))!important;z-index:2147483001!important}
      #kyhChatPanel{display:none;position:fixed;right:14px;bottom:calc(72px + env(safe-area-inset-bottom));width:min(360px,calc(100vw - 24px));height:min(520px,calc(100dvh - 110px));z-index:2147482500;background:#082f49;border:1px solid #38bdf8;border-radius:18px;box-shadow:0 18px 55px #02061799;overflow:hidden;color:#e0f2fe;font-family:Prompt,sans-serif;flex-direction:column}
      #kyhChatPanel.open{display:flex}.kyh-chat-head{display:flex;align-items:center;justify-content:space-between;padding:12px 14px;background:linear-gradient(135deg,#0369a1,#0e7490);color:white}.kyh-chat-head small{display:block;font-size:11px;opacity:.85}.kyh-chat-head button{border:0;background:#ffffff22;color:white;border-radius:9px;width:34px;height:34px;font-size:17px}
      .kyh-chat-messages{flex:1;overflow:auto;padding:12px;display:flex;flex-direction:column;gap:8px;background:linear-gradient(180deg,#082f49,#0c4a6e)}.kyh-chat-empty{margin:auto;text-align:center;color:#bae6fd;font-size:13px}.kyh-chat-bubble{max-width:84%;padding:9px 11px;border-radius:13px;background:#164e63;align-self:flex-start;white-space:pre-wrap;overflow-wrap:anywhere;font-size:13px}.kyh-chat-bubble.mine{align-self:flex-end;background:#0369a1;color:white}.kyh-chat-time{display:block;font-size:10px;opacity:.65;margin-top:4px;text-align:right}.kyh-chat-compose{display:flex;gap:7px;padding:10px;background:#082f49;border-top:1px solid #38bdf855}.kyh-chat-compose input{flex:1;min-width:0;border:1px solid #38bdf8aa;border-radius:10px;padding:10px;background:#f0f9ff;color:#082f49;font:inherit}.kyh-chat-compose button{border:0;border-radius:10px;padding:0 16px;background:#06b6d4;color:white;font-weight:800}
      #kyhAdminChat{margin-top:18px;padding:14px;border:1px solid #38bdf855;border-radius:14px;background:#082f4933}#kyhAdminChat h3{margin:0 0 10px;color:#7dd3fc}#kyhAdminChatLayout{display:grid;grid-template-columns:minmax(110px, .8fr) minmax(0,1.5fr);gap:10px}#kyhAdminChatList{max-height:330px;overflow:auto;display:flex;flex-direction:column;gap:6px}#kyhAdminChatList button{padding:9px;text-align:left;border:1px solid #38bdf855;border-radius:9px;background:#075985;color:white;font:inherit;font-size:12px;overflow-wrap:anywhere}#kyhAdminChatList button.active{background:#0e7490;border-color:#67e8f9}#kyhAdminChatList .kyh-admin-thread{display:flex;gap:5px;align-items:stretch}#kyhAdminChatList .kyh-admin-thread .kyh-thread-open{flex:1;min-width:0}#kyhAdminChatList .kyh-admin-thread .kyh-thread-delete{background:#991b1b;border-color:#f87171;flex:0 0 auto;padding:6px 9px}#kyhAdminChatForm .kyh-chat-attach,.kyh-chat-attach{display:flex;align-items:center;justify-content:center;min-width:38px;cursor:pointer;font-size:21px;color:#bae6fd}#kyhAdminChatForm input[type=file]{display:none}#kyhAdminChatMessages .kyh-chat-bubble img,.kyh-chat-messages .kyh-chat-bubble img{display:block;max-width:220px;max-height:220px;object-fit:contain;border-radius:9px;margin-top:5px}#kyhAdminChatRoom{min-width:0}#kyhAdminChatMessages{height:250px;overflow:auto;padding:9px;background:#082f49;border-radius:10px;display:flex;flex-direction:column;gap:7px}#kyhAdminChatForm{display:flex;gap:6px;margin-top:7px}#kyhAdminChatForm input{flex:1;min-width:0;padding:9px;border-radius:8px;border:1px solid #38bdf8}#kyhAdminChatForm button,#kyhAdminChatRefresh{border:0;border-radius:8px;padding:8px 12px;background:#0891b2;color:white;font-weight:700}
      @media(max-width:480px){#kyhFloatingRow{gap:6px}#kyhFloatingRow #btnToggleContact,#kyhNativeChatButton{padding:0 10px!important;font-size:12px!important;max-width:calc(50vw - 13px)!important}#kyhChatPanel{right:12px;bottom:calc(70px + env(safe-area-inset-bottom));height:min(480px,calc(100dvh - 100px))}#kyhAdminChatLayout{grid-template-columns:1fr}#kyhAdminChatList{max-height:120px}}
    `; document.head.appendChild(style);

    const messagesEl=document.getElementById('kyhChatMessages');
    const statusEl=document.getElementById('kyhChatStatus');
    let currentAdminChat='';
    function appendMessage(host,msg,adminView=false){
      if(!host || !msg)return;
      const empty=host.querySelector('.kyh-chat-empty'); if(empty)empty.remove();
      const bubble=document.createElement('div'); bubble.className='kyh-chat-bubble'+((adminView?msg.sender==='admin':msg.sender==='customer')?' mine':'');
      if(msg.text){const body=document.createElement('div');body.textContent=msg.text;bubble.appendChild(body);} else if(!msg.imageUrl){const body=document.createElement('div');body.textContent=msg.type==='order'?'ส่งรายละเอียดคำสั่งซื้อ':'';bubble.appendChild(body);}
      if(msg.imageUrl){const image=document.createElement('img');image.src=msg.imageUrl;image.alt='รูปภาพในแชท';image.loading='lazy';image.decoding='async';image.onerror=()=>{image.alt='โหลดรูปภาพไม่สำเร็จ';image.style.display='none';const error=document.createElement('small');error.textContent='ไม่สามารถแสดงรูปภาพนี้ได้';bubble.insertBefore(error,image);};image.addEventListener('click',()=>window.open(msg.imageUrl,'_blank','noopener'));bubble.appendChild(image);}
      const time=document.createElement('small'); time.className='kyh-chat-time'; time.textContent=new Date(msg.createdAt||Date.now()).toLocaleString('th-TH',{hour:'2-digit',minute:'2-digit'}); bubble.appendChild(time); host.appendChild(bubble); host.scrollTop=host.scrollHeight;
    }
    function showCustomerHistory(items){messagesEl.innerHTML=''; if(!items||!items.length){messagesEl.innerHTML='<p class="kyh-chat-empty">สวัสดีครับ 😊 พิมพ์ข้อความเพื่อพูดคุยกับร้านได้เลย</p>';return;} items.forEach(m=>appendMessage(messagesEl,m));}
    function joinCustomer(){if(!window.KYH_CHAT_ID)return;socket.emit('chat:customer_join',window.KYH_CHAT_ID,res=>{if(res&&res.success){statusEl.textContent='พร้อมพูดคุยกับร้าน';showCustomerHistory(res.messages||[])}else statusEl.textContent=(res&&res.error)||'เชื่อมต่อแชทไม่สำเร็จ'});}
    socket.on('connect',()=>{statusEl.textContent='เชื่อมต่อแล้ว';if(!isAdmin)joinCustomer();else refreshAdminChats();});
    socket.on('disconnect',()=>{statusEl.textContent='กำลังเชื่อมต่อใหม่...'});
    socket.on('chat:message',msg=>{if(msg.chatId===window.KYH_CHAT_ID&&!isAdmin){appendMessage(messagesEl,msg);} if(isAdmin&&msg.chatId===currentAdminChat){appendMessage(document.getElementById('kyhAdminChatMessages'),msg,true);}});
    async function submitChatMessage(textInput,fileInput,sendButton){
      const text=textInput.value.trim();
      const file=fileInput.files&&fileInput.files[0];
      if(!text&&!file)return;
      if(sendButton)sendButton.disabled=true;
      try{
        let imageUrl='';
        if(file)imageUrl=await uploadChatImage(file);
        socket.emit('chat:send',{text,imageUrl},res=>{
          if(sendButton)sendButton.disabled=false;
          if(res&&res.success){textInput.value='';fileInput.value='';}
          else alert((res&&res.error)||'ส่งข้อความไม่สำเร็จ กรุณาลองใหม่');
        });
      }catch(err){
        if(sendButton)sendButton.disabled=false;
        alert(err.message||'อัปโหลดรูปไม่สำเร็จ');
      }
    }
    document.getElementById('kyhChatForm').addEventListener('submit',e=>{e.preventDefault();submitChatMessage(document.getElementById('kyhChatInput'),document.getElementById('kyhChatFile'),e.submitter||e.currentTarget.querySelector('button[type=submit]'));});
    function toggleChat(force){const open=typeof force==='boolean'?force:!chatPanel.classList.contains('open');chatPanel.classList.toggle('open',open);chatButton.textContent=open?'✕ ปิดแชท':'💬 แชทสดกับร้าน';if(open){joinCustomer();setTimeout(()=>document.getElementById('kyhChatInput').focus(),80);}}
    chatButton.addEventListener('click',()=>toggleChat());document.getElementById('kyhChatClose').addEventListener('click',()=>toggleChat(false));

    // Admin inbox is visible only in the existing authenticated admin panel.
    const adminBox=document.createElement('section');adminBox.id='kyhAdminChat';adminBox.innerHTML='<h3>💬 กล่องข้อความลูกค้า</h3><button type="button" id="kyhAdminChatRefresh">↻ รีเฟรชห้องแชท</button><div id="kyhAdminChatLayout"><div id="kyhAdminChatList"><p class="kyh-muted">เข้าสู่ระบบแอดมินเพื่อดูแชท</p></div><div id="kyhAdminChatRoom"><p class="kyh-muted">เลือกรายชื่อลูกค้าเพื่อเปิดบทสนทนา</p></div></div>';
    const adminPanel=document.getElementById('kyhAdminPanel');if(adminPanel)adminPanel.appendChild(adminBox);
    function renderAdminMessages(items){const host=document.getElementById('kyhAdminChatMessages');if(!host)return;host.innerHTML='';if(!items.length)host.innerHTML='<p class="kyh-chat-empty">ยังไม่มีข้อความ</p>';else items.forEach(m=>appendMessage(host,m,true));}
    function openAdminChat(chatId){currentAdminChat=chatId;socket.emit('chat:admin_open',chatId,res=>{if(!res||!res.success){alert((res&&res.error)||'เปิดห้องแชทไม่สำเร็จ');return;}document.getElementById('kyhAdminChatRoom').innerHTML='<div id="kyhAdminChatMessages"></div><form id="kyhAdminChatForm"><label class="kyh-chat-attach" for="kyhAdminChatFile" title="แนบรูปภาพ">📷</label><input id="kyhAdminChatFile" type="file" accept="image/*"><input id="kyhAdminChatInput" maxlength="2000" placeholder="ตอบลูกค้า..."><button type="submit">ส่ง</button></form>';renderAdminMessages(res.messages||[]);document.getElementById('kyhAdminChatForm').addEventListener('submit',e=>{e.preventDefault();submitChatMessage(document.getElementById('kyhAdminChatInput'),document.getElementById('kyhAdminChatFile'),e.submitter||e.currentTarget.querySelector('button[type=submit]'));});});}
    function refreshAdminChats(){if(!isAdmin)return;socket.emit('chat:admin_list',res=>{const host=document.getElementById('kyhAdminChatList');if(!host)return;if(!res||!res.success){host.textContent=(res&&res.error)||'โหลดรายการแชทไม่สำเร็จ';return;}host.innerHTML='';if(!res.chats.length){host.innerHTML='<p class="kyh-muted">ยังไม่มีลูกค้าทักเข้ามา</p>';return;}res.chats.forEach(c=>{const row=document.createElement('div');row.className='kyh-admin-thread';const b=document.createElement('button');b.type='button';b.className='kyh-thread-open'+(c.chatId===currentAdminChat?' active':'');const title=document.createElement('b');title.textContent='ลูกค้า '+c.chatId.slice(0,8);const preview=document.createElement('small');preview.style.display='block';preview.textContent=(c.lastMessage||'ยังไม่มีข้อความ').slice(0,70);b.append(title,preview);b.addEventListener('click',()=>openAdminChat(c.chatId));const del=document.createElement('button');del.type='button';del.className='kyh-thread-delete';del.textContent='🗑️';del.title='ลบแชทลูกค้ารายนี้';del.addEventListener('click',()=>{if(!confirm('ยืนยันลบประวัติแชทของลูกค้ารายนี้ทั้งหมด? การลบไม่สามารถย้อนกลับได้'))return;socket.emit('chat:admin_delete',c.chatId,result=>{if(!result||!result.success){alert((result&&result.error)||'ลบแชทไม่สำเร็จ');return;}if(currentAdminChat===c.chatId){currentAdminChat='';document.getElementById('kyhAdminChatRoom').innerHTML='<p class="kyh-muted">ลบแชทแล้ว เลือกรายชื่อลูกค้าเพื่อเปิดบทสนทนา</p>';}refreshAdminChats();});});row.append(b,del);host.appendChild(row);});});}
    document.getElementById('kyhAdminChatRefresh').addEventListener('click',refreshAdminChats);
    socket.on('chat:list_update',()=>refreshAdminChats());
    const oldLogin=loginToServer;
    loginToServer=function(password,silent=false){oldLogin(password,silent);setTimeout(refreshAdminChats,350);};
    const roleObserver=new MutationObserver(()=>{adminBox.style.display=isAdmin?'block':'none';if(isAdmin)refreshAdminChats();else{currentAdminChat='';document.getElementById('kyhAdminChatList').textContent='เข้าสู่ระบบแอดมินเพื่อดูแชท';document.getElementById('kyhAdminChatRoom').textContent='เลือกรายชื่อลูกค้าเพื่อเปิดบทสนทนา';}});
    roleObserver.observe(document.body,{attributes:true,attributeFilter:['class']});adminBox.style.display=isAdmin?'block':'none';
    if(socket.connected)joinCustomer();
  })();

  // Native KiratiYH chat is initialized above; no third-party chat widget is loaded.

})();
