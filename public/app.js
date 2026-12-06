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

const monthPicker = document.getElementById('monthPicker');
const btnExportMonth = document.getElementById('btnExportMonth');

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
  document.getElementById('monthIncome').textContent = '฿' + income.toLocaleString('th-TH');
}

function exportMonthlyFile() {
  const selectedMonth = monthPicker.value;
  if (!selectedMonth) {
    showToast('กรุณาเลือกเดือนก่อนบันทึกรูปภาพ');
    return;
  }

  // ใช้เฉพาะคิวของเดือนที่เลือก ไม่รวมข้อมูลจากเดือนอื่น
  const monthlyQueues = queues
    .filter(q => (q.date || '').slice(0, 7) === selectedMonth)
    .sort((a, b) => `${a.date || ''} ${a.time || ''}`.localeCompare(`${b.date || ''} ${b.time || ''}`));

  const [year, month] = selectedMonth.split('-');
  const total = monthlyQueues.reduce((sum, q) => sum + (parseFloat(q.amount) || 0), 0);
  const completed = monthlyQueues.filter(q => q.status === 'completed').length;
  const pending = monthlyQueues.length - completed;

  // สร้างรายงาน PNG ความละเอียดสูง ความสูงปรับตามจำนวนคิว
  const canvas = document.createElement('canvas');
  const width = 1200;
  const margin = 64;
  const headerHeight = 300;
  const summaryHeight = 210;
  const tableHeaderHeight = 76;
  const rowHeight = 76;
  const footerHeight = 100;
  const height = margin + headerHeight + summaryHeight + tableHeaderHeight
    + Math.max(monthlyQueues.length, 1) * rowHeight + footerHeight;
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');
  const navy = '#1e293b';
  const deep = '#0f172a';
  const panel = '#243247';
  const border = '#3b4b63';
  const white = '#f8fafc';
  const muted = '#a8b4c5';
  const blue = '#60a5fa';
  const green = '#34d399';
  const red = '#fb7185';

  ctx.fillStyle = deep;
  ctx.fillRect(0, 0, width, height);

  // Header panel
  ctx.fillStyle = navy;
  roundRect(ctx, margin, margin, width - margin * 2, headerHeight - 24, 28);
  ctx.fill();

  ctx.textAlign = 'center';
  ctx.fillStyle = blue;
  ctx.font = 'bold 30px "Noto Sans Thai", "Tahoma", sans-serif';
  ctx.fillText('MONTHLY REPORT', width / 2, margin + 62);

  const monthNames = ['มกราคม','กุมภาพันธ์','มีนาคม','เมษายน','พฤษภาคม','มิถุนายน',
    'กรกฎาคม','สิงหาคม','กันยายน','ตุลาคม','พฤศจิกายน','ธันวาคม'];
  ctx.fillStyle = white;
  ctx.font = 'bold 54px "Noto Sans Thai", "Tahoma", sans-serif';
  ctx.fillText(`${monthNames[Number(month) - 1]} ${year}`, width / 2, margin + 142);

  ctx.fillStyle = muted;
  ctx.font = '26px "Noto Sans Thai", "Tahoma", sans-serif';
  ctx.fillText('สรุปรายได้และรายการคิวประจำเดือน', width / 2, margin + 196);

  ctx.fillStyle = blue;
  ctx.font = 'bold 58px "Noto Sans Thai", "Tahoma", sans-serif';
  ctx.fillText(`฿${total.toLocaleString('th-TH', {maximumFractionDigits: 2})}`, width / 2, margin + 270);

  // Summary cards
  const cardsY = margin + headerHeight;
  const gap = 18;
  const cardW = (width - margin * 2 - gap * 3) / 4;
  const cardData = [
    ['จำนวนคิวทั้งหมด', monthlyQueues.length, white],
    ['เสร็จแล้ว', completed, green],
    ['ยังไม่เสร็จ', pending, red],
    ['ยอดรวม (บาท)', total.toLocaleString('th-TH', {maximumFractionDigits: 2}), blue]
  ];
  cardData.forEach((item, i) => {
    const x = margin + i * (cardW + gap);
    ctx.fillStyle = navy;
    roundRect(ctx, x, cardsY, cardW, summaryHeight - 24, 20);
    ctx.fill();
    ctx.textAlign = 'center';
    ctx.fillStyle = muted;
    ctx.font = '22px "Noto Sans Thai", "Tahoma", sans-serif';
    ctx.fillText(item[0], x + cardW / 2, cardsY + 62);
    ctx.fillStyle = item[2];
    ctx.font = 'bold 36px "Noto Sans Thai", "Tahoma", sans-serif';
    ctx.fillText(String(item[1]), x + cardW / 2, cardsY + 125);
  });

  // Queue table heading
  const tableY = cardsY + summaryHeight;
  ctx.fillStyle = panel;
  roundRect(ctx, margin, tableY, width - margin * 2, tableHeaderHeight, 14);
  ctx.fill();

  const columns = [
    { label: 'เลขคิว', x: margin + 24, align: 'left' },
    { label: 'วันที่ / เวลา', x: margin + 210, align: 'left' },
    { label: 'รายละเอียดงาน', x: margin + 430, align: 'left' },
    { label: 'ยอดเงิน', x: width - margin - 220, align: 'right' },
    { label: 'สถานะ', x: width - margin - 24, align: 'right' }
  ];
  ctx.font = 'bold 22px "Noto Sans Thai", "Tahoma", sans-serif';
  ctx.fillStyle = white;
  columns.forEach(c => {
    ctx.textAlign = c.align;
    ctx.fillText(c.label, c.x, tableY + 47);
  });

  let y = tableY + tableHeaderHeight;
  if (!monthlyQueues.length) {
    ctx.fillStyle = navy;
    roundRect(ctx, margin, y, width - margin * 2, rowHeight, 12);
    ctx.fill();
    ctx.textAlign = 'center';
    ctx.fillStyle = muted;
    ctx.font = '24px "Noto Sans Thai", "Tahoma", sans-serif';
    ctx.fillText('ไม่มีรายการคิวในเดือนนี้', width / 2, y + 47);
    y += rowHeight;
  } else {
    monthlyQueues.forEach((q, index) => {
      ctx.fillStyle = index % 2 === 0 ? navy : '#192638';
      roundRect(ctx, margin, y + 4, width - margin * 2, rowHeight - 8, 12);
      ctx.fill();

      const status = q.status === 'completed' ? 'เสร็จแล้ว' : 'ยังไม่เสร็จ';
      const statusColor = q.status === 'completed' ? green : red;
      const dateTime = `${q.date || '-'}  ${q.time || ''}`;
      const job = String(q.jobTitle || '-').replace(/\s+/g, ' ').slice(0, 28);
      ctx.font = '21px "Noto Sans Thai", "Tahoma", sans-serif';

      ctx.textAlign = 'left';
      ctx.fillStyle = blue;
      ctx.fillText(String(q.queueNo || '-').slice(0, 15), margin + 24, y + 45);
      ctx.fillStyle = muted;
      ctx.fillText(dateTime.slice(0, 23), margin + 210, y + 45);
      ctx.fillStyle = white;
      ctx.fillText(job, margin + 430, y + 45);
      ctx.textAlign = 'right';
      ctx.fillStyle = white;
      ctx.fillText(`฿${(parseFloat(q.amount) || 0).toLocaleString('th-TH', {maximumFractionDigits: 2})}`, width - margin - 220, y + 45);
      ctx.fillStyle = statusColor;
      ctx.fillText(status, width - margin - 24, y + 45);
      y += rowHeight;
    });
  }

  // Footer
  ctx.textAlign = 'center';
  ctx.fillStyle = muted;
  ctx.font = '19px "Noto Sans Thai", "Tahoma", sans-serif';
  ctx.fillText(`สรุปเฉพาะเดือน ${month}/${year} • จำนวน ${monthlyQueues.length} คิว`, width / 2, y + 54);

  function roundRect(context, x, y, w, h, radius) {
    const r = Math.min(radius, w / 2, h / 2);
    context.beginPath();
    context.moveTo(x + r, y);
    context.arcTo(x + w, y, x + w, y + h, r);
    context.arcTo(x + w, y + h, x, y + h, r);
    context.arcTo(x, y + h, x, y, r);
    context.arcTo(x, y, x + w, y, r);
    context.closePath();
  }

  canvas.toBlob(blob => {
    if (!blob) {
      showToast('สร้างรูปภาพไม่สำเร็จ กรุณาลองอีกครั้ง');
      return;
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `ยอดประจำเดือน-${year}-${month}.png`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    showToast(`บันทึกรูปภาพยอดเดือน ${month}/${year} แล้ว`);
  }, 'image/png');
}

if (monthPicker) {
  monthPicker.value = localMonthValue();
  monthPicker.addEventListener('change', updateMonthlySummary);
}
if (btnExportMonth) btnExportMonth.addEventListener('click', exportMonthlyFile);


function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  setTimeout(() => toastEl.classList.remove('show'), 2000);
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
