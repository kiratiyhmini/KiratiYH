const socket = io();
let queues = [];
let currentFilter = 'all';
let searchQuery = '';

const queueListEl = document.getElementById('queueList');
const emptyStateEl = document.getElementById('emptyState');
const modalBackdrop = document.getElementById('modalBackdrop');
const queueForm = document.getElementById('queueForm');
const btnOpenModal = document.getElementById('btnOpenModal');
const btnCloseModal = document.getElementById('btnCloseModal');
const btnCancelModal = document.getElementById('btnCancelModal');
const editIdInput = document.getElementById('editId');
const searchInput = document.getElementById('searchInput');
const tabButtons = document.querySelectorAll('.tab-btn');
const toastEl = document.getElementById('toast');
const liveStatus = document.getElementById('liveStatus');

function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  setTimeout(() => toastEl.classList.remove('show'), 2200);
}

function updateStats() {
  const total = queues.length;
  const completed = queues.filter(q => q.status === 'completed').length;
  const pending = total - completed;
  const amount = queues.reduce((sum, q) => sum + (parseFloat(q.amount) || 0), 0);

  document.getElementById('statTotal').textContent = total;
  document.getElementById('statCompleted').textContent = completed;
  document.getElementById('statPending').textContent = pending;
  document.getElementById('statIncome').textContent = '฿' + amount.toLocaleString('th-TH');

  // คำนวณและอัปเดตแถบ Progress Bar
  const percent = total > 0 ? Math.round((completed / total) * 100) : 0;
  document.getElementById('progressText').textContent = `เสร็จแล้ว ${completed} จาก ${total} คิว (${percent}%)`;
  document.getElementById('progressFill').style.width = `${percent}%`;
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

  queueListEl.innerHTML = filtered.map(q => {
    const isDone = q.status === 'completed';
    return `
      <div class="queue-card ${isDone ? 'completed' : 'pending'}">
        <div class="card-top">
          <span class="card-badge">${escapeHtml(q.queueNo)}</span>
          <span class="card-datetime">📅 ${q.date} ⏰ ${q.time} น.</span>
        </div>
        <div class="card-job">${escapeHtml(q.jobTitle)}</div>
        ${q.notes ? `<div class="card-notes">📝 ${escapeHtml(q.notes)}</div>` : ''}
        <div class="card-bottom">
          <div class="amount">฿${(parseFloat(q.amount) || 0).toLocaleString('th-TH')}</div>
          <button class="btn-toggle ${isDone ? 'completed' : 'pending'}" onclick="toggleStatus('${q.id}')">
            ${isDone ? '🟢 เสร็จแล้ว' : '🔴 ยังไม่เสร็จ'}
          </button>
          <div class="card-actions">
            <button class="btn-icon" title="แก้ไข" onclick="openEdit('${q.id}')">✏️</button>
            <button class="btn-icon" title="ลบ" onclick="deleteQueue('${q.id}')">🗑️</button>
          </div>
        </div>
      </div>
    `;
  }).join('');
}

function escapeHtml(str) {
  const d = document.createElement('div');
  d.textContent = str || '';
  return d.innerHTML;
}

/* ================= ระบบสินค้า + Badge + Lightbox + คัดลอก ================= */
let products = JSON.parse(localStorage.getItem('kirati_products') || '[]');

// ใส่สินค้าตัวอย่างเริ่มต้นถ้ายังว่างอยู่ (ลบออกได้)
if (products.length === 0) {
  products = [
    { id: 'p1', name: 'รับฟาร์มด่วน VIP (1 ชม.)', price: '100 บาท', badge: 'ready', image: 'BG.png' },
    { id: 'p2', name: 'แพ็กเหมาเควสต์รายวัน', price: '250 บาท', badge: 'new', image: 'BG.png' }
  ];
}

function saveProducts() {
  localStorage.setItem('kirati_products', JSON.stringify(products));
}

function renderProducts() {
  const grid = document.getElementById('productGrid');
  if (!grid) return;

  const badgeMap = {
    ready: { text: 'พร้อมส่ง', cls: 'badge-ready' },
    new: { text: 'มาใหม่', cls: 'badge-new' },
    booked: { text: 'จองแล้ว', cls: 'badge-booked' }
  };

  grid.innerHTML = products.map(p => {
    const b = badgeMap[p.badge] || badgeMap.ready;
    const safeName = escapeHtml(p.name);
    const safePrice = escapeHtml(p.price);
    return `
      <div class="product-card">
        <div class="product-img-wrap" onclick="openLightbox('${p.image}', '${safeName} (${safePrice})')">
          <span class="product-badge ${b.cls}">${b.text}</span>
          <button class="product-del-btn" title="ลบสินค้า" onclick="event.stopPropagation(); deleteProduct('${p.id}')">✕</button>
          <img src="${p.image}" alt="${safeName}" onerror="this.src='BG.png'">
        </div>
        <div class="product-body">
          <div>
            <div class="product-name">${safeName}</div>
            <div class="product-price">${safePrice}</div>
          </div>
          <button class="btn-copy-order" onclick="copyOrderText('${safeName}', '${safePrice}')">
            📋 คัดลอกสั่งซื้อ
          </button>
        </div>
      </div>
    `;
  }).join('');
}

window.openLightbox = function(src, caption) {
  document.getElementById('lightboxImg').src = src;
  document.getElementById('lightboxCaption').textContent = caption;
  document.getElementById('lightboxBackdrop').classList.add('open');
};

window.closeLightbox = function() {
  document.getElementById('lightboxBackdrop').classList.remove('open');
};

window.copyOrderText = function(name, price) {
  const text = `สนใจสั่งซื้อ: ${name} (${price}) ยังว่างไหมครับ?`;
  navigator.clipboard.writeText(text).then(() => {
    showToast('📋 คัดลอกชื่อสินค้าแล้ว! กดทักแชทวางได้เลย');
    document.getElementById('chatMenu').classList.add('open');
  }).catch(() => {
    showToast('คัดลอก: ' + text);
  });
};

window.deleteProduct = function(id) {
  if (confirm('ลบสินค้ารายการนี้หรือไม่?')) {
    products = products.filter(p => p.id !== id);
    saveProducts();
    renderProducts();
    showToast('🗑️ ลบสินค้าเรียบร้อย');
  }
};

// Modal เพิ่มสินค้า
const prodModal = document.getElementById('productModalBackdrop');
document.getElementById('btnOpenProductModal').onclick = () => prodModal.classList.add('open');
document.getElementById('btnCloseProductModal').onclick = () => prodModal.classList.remove('open');
document.getElementById('btnCancelProductModal').onclick = () => prodModal.classList.remove('open');

document.getElementById('productForm').onsubmit = function(e) {
  e.preventDefault();
  const name = document.getElementById('prodName').value.trim();
  const price = document.getElementById('prodPrice').value.trim();
  const badge = document.getElementById('prodBadge').value;
  const fileInput = document.getElementById('prodImageFile');
  const urlInput = document.getElementById('prodImageUrl').value.trim();

  const addItem = (imgSrc) => {
    products.unshift({ id: 'p-' + Date.now(), name, price, badge, image: imgSrc || 'BG.png' });
    saveProducts();
    renderProducts();
    this.reset();
    prodModal.classList.remove('open');
    showToast('✅ เพิ่มสินค้าเรียบร้อย');
  };

  if (fileInput.files && fileInput.files[0]) {
    const reader = new FileReader();
    reader.onload = ev => addItem(ev.target.result);
    reader.readAsDataURL(fileInput.files[0]);
  } else {
    addItem(urlInput);
  }
};

// ปุ่มเปิด/ปิดเมนูแชทมุมขวาล่าง
document.getElementById('btnToggleChat').onclick = () => {
  document.getElementById('chatMenu').classList.toggle('open');
};

/* ================= Socket.IO Events เดิมทั้งหมด ================= */
socket.on('connect', () => {
  liveStatus.textContent = '● เชื่อมต่อ Real-Time แล้ว';
  liveStatus.style.color = '#10b981';
});

socket.on('disconnect', () => {
  liveStatus.textContent = '● ขาดการเชื่อมต่อ';
  liveStatus.style.color = '#ef4444';
});

socket.on('init_data', data => {
  queues = data;
  updateStats();
  render();
});

socket.on('queue_added', item => {
  queues.unshift(item);
  updateStats();
  render();
  showToast(`⚡ มีคิวใหม่: ${item.queueNo}`);
});

socket.on('status_updated', ({ id, status }) => {
  const item = queues.find(q => q.id === id);
  if (item) {
    item.status = status;
    updateStats();
    render();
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

window.toggleStatus = function(id) {
  if (navigator.vibrate) navigator.vibrate(40);
  socket.emit('toggle_status', id);
};

window.deleteQueue = function(id) {
  if (confirm('คุณต้องการลบคิวนี้หรือไม่?')) {
    socket.emit('delete_queue', id);
  }
};

window.openEdit = function(id) {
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

// เริ่มแสดงผลสินค้าทันทีที่โหลดหน้า
renderProducts();
