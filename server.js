const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const cors = require('cors');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: "*" },
  maxHttpBufferSize: 1e7
});

const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'KB14121414';

// รหัสจาก JSONBin.io
const BIN_ID = process.env.BIN_ID || '6ae61279ffd5d160539b90b5';
const MASTER_KEY = process.env.MASTER_KEY || '$2a$10$uv1IidlkVb0.JjJwB0dd8eu1ir..lJ3sZx/9AqcxOmmxHwi4CnURO';

const DEFAULT_PRODUCT_CATEGORY = 'Lanterns / Bobbers / Halo / ของใช้ทั่วไป';

app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(__dirname, 'public'), {
  // Cache static assets so repeat visits do not download the same files again.
  // HTML stays uncached so deployments and page changes are picked up immediately.
  etag: true,
  lastModified: true,
  maxAge: '7d',
  setHeaders: (res, filePath) => {
    const ext = path.extname(filePath).toLowerCase();
    if (ext === '.html') {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    } else if (ext === '.js' || ext === '.css') {
      res.setHeader('Cache-Control', 'public, max-age=86400');
    } else if (['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg', '.ico'].includes(ext)) {
      res.setHeader('Cache-Control', 'public, max-age=604800');
    } else {
      res.setHeader('Cache-Control', 'public, max-age=3600');
    }
  }
}));

let queues = [];
let currentCoin = '0';
let products = [];
let totalVisitors = 0;
let orders = [];
let chatThreads = [];
let paymentSettings = { qrImageUrl: '', walletNumber: '', walletName: '', bankName: '', accountName: '', accountNumber: '', instructions: '' };
let promoBanners = ['', '', ''];
let storeStatus = { isOpen: true, message: '' };
const RELIC_NAMES = ['Enchant Relic','Exalted Relic','Cosmic Relic','Twisted Relic','Invincible Relic','Song of the Deep','Hex Relic','Sovereign Relic','Crested Relic','Empyrean Relic','Santa Relic','Beach Relic','Tropical Relic','Paradise Relic','Admin Relic','Frightful Relic','Chaotic Relic','Abyssal Relic'];
let relicAvailability = Object.fromEntries(RELIC_NAMES.map(name => [name, true]));

function sanitizeProductForViewer(item) {
  const { adminNote, ...publicProduct } = item || {};
  return { ...publicProduct, stock: Math.max(0, Math.floor(Number(item.stock) || 0)), available: Number(item.stock || 0) > 0 };
}

function emitProductsUpdate() {
  io.to('admins').emit('update_products', products);
  io.to('viewers').emit('update_products', products.map(sanitizeProductForViewer));
}

function sanitizeForViewer(item) {
  return {
    id: item.id,
    queueNo: item.queueNo,
    date: item.date,
    time: item.time,
    jobTitle: item.jobTitle,
    status: item.status
  };
}

app.get('/api/data', (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.json({
    queues: queues.map(sanitizeForViewer),
    coin: currentCoin,
    products: products.map(sanitizeProductForViewer),
    visitors: totalVisitors
  });
});

// ช่องทางบันทึกสินค้าผ่าน HTTP (เสถียรกว่าส่งรูปผ่าน Socket บนมือถือ)
app.post('/api/products', async (req, res) => {
  const { password, category, image, images, name, price, stock } = req.body || {};
  if (password !== ADMIN_PASSWORD) {
    return res.status(403).json({ error: 'Unauthorized' });
  }
  if (!image || !name || !price) {
    return res.status(400).json({ error: 'Missing fields' });
  }

  products.unshift({
    id: 'prod-' + Date.now(),
    category: String(category || DEFAULT_PRODUCT_CATEGORY).trim(),
    image: String(image),
    images: Array.isArray(images) && images.length ? images.slice(0, 3).map(String) : [String(image)],
    name: String(name).trim(),
    price: String(price).trim(),
    stock: Math.max(0, Math.floor(Number(stock) || 0))
  });

  await saveDataToCloud();
  emitProductsUpdate();
  res.json({ success: true, products });
});

// บันทึกลำดับสินค้า (จำกัดสิทธิ์เฉพาะแอดมิน)
app.post('/api/products/reorder', async (req, res) => {
  const { password, productIds } = req.body || {};
  if (password !== ADMIN_PASSWORD) {
    return res.status(403).json({ error: 'Unauthorized' });
  }
  if (!Array.isArray(productIds) || productIds.length !== products.length) {
    return res.status(400).json({ error: 'Invalid product order' });
  }
  const currentIds = new Set(products.map(item => item.id));
  const submittedIds = new Set(productIds);
  if (submittedIds.size !== products.length || productIds.some(id => !currentIds.has(id))) {
    return res.status(400).json({ error: 'Product list mismatch' });
  }

  const byId = new Map(products.map(item => [item.id, item]));
  products = productIds.map(id => byId.get(id));
  await saveDataToCloud();
  emitProductsUpdate();
  res.json({ success: true, products });
});

// ช่องทางแก้ไขสินค้าผ่าน HTTP
app.put('/api/products/:id', async (req, res) => {
  const { password, category, image, images, name, price, stock } = req.body || {};
  const productId = req.params.id;

  if (password !== ADMIN_PASSWORD) {
    return res.status(403).json({ error: 'Unauthorized' });
  }
  if (!name || !price) {
    return res.status(400).json({ error: 'Missing fields' });
  }

  const index = products.findIndex(p => p.id === productId);
  if (index === -1) {
    return res.status(404).json({ error: 'Product not found' });
  }

  products[index] = {
    ...products[index],
    category: String(category || products[index].category || DEFAULT_PRODUCT_CATEGORY).trim(),
    image: image ? String(image) : products[index].image,
    images: Array.isArray(images) ? images.slice(0, 3).map(String) : (products[index].images || [products[index].image]),
    name: String(name).trim(),
    price: String(price).trim(),
    stock: Math.max(0, Math.floor(Number(stock) || 0))
  };

  await saveDataToCloud();
  emitProductsUpdate();
  res.json({ success: true, products });
});


// Public shop status and admin-only manual updates (no scheduled opening hours).
app.get('/api/store-status', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json(storeStatus);
});

app.put('/api/store-status', async (req, res) => {
  const { password, isOpen, message } = req.body || {};
  if (password !== ADMIN_PASSWORD) return res.status(403).json({ error: 'Unauthorized' });
  if (typeof isOpen !== 'boolean') return res.status(400).json({ error: 'Invalid store status' });
  storeStatus = { isOpen, message: String(message || '').trim().slice(0, 180) };
  await saveDataToCloud();
  io.emit('store_status_update', storeStatus);
  res.json({ success: true, storeStatus });
});

// Three editable homepage promotion banners. Images are uploaded to Cloudinary by the admin UI.
app.get('/api/promo-banners', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({ banners: [0, 1, 2].map(i => String(promoBanners[i] || '')) });
});

app.put('/api/promo-banners', async (req, res) => {
  const { password, banners } = req.body || {};
  if (password !== ADMIN_PASSWORD) return res.status(403).json({ error: 'Unauthorized' });
  if (!Array.isArray(banners) || banners.length !== 3) return res.status(400).json({ error: 'ต้องส่งรูปโปรโมชั่นให้ครบ 3 ช่อง' });
  const valid = banners.every(url => typeof url === 'string' && (!url || (/^https:\/\/res\.cloudinary\.com\/[a-zA-Z0-9_-]+\/image\/upload\//i.test(url) && url.length <= 1000)));
  if (!valid) return res.status(400).json({ error: 'ลิงก์รูปโปรโมชั่นไม่ถูกต้อง' });
  promoBanners = banners.map(url => String(url || '').trim());
  await saveDataToCloud();
  res.json({ success: true, banners: promoBanners });
});

// Checkout: manual payment by PromptPay QR or bank transfer; delivery is handled by admin.
app.get('/api/payment-settings', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    qrImageUrl: paymentSettings.qrImageUrl || '',
    walletNumber: paymentSettings.walletNumber || '',
    walletName: paymentSettings.walletName || '',
    bankName: paymentSettings.bankName || '',
    accountName: paymentSettings.accountName || '',
    accountNumber: paymentSettings.accountNumber || '',
    instructions: paymentSettings.instructions || ''
  });
});

app.put('/api/payment-settings', async (req, res) => {
  const { password, qrImageUrl, walletNumber, walletName, bankName, accountName, accountNumber, instructions } = req.body || {};
  if (password !== ADMIN_PASSWORD) return res.status(403).json({ error: 'Unauthorized' });
  paymentSettings = {
    qrImageUrl: String(qrImageUrl || '').trim(),
    walletNumber: String(walletNumber || '').trim(),
    walletName: String(walletName || '').trim(),
    bankName: String(bankName || '').trim(),
    accountName: String(accountName || '').trim(),
    accountNumber: String(accountNumber || '').trim(),
    instructions: String(instructions || '').trim()
  };
  await saveDataToCloud();
  res.json({ success: true, settings: paymentSettings });
});


// CheckSlips async verification. Credentials stay on the server only.
// Required environment variables: CHECKSLIPS_TENANT_ID and CHECKSLIPS_API_KEY.
const slipVerificationLocks = new Set();
const CHECKSLIPS_BASE_URL = 'https://api.checkslips.com/v1';
const CHECKSLIPS_TERMINAL_STATUSES = new Set(['verified', 'flagged', 'rejected', 'failed', 'duplicate']);
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

function checkslipsErrorText(value, depth = 0) {
  if (value == null) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (depth > 4) return '';
  if (Array.isArray(value)) {
    return value.map(item => checkslipsErrorText(item, depth + 1)).filter(Boolean).join('; ');
  }
  if (typeof value === 'object') {
    const preferred = ['message', 'detail', 'error_description', 'description', 'title', 'error', 'errors', 'reason'];
    const parts = preferred
      .filter(key => value[key] !== undefined && value[key] !== null)
      .map(key => checkslipsErrorText(value[key], depth + 1))
      .filter(Boolean);
    if (parts.length) return [...new Set(parts)].join('; ');
    try { return JSON.stringify(value); } catch (_) { return ''; }
  }
  return '';
}

async function checkslipsRequest(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      'X-Tenant-ID': process.env.CHECKSLIPS_TENANT_ID,
      'Authorization': `Bearer ${process.env.CHECKSLIPS_API_KEY}`,
      ...(options.headers || {})
    },
    signal: AbortSignal.timeout(options.timeout || 25000)
  });

  const rawBody = await response.text();
  let body = {};
  if (rawBody) {
    try { body = JSON.parse(rawBody); }
    catch (_) { body = { message: rawBody.slice(0, 500) }; }
  }

  if (!response.ok || body.success !== true || !body.data) {
    const detail = checkslipsErrorText(body.detail) ||
      checkslipsErrorText(body.message) ||
      checkslipsErrorText(body.error) ||
      checkslipsErrorText(body.errors) ||
      `CheckSlips ตอบกลับ HTTP ${response.status}`;
    const error = new Error(`HTTP ${response.status}: ${detail || 'ไม่ระบุรายละเอียด'}`.slice(0, 450));
    error.statusCode = response.status;
    error.providerCode = checkslipsErrorText(body.code || body.error_code).slice(0, 100);
    throw error;
  }
  return body.data;
}

app.post('/api/admin/orders/:id/verify-slip', async (req, res) => {
  if (req.get('x-admin-password') !== ADMIN_PASSWORD) return res.status(403).json({ error: 'Unauthorized' });
  const order = orders.find(item => item.id === req.params.id);
  if (!order) return res.status(404).json({ error: 'ไม่พบออเดอร์นี้' });
  const canResumeCheckslips = order.status === 'paid' && order.paymentVerification?.provider === 'checkslips' &&
    Boolean(order.paymentVerification?.verificationId) && ['processing', 'rejected', 'needs_review', 'error'].includes(order.paymentVerification?.status);
  if (order.status !== 'awaiting_review' && !(order.status === 'paid' && order.paymentVerification?.status === 'manual_confirmed') && !canResumeCheckslips) {
    return res.status(409).json({ error: 'ตรวจสอบได้เฉพาะออเดอร์ที่รอตรวจสอบ หรือออเดอร์ที่เคยตรวจ/ยืนยันด้วยตนเองและมีรายการตรวจเดิมเท่านั้น' });
  }
  if (!['qr', 'bank', 'wallet'].includes(order.paymentMethod)) return res.status(400).json({ error: 'ระบบตรวจอัตโนมัติรองรับ PromptPay QR, บัญชีธนาคาร และ TrueMoney Wallet' });
  if (!process.env.CHECKSLIPS_API_KEY || !process.env.CHECKSLIPS_TENANT_ID) {
    return res.status(503).json({ error: 'กรุณาตั้งค่า CHECKSLIPS_API_KEY และ CHECKSLIPS_TENANT_ID ใน Environment ของเซิร์ฟเวอร์ก่อนใช้งาน' });
  }
  if (slipVerificationLocks.has(order.id)) return res.status(409).json({ error: 'กำลังตรวจสอบสลิปนี้อยู่ กรุณารอสักครู่' });

  slipVerificationLocks.add(order.id);
  try {
    let verificationId = String(order.paymentVerification?.verificationId || '').trim();

    // Upload only once. If an ID already exists, resume GET polling instead of charging another lookup.
    if (!verificationId) {
      const slipResponse = await fetch(order.slipUrl, { signal: AbortSignal.timeout(20000) });
      if (!slipResponse.ok) throw new Error('ดาวน์โหลดรูปสลิปจาก Cloudinary ไม่สำเร็จ');
      const imageBuffer = Buffer.from(await slipResponse.arrayBuffer());
      if (!imageBuffer.length || imageBuffer.length > 5 * 1024 * 1024) throw new Error('ไฟล์สลิปต้องมีขนาดไม่เกิน 5 MB');
      const contentType = String(slipResponse.headers.get('content-type') || 'image/jpeg').split(';')[0];
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(contentType)) throw new Error('รูปสลิปต้องเป็น JPEG, PNG หรือ WebP');
      const extension = contentType === 'image/png' ? 'png' : contentType === 'image/webp' ? 'webp' : 'jpg';
      const form = new FormData();
      form.append('image', new Blob([imageBuffer], { type: contentType }), `slip.${extension}`);
      form.append('match_amount', Number(order.total).toFixed(2));
      form.append('check_duplicate', 'true');
      form.append('receiver_validation_mode', 'tenant');
      form.append('remark', String(order.orderNo || order.id).slice(0, 255));

      const accepted = await checkslipsRequest(`${CHECKSLIPS_BASE_URL}/verify`, { method: 'POST', body: form, timeout: 90000 });
      verificationId = String(accepted.verification_id || '').trim();
      if (!verificationId) throw new Error('CheckSlips ไม่ส่ง verification_id กลับมา จึงยังติดตามผลไม่ได้');
      order.paymentVerification = {
        provider: 'checkslips', status: 'processing', verificationId,
        tenantId: String(process.env.CHECKSLIPS_TENANT_ID),
        expectedAmount: Number(order.total),
        expectedReceiverCommitment: accepted.expected_receiver_commitment || null,
        checkedAt: new Date().toISOString()
      };
      order.updatedAt = new Date().toISOString();
      await saveDataToCloud();
    }

    // Poll the SAME verification ID. Keep it saved if still processing after 60 seconds.
    const startedAt = Date.now();
    let data = null;
    while (Date.now() - startedAt < 60000) {
      data = await checkslipsRequest(`${CHECKSLIPS_BASE_URL}/verify/${encodeURIComponent(verificationId)}`, { method: 'GET', timeout: 20000 });
      if (CHECKSLIPS_TERMINAL_STATUSES.has(String(data.status || '').toLowerCase())) break;
      if (!['pending', 'processing'].includes(String(data.status || '').toLowerCase())) {
        throw new Error(`CheckSlips ส่งสถานะที่ไม่รู้จัก: ${String(data.status || 'ไม่ระบุ')}`);
      }
      await wait(3000);
    }

    if (!data || !CHECKSLIPS_TERMINAL_STATUSES.has(String(data.status || '').toLowerCase())) {
      order.paymentVerification = {
        ...(order.paymentVerification || {}), provider: 'checkslips', status: 'processing', verificationId,
        checkedAt: new Date().toISOString(), message: 'ระบบยังตรวจไม่เสร็จ กดตรวจสลิปอีกครั้งเพื่อติดตามรายการเดิม'
      };
      await saveDataToCloud();
      return res.json({ success: false, pending: true, verification: order.paymentVerification, message: 'กำลังตรวจสอบสลิปอยู่ ระบบบันทึกรหัสไว้แล้ว กดตรวจสลิปอีกครั้งเพื่อติดตามผลเดิมได้เลย' });
    }

    const status = String(data.status || '').toLowerCase();
    const amount = Number(data.amount);
    const amountMatched = data.amount_matches_expected === true && Number.isFinite(amount) &&
      Math.round(amount * 100) === Math.round(Number(order.total) * 100);
    const receiver = data.receiver_assessment || {};
    const paymentAssessment = data.payment_assessment || {};
    const receiverMatched = data.receiver_validation_mode === 'tenant' && receiver.mode === 'tenant' &&
      receiver.status === 'confirmed' && receiver.provider_match === true && data.receiver_match === true;
    const transRef = String(data.trans_ref || '').trim();
    const flags = Array.isArray(data.flags) ? data.flags : [];
    const duplicate = data.is_duplicate === true || status === 'duplicate' ||
      flags.some(flag => String(flag).toUpperCase().includes('DUPLICATE'));
    // Fail closed: both an explicit clean duplicate result and a ready payment assessment are required.
    const duplicateCheckPassed = data.is_duplicate === false && Array.isArray(data.flags) &&
      !flags.some(flag => String(flag).toUpperCase().includes('DUPLICATE'));
    const paymentAssessmentReady = paymentAssessment.ready === true &&
      (!Array.isArray(paymentAssessment.requirements_missing) || paymentAssessment.requirements_missing.length === 0);
    const usedByAnotherOrder = Boolean(transRef) && orders.some(other => other.id !== order.id &&
      other.paymentVerification && other.paymentVerification.provider === 'checkslips' &&
      other.paymentVerification.transRef === transRef && ['paid', 'delivered'].includes(other.status));
    const passed = status === 'verified' && data.authenticity_status === 'verified' &&
      data.bank_record_found === true && data.is_sandbox === false && paymentAssessmentReady &&
      duplicateCheckPassed && !duplicate && !usedByAnotherOrder && amountMatched && receiverMatched && Boolean(transRef);

    const needsReview = !passed && !duplicate && !usedByAnotherOrder &&
      (status === 'flagged' || (status === 'verified' && (!paymentAssessmentReady || !amountMatched || !receiverMatched || !duplicateCheckPassed || !transRef)));
    const verificationStatus = passed ? 'verified' :
      (duplicate || usedByAnotherOrder || ['rejected', 'failed', 'duplicate'].includes(status) ? 'rejected' :
      (needsReview ? 'needs_review' : 'error'));
    const missingRequirements = Array.isArray(paymentAssessment.requirements_missing)
      ? paymentAssessment.requirements_missing.map(value => String(value).slice(0, 100)).slice(0, 20) : [];
    const resultMessage = status === 'flagged'
      ? String(paymentAssessment.summary || receiver.summary || 'CheckSlips ต้องการให้ตรวจสอบหลักฐานเพิ่มเติม')
      : (!paymentAssessmentReady ? String(paymentAssessment.summary || 'เงื่อนไขการรับชำระยังไม่ครบ') :
      (!receiverMatched ? String(receiver.summary || 'ยังยืนยันบัญชีผู้รับของร้านไม่ได้') : ''));

    const verification = {
      ...(order.paymentVerification || {}), provider: 'checkslips', status: verificationStatus,
      verificationId, transRef: transRef.slice(0, 160), amount: Number.isFinite(amount) ? amount : null,
      expectedAmount: Number.isFinite(Number(data.expected_amount)) ? Number(data.expected_amount) : Number(order.total),
      amountMatched, receiverMatched, duplicate: duplicate || usedByAnotherOrder,
      duplicateCheckPassed, paymentAssessmentReady,
      authenticityStatus: String(data.authenticity_status || ''), bankRecordFound: data.bank_record_found === true,
      receiverStatus: String(receiver.status || ''), receiverMode: String(receiver.mode || ''),
      receiverValidationMode: String(data.receiver_validation_mode || ''),
      receiverMatch: data.receiver_match === true,
      receiverName: String(data.receiver_name || '').slice(0, 160),
      senderName: String(data.sender_name || '').slice(0, 160),
      paymentAssessmentStatus: String(paymentAssessment.status || ''),
      paymentAssessmentSummary: String(paymentAssessment.summary || '').slice(0, 300),
      requirementsMissing: missingRequirements,
      receiverSummary: String(receiver.summary || '').slice(0, 300),
      flags: flags.map(flag => String(flag).slice(0, 100)).slice(0, 20),
      transactionDate: String(data.transaction_date || '').slice(0, 80),
      checkedAt: new Date().toISOString(), resultCode: String(data.result_summary?.code || '').slice(0, 100),
      message: passed ? 'CheckSlips ยืนยันสลิป ยอดเงิน และบัญชีผู้รับครบถ้วนแล้ว' :
        (duplicate || usedByAnotherOrder ? 'สลิปนี้ถูกใช้ไปแล้ว ไม่อนุมัติออเดอร์ซ้ำ' :
        (needsReview ? `ต้องตรวจสอบเพิ่มเติม: ${resultMessage}` :
        (status === 'rejected' || status === 'failed' ? 'CheckSlips ไม่ยืนยันสลิปนี้' :
        (!amountMatched ? 'ยอดเงินในสลิปไม่ตรงกับยอดออเดอร์' : 'ข้อมูลยืนยันธุรกรรมไม่ครบถ้วน จึงยังไม่อนุมัติการชำระเงิน'))))
    };
    order.paymentVerification = verification;
    if (passed) {
      order.status = 'paid';
      order.paidAt = verification.checkedAt;
    }
    order.updatedAt = new Date().toISOString();
    await saveDataToCloud();

    const message = verification.message;
    return res.json({ success: passed, needsReview, order: { id: order.id, orderNo: order.orderNo, status: order.status }, verification, message });
  } catch (error) {
    const providerMessage = checkslipsErrorText(error && error.message) || 'กรุณาลองใหม่';
    const providerStatus = Number(error && error.statusCode) || null;
    console.error('[CheckSlips verification error]', {
      status: providerStatus,
      code: error && error.providerCode,
      message: providerMessage
    });
    order.paymentVerification = {
      ...(order.paymentVerification || {}), provider: 'checkslips',
      status: order.paymentVerification?.verificationId ? 'processing' : 'error',
      errorCode: error && error.providerCode ? String(error.providerCode).slice(0, 100) : 'CHECKSLIPS_REQUEST_ERROR',
      errorMessage: providerMessage.slice(0, 300),
      httpStatus: providerStatus,
      checkedAt: new Date().toISOString()
    };
    await saveDataToCloud();
    return res.status(502).json({ error: `เชื่อมต่อ CheckSlips ไม่สำเร็จ${providerStatus ? ` (HTTP ${providerStatus})` : ''}: ${providerMessage.slice(0, 300)}${order.paymentVerification.verificationId ? ' (กดตรวจอีกครั้งเพื่อติดตามรายการเดิม)' : ''}`, verification: order.paymentVerification });
  } finally {
    slipVerificationLocks.delete(order.id);
  }
});


// Coin Fisch orders: customer enters the amount in millions (M).
// Rate: 1 baht per 1M; every complete 50M receives a 15-baht discount.
// Examples: 1M=1, 50M=35, 100M=70, 500M=350.
function calculateCoinOrderPrice(amountM) {
  return Math.round((amountM - 15 * Math.floor(amountM / 50)) * 100) / 100;
}

app.post('/api/coin-orders', async (req, res) => {
  if (!storeStatus.isOpen) return res.status(423).json({ error: storeStatus.message || 'ขณะนี้ร้านปิดรับคำสั่งซื้อชั่วคราว กรุณากลับมาใหม่เมื่อร้านเปิด' });
  const { gameName, amountM: rawAmount, paymentMethod, slipUrl, note, chatId } = req.body || {};
  const amountM = Number(rawAmount);
  if (!gameName || !String(gameName).trim()) {
    return res.status(400).json({ error: 'กรุณากรอกชื่อในเกม' });
  }
  if (!Number.isSafeInteger(amountM) || amountM < 1 || amountM > 1000000) {
    return res.status(400).json({ error: 'จำนวน Coin ต้องเป็นจำนวนเต็มตั้งแต่ 1M ถึง 1,000,000M' });
  }
  if (!['qr', 'wallet', 'bank'].includes(paymentMethod)) {
    return res.status(400).json({ error: 'กรุณาเลือกวิธีชำระเงิน' });
  }
  if (paymentMethod === 'qr' && !paymentSettings.qrImageUrl) {
    return res.status(409).json({ error: 'ร้านค้ายังไม่ได้ตั้งค่ารูป QR PromptPay' });
  }
  if (paymentMethod === 'wallet' && (!paymentSettings.walletNumber || !paymentSettings.walletName)) {
    return res.status(409).json({ error: 'ร้านค้ายังตั้งค่าบัญชี Wallet ไม่ครบ' });
  }
  if (paymentMethod === 'bank' && (!paymentSettings.bankName || !paymentSettings.accountName || !paymentSettings.accountNumber)) {
    return res.status(409).json({ error: 'ร้านค้ายังตั้งค่าข้อมูลบัญชีธนาคารไม่ครบ' });
  }
  if (!slipUrl || !/^https:\/\/res\.cloudinary\.com\//i.test(String(slipUrl))) {
    return res.status(400).json({ error: 'กรุณาแนบสลิปการโอนเงิน' });
  }

  const total = calculateCoinOrderPrice(amountM);
  if (!Number.isFinite(total) || total < 1) {
    return res.status(400).json({ error: 'ยอดชำระไม่ถูกต้อง' });
  }
  const now = new Date().toISOString();
  const order = {
    id: 'ord-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
    orderNo: 'KYH-C' + Date.now().toString().slice(-7),
    orderType: 'coin',
    createdAt: now,
    gameName: String(gameName).trim().slice(0, 100),
    chatId: /^[a-zA-Z0-9_-]{20,80}$/.test(String(chatId || '')) ? String(chatId) : '',
    coinAmountM: amountM,
    coinAmount: amountM * 1000000,
    productId: null,
    productName: 'Coin Fisch',
    quantity: amountM,
    unitPrice: total / amountM,
    total,
    items: [{ productId: null, productName: 'Coin Fisch', quantity: amountM, unitPrice: total / amountM, total, imageUrl: '' }],
    paymentMethod,
    slipUrl: String(slipUrl),
    note: String(note || '').trim().slice(0, 500),
    status: 'awaiting_review',
    deliveryNote: ''
  };

  orders.unshift(order);
  await saveDataToCloud();
  return res.status(201).json({
    success: true,
    order: { orderNo: order.orderNo, status: order.status, total, coinAmountM: amountM }
  });
});


// Fisch Relic orders. Prices are enforced server-side; client prices are never trusted.
const RELIC_PRICES = Object.freeze({
  'Enchant Relic': 0.5, 'Exalted Relic': 2, 'Cosmic Relic': 2, 'Twisted Relic': 6,
  'Invincible Relic': 10, 'Song of the Deep': 9, 'Hex Relic': 6, 'Sovereign Relic': 8,
  'Crested Relic': 8, 'Empyrean Relic': 25, 'Santa Relic': 40, 'Beach Relic': 10,
  'Tropical Relic': 15, 'Paradise Relic': 13, 'Admin Relic': 20, 'Frightful Relic': 50,
  'Chaotic Relic': 7, 'Abyssal Relic': 6
});

app.get('/api/relic-availability', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({ availability: relicAvailability });
});

app.put('/api/relic-availability', async (req, res) => {
  const { password, name, isAvailable } = req.body || {};
  if (password !== ADMIN_PASSWORD) return res.status(403).json({ error: 'Unauthorized' });
  if (!RELIC_NAMES.includes(name) || typeof isAvailable !== 'boolean') return res.status(400).json({ error: 'รายการ Relic หรือสถานะไม่ถูกต้อง' });
  relicAvailability = { ...relicAvailability, [name]: isAvailable };
  await saveDataToCloud();
  io.emit('relic_availability_update', relicAvailability);
  res.json({ success: true, availability: relicAvailability });
});

app.post('/api/relic-orders', async (req, res) => {
  if (!storeStatus.isOpen) return res.status(423).json({ error: storeStatus.message || 'ขณะนี้ร้านปิดรับคำสั่งซื้อชั่วคราว กรุณากลับมาใหม่เมื่อร้านเปิด' });
  const { gameName, items: rawItems, paymentMethod, slipUrl, note, chatId } = req.body || {};
  if (!gameName || !String(gameName).trim()) return res.status(400).json({ error: 'กรุณากรอกชื่อในเกม' });
  if (!Array.isArray(rawItems) || !rawItems.length || rawItems.length > Object.keys(RELIC_PRICES).length) return res.status(400).json({ error: 'กรุณาเลือกรายการ Relic อย่างน้อย 1 ชนิด' });
  const quantities = new Map();
  for (const entry of rawItems) {
    const name = String(entry && entry.name || '');
    const quantity = Number(entry && entry.quantity);
    if (!Object.prototype.hasOwnProperty.call(RELIC_PRICES, name) || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 10000) return res.status(400).json({ error: 'รายการหรือจำนวน Relic ไม่ถูกต้อง' });
    if (relicAvailability[name] === false) return res.status(409).json({ error: `${name} ขณะนี้สินค้าหมดชั่วคราว` });
    quantities.set(name, (quantities.get(name) || 0) + quantity);
    if (quantities.get(name) > 10000) return res.status(400).json({ error: 'จำนวน Relic ต่อชนิดต้องไม่เกิน 10,000 ชิ้น' });
  }
  if (!['qr', 'wallet', 'bank'].includes(paymentMethod)) return res.status(400).json({ error: 'กรุณาเลือกวิธีชำระเงิน' });
  if (paymentMethod === 'qr' && !paymentSettings.qrImageUrl) return res.status(409).json({ error: 'ร้านค้ายังไม่ได้ตั้งค่ารูป QR PromptPay' });
  if (paymentMethod === 'wallet' && (!paymentSettings.walletNumber || !paymentSettings.walletName)) return res.status(409).json({ error: 'ร้านค้ายังตั้งค่าบัญชี Wallet ไม่ครบ' });
  if (paymentMethod === 'bank' && (!paymentSettings.bankName || !paymentSettings.accountName || !paymentSettings.accountNumber)) return res.status(409).json({ error: 'ร้านค้ายังตั้งค่าข้อมูลบัญชีธนาคารไม่ครบ' });
  if (!slipUrl || !/^https:\/\/res\.cloudinary\.com\//i.test(String(slipUrl))) return res.status(400).json({ error: 'กรุณาแนบสลิปการโอนเงิน' });
  const items = Array.from(quantities, ([productName, quantity]) => {
    const unitPrice = RELIC_PRICES[productName];
    return { productId: null, productName, quantity, unitPrice, total: Math.round(unitPrice * quantity * 100) / 100, imageUrl: '' };
  });
  const total = Math.round(items.reduce((sum, item) => sum + item.total, 0) * 100) / 100;
  if (!Number.isFinite(total) || total <= 0) return res.status(400).json({ error: 'ยอดชำระไม่ถูกต้อง' });
  const order = {
    id: 'ord-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
    orderNo: 'KYH-R' + Date.now().toString().slice(-7), orderType: 'relic', createdAt: new Date().toISOString(),
    gameName: String(gameName).trim().slice(0, 100),
    chatId: /^[a-zA-Z0-9_-]{20,80}$/.test(String(chatId || '')) ? String(chatId) : '',
    productId: null, productName: 'Fisch Relic',
    quantity: items.reduce((sum, item) => sum + item.quantity, 0), unitPrice: 0, total, items,
    paymentMethod, slipUrl: String(slipUrl), note: String(note || '').trim().slice(0, 500),
    status: 'awaiting_review', deliveryNote: ''
  };
  orders.unshift(order);
  await saveDataToCloud();
  return res.status(201).json({ success: true, order: { orderNo: order.orderNo, status: order.status, total, items } });
});

app.post('/api/orders', async (req, res) => {
  if (!storeStatus.isOpen) return res.status(423).json({ error: storeStatus.message || 'ขณะนี้ร้านปิดรับคำสั่งซื้อชั่วคราว กรุณากลับมาใหม่เมื่อร้านเปิด' });
  const { gameName, items, productId, quantity, paymentMethod, slipUrl, note, chatId } = req.body || {};
  if (!gameName || !String(gameName).trim()) return res.status(400).json({ error: 'กรุณากรอกชื่อในเกม' });
  const requested = Array.isArray(items) && items.length
    ? items.map(x => ({ productId: String(x.productId || x.id || ''), quantity: Number(x.quantity) }))
    : [{ productId: String(productId || ''), quantity: Number(quantity) }];
  if (!requested.length || requested.length > 50) return res.status(400).json({ error: 'รายการสินค้าไม่ถูกต้อง' });
  const merged = new Map();
  for (const item of requested) {
    if (!item.productId || !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 20) return res.status(400).json({ error: 'จำนวนสินค้าไม่ถูกต้อง' });
    merged.set(item.productId, (merged.get(item.productId) || 0) + item.quantity);
  }
  const orderItems = [];
  for (const [id, qty] of merged) {
    const product = products.find(p => p.id === id);
    if (!product) return res.status(400).json({ error: 'ไม่พบสินค้าบางรายการ กรุณาตรวจสอบตะกร้า' });
    if (qty > 20 || Number(product.stock) < qty) return res.status(409).json({ error: `สินค้า ${product.name} มีสต๊อกไม่เพียงพอ` });
    const unitPrice = Number(String(product.price || '').replace(/[^0-9.]/g, ''));
    if (!Number.isFinite(unitPrice) || unitPrice <= 0) return res.status(400).json({ error: `ราคาสินค้า ${product.name} ไม่ถูกต้อง` });
    orderItems.push({ productId: product.id, productName: product.name, imageUrl: String(product.image || ''), unitPrice, quantity: qty, total: unitPrice * qty });
  }
  if (!['qr', 'wallet', 'bank'].includes(paymentMethod)) return res.status(400).json({ error: 'กรุณาเลือกวิธีชำระเงิน' });
  if (paymentMethod === 'qr' && !paymentSettings.qrImageUrl) return res.status(409).json({ error: 'ร้านค้ายังไม่ได้ตั้งค่ารูป QR PromptPay' });
  if (paymentMethod === 'wallet' && (!paymentSettings.walletNumber || !paymentSettings.walletName)) return res.status(409).json({ error: 'ร้านค้ายังตั้งค่าบัญชีวอลเล็ตไม่ครบ' });
  if (paymentMethod === 'bank' && (!paymentSettings.bankName || !paymentSettings.accountName || !paymentSettings.accountNumber)) return res.status(409).json({ error: 'ร้านค้ายังตั้งค่าข้อมูลบัญชีธนาคารไม่ครบ' });
  if (!slipUrl || !/^https:\/\/res\.cloudinary\.com\//i.test(String(slipUrl))) return res.status(400).json({ error: 'กรุณาแนบสลิปการโอนเงิน' });
  const subtotal = Math.round(orderItems.reduce((sum, item) => sum + item.total, 0) * 100) / 100;
  // ลด 5% เมื่อสั่งสินค้าตั้งแต่ 2 รายการขึ้นไป (นับชนิดสินค้า)
  const discountRate = orderItems.length >= 2 ? 0.05 : 0;
  const discount = Math.round(subtotal * discountRate * 100) / 100;
  const total = Math.round((subtotal - discount) * 100) / 100;
  const order = {
    id: 'ord-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
    orderNo: 'KYH-' + Date.now().toString().slice(-8), createdAt: new Date().toISOString(),
    gameName: String(gameName).trim().slice(0, 100), chatId: /^[a-zA-Z0-9_-]{20,80}$/.test(String(chatId || '')) ? String(chatId) : '', items: orderItems,
    productId: orderItems.length === 1 ? orderItems[0].productId : null,
    productName: orderItems.length === 1 ? orderItems[0].productName : `${orderItems.length} รายการ`,
    unitPrice: orderItems.length === 1 ? orderItems[0].unitPrice : null,
    quantity: orderItems.reduce((sum, item) => sum + item.quantity, 0), subtotal, discountRate, discount, total,
    paymentMethod, slipUrl: String(slipUrl), note: String(note || '').trim().slice(0, 500),
    status: 'awaiting_review', deliveryNote: ''
  };
  orderItems.forEach(item => { const product = products.find(p => p.id === item.productId); product.stock = Math.max(0, Number(product.stock || 0) - item.quantity); });
  orders.unshift(order);
  await saveDataToCloud(); emitProductsUpdate();
  res.status(201).json({ success: true, order: { orderNo: order.orderNo, status: order.status, subtotal, discount, discountRate, total } });
});

app.get('/api/admin/orders', (req, res) => {
  if (req.get('x-admin-password') !== ADMIN_PASSWORD) return res.status(403).json({ error: 'Unauthorized' });
  const ordersWithImages = orders.map(order => ({
    ...order,
    items: (Array.isArray(order.items) ? order.items : [{ productId: order.productId, productName: order.productName, quantity: order.quantity, total: order.total, unitPrice: order.unitPrice, imageUrl: order.imageUrl || '' }]).map(item => {
      const product = products.find(p => String(p.id) === String(item.productId));
      return { ...item, imageUrl: item.imageUrl || String(product && product.image || '') };
    })
  }));
  res.json({ orders: ordersWithImages });
});

app.patch('/api/admin/orders/:id', async (req, res) => {
  if (req.get('x-admin-password') !== ADMIN_PASSWORD) return res.status(403).json({ error: 'Unauthorized' });
  const order = orders.find(item => item.id === req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  const { status, deliveryNote, manualConfirm } = req.body || {};
  if (!['awaiting_review', 'paid', 'delivered', 'rejected'].includes(status)) return res.status(400).json({ error: 'Invalid status' });
  if (status === 'paid' && manualConfirm !== true && !(order.paymentVerification && order.paymentVerification.status === 'verified')) {
    return res.status(400).json({ error: 'ต้องตรวจสอบธุรกรรมผ่านระบบ หรือยืนยันด้วยตนเองหลังตรวจยอดเงินเข้าบัญชีจริง' });
  }
  if (status === 'delivered' && order.status !== 'paid' && order.status !== 'delivered') {
    return res.status(409).json({ error: 'ยังส่งมอบไม่ได้ กรุณายืนยันการรับเงินจริงก่อน' });
  }
  // Coin orders do not consume catalog product stock.
  if (!['coin', 'relic'].includes(order.orderType)) {
    const stockItems = Array.isArray(order.items) ? order.items : [{ productId: order.productId, quantity: order.quantity }];
    if (order.status !== 'rejected' && status === 'rejected' && order.status !== 'delivered') {
      stockItems.forEach(item => { const product = products.find(p => p.id === item.productId); if (product) product.stock = Math.max(0, Number(product.stock || 0) + Number(item.quantity || 0)); });
    }
    if (order.status === 'rejected' && status !== 'rejected') {
      for (const item of stockItems) { const product = products.find(p => p.id === item.productId); if (!product || Number(product.stock || 0) < Number(item.quantity || 0)) return res.status(409).json({ error: `สต๊อก ${item.productName || product?.name || ''} ไม่เพียงพอสำหรับเปิดคำสั่งซื้ออีกครั้ง` }); }
      stockItems.forEach(item => { const product = products.find(p => p.id === item.productId); if (product) product.stock = Math.max(0, Number(product.stock || 0) - Number(item.quantity || 0)); });
    }
  }
  order.status = status;
  if (status === 'paid' && manualConfirm === true && !(order.paymentVerification && order.paymentVerification.status === 'verified')) {
    order.paymentVerification = {
      provider: 'manual_admin',
      status: 'manual_confirmed',
      checkedAt: new Date().toISOString(),
      note: 'แอดมินยืนยันหลังตรวจสอบยอดเงินเข้าบัญชีจริง'
    };
    order.paidAt = new Date().toISOString();
  }
  order.deliveryNote = String(deliveryNote || order.deliveryNote || '').trim().slice(0, 1000);
  order.updatedAt = new Date().toISOString();
  await saveDataToCloud();
  emitProductsUpdate();
  res.json({ success: true, order });
});

app.delete('/api/admin/orders/:id', async (req, res) => {
  if (req.get('x-admin-password') !== ADMIN_PASSWORD) return res.status(403).json({ error: 'Unauthorized' });
  const index = orders.findIndex(item => item.id === req.params.id);
  if (index < 0) return res.status(404).json({ error: 'ไม่พบออเดอร์นี้' });
  const order = orders[index];
  // Orders not yet delivered/rejected still have deducted stock. Rejected orders
  // already restored stock, and delivered orders must not be returned.
  const stockRestored = order.status !== 'delivered' && order.status !== 'rejected';
  if (stockRestored) {
    const stockItems = Array.isArray(order.items) ? order.items : [{ productId: order.productId, quantity: order.quantity }];
    stockItems.forEach(item => {
      const product = products.find(p => String(p.id) === String(item.productId));
      if (product) product.stock = Math.max(0, Number(product.stock || 0) + Number(item.quantity || 0));
    });
  }
  orders.splice(index, 1);
  await saveDataToCloud();
  if (stockRestored) emitProductsUpdate();
  res.json({ success: true, stockRestored });
});

app.get('/queue', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'queue.html'));
});

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

async function loadDataFromCloud() {
  try {
    const response = await fetch(`https://api.jsonbin.io/v3/b/${BIN_ID}/latest`, {
      headers: {
        'X-Master-Key': MASTER_KEY
      }
    });

    if (!response.ok) {
      const errText = await response.text();
      console.error(`[โหลดข้อมูลล้มเหลว] Status: ${response.status} | ข้อความ: ${errText}`);
      return;
    }

    const result = await response.json();
    const records = Array.isArray(result.record) ? result.record : [];

    const coinRecord = records.find(item => item && item.id === '__COIN_STOCK__');
    if (coinRecord && coinRecord.value !== undefined) {
      currentCoin = String(coinRecord.value);
    }

    const productRecord = records.find(item => item && item.id === '__PRODUCTS__');
    if (productRecord && Array.isArray(productRecord.items)) {
      products = productRecord.items.map(item => ({
        ...item,
        stock: Math.max(0, Math.floor(Number(item.stock) || 0)),
        category: item.category || DEFAULT_PRODUCT_CATEGORY,
        images: Array.isArray(item.images) && item.images.length ? item.images.slice(0, 3) : [item.image]
      }));
    }

    const visitRecord = records.find(item => item && item.id === '__VISITOR_COUNT__');
    if (visitRecord && visitRecord.value !== undefined) {
      totalVisitors = Number(visitRecord.value) || 0;
    }
    const ordersRecord = records.find(item => item && item.id === '__ORDERS__');
    if (ordersRecord && Array.isArray(ordersRecord.items)) orders = ordersRecord.items;
    const paymentRecord = records.find(item => item && item.id === '__PAYMENT_SETTINGS__');
    if (paymentRecord && paymentRecord.value) paymentSettings = { ...paymentSettings, ...paymentRecord.value };
    const storeStatusRecord = records.find(item => item && item.id === '__STORE_STATUS__');
    if (storeStatusRecord && storeStatusRecord.value) storeStatus = { isOpen: storeStatusRecord.value.isOpen !== false, message: String(storeStatusRecord.value.message || '').slice(0, 180) };
    const relicAvailabilityRecord = records.find(item => item && item.id === '__RELIC_AVAILABILITY__');
    if (relicAvailabilityRecord && relicAvailabilityRecord.value) relicAvailability = Object.fromEntries(RELIC_NAMES.map(name => [name, relicAvailabilityRecord.value[name] !== false]));
    const chatsRecord = records.find(item => item && item.id === '__CHAT_THREADS__');
    if (chatsRecord && Array.isArray(chatsRecord.items)) chatThreads = chatsRecord.items.slice(-150);
    const promoRecord = records.find(item => item && item.id === '__PROMO_BANNERS__');
    if (promoRecord && Array.isArray(promoRecord.items)) promoBanners = [0, 1, 2].map(i => String(promoRecord.items[i] || '').slice(0, 1000));

    queues = records.filter(
      item =>
        item &&
        item.id !== '__COIN_STOCK__' &&
        item.id !== '__PRODUCTS__' &&
        item.id !== '__VISITOR_COUNT__' &&
        item.id !== '__ORDERS__' &&
        item.id !== '__PAYMENT_SETTINGS__' &&
        item.id !== '__STORE_STATUS__' &&
        item.id !== '__RELIC_AVAILABILITY__' &&
        item.id !== '__CHAT_THREADS__' &&
        item.id !== '__PROMO_BANNERS__'
    );
  } catch (err) {
    console.error('[Network Error ตอนดึงข้อมูล]:', err.message);
  }
}

async function saveDataToCloud() {
  try {
    const payload = [
      { id: '__COIN_STOCK__', value: currentCoin },
      { id: '__PRODUCTS__', items: products },
      { id: '__VISITOR_COUNT__', value: totalVisitors },
      { id: '__ORDERS__', items: orders },
      { id: '__PAYMENT_SETTINGS__', value: paymentSettings },
      { id: '__STORE_STATUS__', value: storeStatus },
      { id: '__RELIC_AVAILABILITY__', value: relicAvailability },
      { id: '__CHAT_THREADS__', items: chatThreads.slice(-150) },
      { id: '__PROMO_BANNERS__', items: promoBanners },
      ...queues
    ];

    const response = await fetch(`https://api.jsonbin.io/v3/b/${BIN_ID}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'X-Master-Key': MASTER_KEY
      },
      body: JSON.stringify(payload)
    });

    if (!response.ok) {
      const errText = await response.text();
      console.error(`[บันทึกข้อมูลล้มเหลว] Status: ${response.status} | ข้อความ: ${errText}`);
    } else {
      console.log(`[บันทึกข้อมูลสำเร็จ] คิว: ${queues.length} | Coin: ${currentCoin} | สินค้า: ${products.length} | เข้าชม: ${totalVisitors}`);
    }
  } catch (err) {
    console.error('[Network Error ตอนบันทึกข้อมูล]:', err.message);
  }
}

function validChatId(value) { return typeof value === 'string' && /^[a-zA-Z0-9_-]{20,80}$/.test(value); }
function getChatThread(chatId) {
  let thread = chatThreads.find(item => item.chatId === chatId);
  if (!thread) {
    thread = { chatId, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), messages: [] };
    chatThreads.push(thread);
  }
  return thread;
}
function publicOrderCard(order) {
  return {
    id: order.id, orderNo: order.orderNo, createdAt: order.createdAt,
    gameName: order.gameName, items: (order.items || []).map(item => ({ productName: item.productName, quantity: item.quantity, total: item.total })),
    total: order.total, status: order.status
  };
}
function chatSummary(thread) {
  const last = thread.messages[thread.messages.length - 1];
  return { chatId: thread.chatId, updatedAt: thread.updatedAt, lastMessage: last ? (last.text || (last.type === 'image' ? 'ส่งรูปภาพ' : last.type === 'order' ? 'ส่งรายละเอียดคำสั่งซื้อ' : '')) : '', messageCount: thread.messages.length };
}

io.on('connection', (socket) => {
  socket.data.isAdmin = false;
  socket.join('viewers');

  socket.on('chat:customer_join', (chatId, callback) => {
    if (!validChatId(chatId)) return callback && callback({ success: false, error: 'รหัสแชทไม่ถูกต้อง' });
    socket.data.chatId = chatId;
    socket.join('chat:' + chatId);
    const thread = getChatThread(chatId);
    if (typeof callback === 'function') callback({ success: true, messages: thread.messages.slice(-100) });
  });

  socket.on('chat:admin_list', (callback) => {
    if (!socket.data.isAdmin) return callback && callback({ success: false, error: 'กรุณาเข้าสู่ระบบแอดมิน' });
    const list = chatThreads.map(chatSummary).sort((a,b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
    if (typeof callback === 'function') callback({ success: true, chats: list });
  });

  socket.on('chat:admin_open', (chatId, callback) => {
    if (!socket.data.isAdmin || !validChatId(chatId)) return callback && callback({ success: false, error: 'ไม่มีสิทธิ์เปิดแชทนี้' });
    socket.data.activeChatId = chatId;
    socket.join('chat:' + chatId);
    const thread = getChatThread(chatId);
    if (typeof callback === 'function') callback({ success: true, messages: thread.messages.slice(-100) });
  });

  socket.on('chat:admin_delete', async (chatId, callback) => {
    if (!socket.data.isAdmin || !validChatId(chatId)) return callback && callback({ success: false, error: 'ไม่มีสิทธิ์ลบแชทนี้' });
    const index = chatThreads.findIndex(item => item.chatId === chatId);
    if (index < 0) return callback && callback({ success: false, error: 'ไม่พบห้องแชทนี้' });
    chatThreads.splice(index, 1);
    await saveDataToCloud();
    io.to('admins').emit('chat:list_update');
    io.to('chat:' + chatId).emit('chat:deleted');
    if (socket.data.activeChatId === chatId) socket.data.activeChatId = null;
    if (typeof callback === 'function') callback({ success: true });
  });

  socket.on('chat:send', async (payload, callback) => {
    try {
      const chatId = socket.data.isAdmin ? socket.data.activeChatId : socket.data.chatId;
      if (!validChatId(chatId) || !payload || typeof payload !== 'object') return callback && callback({ success: false, error: 'กรุณาเปิดห้องแชทก่อน' });
      const text = String(payload.text || '').trim().slice(0, 2000);
      const imageUrl = String(payload.imageUrl || '').trim();
      if (!text && !imageUrl) return callback && callback({ success: false, error: 'ไม่มีข้อความหรือรูปภาพ' });
      if (imageUrl && !/^https:\/\/res\.cloudinary\.com\/[a-zA-Z0-9_-]+\/image\/upload\//i.test(imageUrl)) return callback && callback({ success: false, error: 'ลิงก์รูปภาพไม่ถูกต้อง' });
      const thread = getChatThread(chatId);
      const message = { chatId, id: 'msg-' + Date.now() + '-' + Math.random().toString(36).slice(2,7), sender: socket.data.isAdmin ? 'admin' : 'customer', type: imageUrl ? (text ? 'mixed' : 'image') : 'text', text, imageUrl, createdAt: new Date().toISOString() };
      thread.messages.push(message); thread.messages = thread.messages.slice(-300); thread.updatedAt = message.createdAt;
      await saveDataToCloud();
      io.to('chat:' + chatId).emit('chat:message', message);
      io.to('admins').emit('chat:list_update', chatSummary(thread));
      if (typeof callback === 'function') callback({ success: true, message });
    } catch (error) {
      console.error('chat:send failed:', error);
      if (typeof callback === 'function') callback({ success: false, error: 'บันทึกข้อความไม่สำเร็จ กรุณาลองใหม่' });
    }
  });

  socket.on('chat:send_order', async (orderId, callback) => {
    if (!socket.data.isAdmin || !validChatId(socket.data.activeChatId)) return callback && callback({ success: false, error: 'กรุณาเปิดห้องแชทก่อน' });
    const order = orders.find(item => item.id === String(orderId) && item.chatId === socket.data.activeChatId);
    if (!order) return callback && callback({ success: false, error: 'ไม่พบออเดอร์ของลูกค้าห้องนี้' });
    const thread = getChatThread(socket.data.activeChatId);
    const message = { chatId: socket.data.activeChatId, id: 'msg-' + Date.now() + '-' + Math.random().toString(36).slice(2,7), sender: 'admin', type: 'order', order: publicOrderCard(order), text: 'กรุณาตรวจสอบรายการออเดอร์นี้', createdAt: new Date().toISOString() };
    thread.messages.push(message); thread.messages = thread.messages.slice(-300); thread.updatedAt = message.createdAt;
    await saveDataToCloud(); io.to('chat:' + socket.data.activeChatId).emit('chat:message', message); io.to('admins').emit('chat:list_update', chatSummary(thread));
    if (typeof callback === 'function') callback({ success: true });
  });

  socket.on('chat:order_ack', async (orderId, decision, callback) => {
    const chatId = socket.data.chatId;
    if (!validChatId(chatId) || !['correct', 'change'].includes(decision)) return callback && callback({ success: false, error: 'คำขอไม่ถูกต้อง' });
    const order = orders.find(item => item.id === String(orderId) && item.chatId === chatId);
    if (!order) return callback && callback({ success: false, error: 'ไม่พบออเดอร์' });
    const thread = getChatThread(chatId);
    const message = { chatId, id: 'msg-' + Date.now() + '-' + Math.random().toString(36).slice(2,7), sender: 'customer', type: 'order_ack', orderId: order.id, decision, text: decision === 'correct' ? 'ลูกค้ายืนยันว่าออเดอร์ถูกต้อง' : 'ลูกค้าแจ้งว่าต้องการแก้ไขออเดอร์', createdAt: new Date().toISOString() };
    thread.messages.push(message); thread.messages = thread.messages.slice(-300); thread.updatedAt = message.createdAt;
    await saveDataToCloud(); io.to('chat:' + chatId).emit('chat:message', message); io.to('admins').emit('chat:list_update', chatSummary(thread));
    if (typeof callback === 'function') callback({ success: true });
  });
  socket.emit('init_data', queues.map(sanitizeForViewer));
  socket.emit('update_coin', currentCoin);
  socket.emit('update_products', products.map(sanitizeProductForViewer));
  socket.emit('visitor_count', totalVisitors);
  socket.emit('store_status_update', storeStatus);

  socket.on('register_visit', async () => {
    totalVisitors += 1;
    await saveDataToCloud();
    io.emit('visitor_count', totalVisitors);
  });

  socket.on('admin_login', (password, callback) => {
    if (password === ADMIN_PASSWORD) {
      socket.data.isAdmin = true;
      socket.leave('viewers');
      socket.join('admins');
      socket.emit('init_data', queues);
      socket.emit('update_coin', currentCoin);
      socket.emit('update_products', products);
      socket.emit('store_status_update', storeStatus);
      if (typeof callback === 'function') callback({ success: true });
    } else {
      if (typeof callback === 'function') callback({ success: false });
    }
  });

  socket.on('admin_logout', () => {
    socket.data.isAdmin = false;
    socket.leave('admins');
    socket.join('viewers');
    socket.emit('init_data', queues.map(sanitizeForViewer));
    socket.emit('update_products', products.map(sanitizeProductForViewer));
  });

  socket.on('admin_update_coin', async (newCoin) => {
    if (!socket.data.isAdmin) return;
    currentCoin = String(newCoin).trim() || '0';
    await saveDataToCloud();
    io.emit('update_coin', currentCoin);
  });

  socket.on('admin_add_product', async (newProduct) => {
    if (!socket.data.isAdmin) return;
    if (!newProduct || !newProduct.name || !newProduct.price || !newProduct.image) return;
    products.unshift({
      id: 'prod-' + Date.now(),
      category: String(newProduct.category || DEFAULT_PRODUCT_CATEGORY).trim(),
      image: String(newProduct.image),
      images: Array.isArray(newProduct.images) && newProduct.images.length ? newProduct.images.slice(0, 3).map(String) : [String(newProduct.image)],
      name: String(newProduct.name).trim(),
      price: String(newProduct.price).trim(),
      stock: Math.max(0, Math.floor(Number(newProduct.stock) || 0))
    });
    await saveDataToCloud();
    emitProductsUpdate();
  });

  socket.on('admin_edit_product', async (updatedProduct) => {
    if (!socket.data.isAdmin) return;
    if (!updatedProduct || !updatedProduct.id || !updatedProduct.name || !updatedProduct.price) return;
    const index = products.findIndex(p => p.id === updatedProduct.id);
    if (index !== -1) {
      products[index] = {
        ...products[index],
        category: String(updatedProduct.category || products[index].category || DEFAULT_PRODUCT_CATEGORY).trim(),
        image: updatedProduct.image ? String(updatedProduct.image) : products[index].image,
        images: Array.isArray(updatedProduct.images) ? updatedProduct.images.slice(0, 3).map(String) : (products[index].images || [products[index].image]),
        name: String(updatedProduct.name).trim(),
        price: String(updatedProduct.price).trim(),
        stock: Math.max(0, Math.floor(Number(updatedProduct.stock ?? products[index].stock) || 0))
      };
      await saveDataToCloud();
      emitProductsUpdate();
    }
  });

  socket.on('admin_update_product_stock', async ({ id, stock }) => {
    if (!socket.data.isAdmin || !id) return;
    const product = products.find(p => p.id === id);
    if (!product) return;
    const quantity = Number(stock);
    if (!Number.isInteger(quantity) || quantity < 0) return;
    product.stock = quantity;
    await saveDataToCloud();
    emitProductsUpdate();
  });

  socket.on('admin_update_product_note', async ({ id, note }) => {
    if (!socket.data.isAdmin || !id) return;
    const product = products.find(p => String(p.id) === String(id));
    if (!product) return;
    product.adminNote = String(note ?? '').trim();
    await saveDataToCloud();
    emitProductsUpdate();
  });

  socket.on('admin_delete_product', async (productId) => {
    if (!socket.data.isAdmin) return;
    products = products.filter(p => p.id !== productId);
    await saveDataToCloud();
    emitProductsUpdate();
  });

  socket.on('add_queue', async (newQueue) => {
    if (!socket.data.isAdmin) return;
    queues.unshift(newQueue);
    await saveDataToCloud();

    io.to('admins').emit('queue_added', newQueue);
    io.to('viewers').emit('queue_added', sanitizeForViewer(newQueue));
  });

  socket.on('toggle_status', async (id) => {
    if (!socket.data.isAdmin) return;
    const queue = queues.find(q => q.id === id);
    if (queue) {
      queue.status = queue.status === 'completed' ? 'pending' : 'completed';
      await saveDataToCloud();
      io.emit('status_updated', { id: queue.id, status: queue.status });
    }
  });

  socket.on('update_queue', async (updatedData) => {
    if (!socket.data.isAdmin) return;
    const index = queues.findIndex(q => q.id === updatedData.id);
    if (index !== -1) {
      queues[index] = { ...queues[index], ...updatedData };
      await saveDataToCloud();

      io.to('admins').emit('queue_updated', queues[index]);
      io.to('viewers').emit('queue_updated', sanitizeForViewer(queues[index]));
    }
  });

  socket.on('delete_queue', async (id) => {
    if (!socket.data.isAdmin) return;
    queues = queues.filter(q => q.id !== id);
    await saveDataToCloud();
    io.emit('queue_deleted', id);
  });
});

async function startServer() {
  console.log('--- กำลังเชื่อมต่อ JSONBin.io ---');
  await loadDataFromCloud();
  console.log(`--- โหลดข้อมูลสำเร็จ: คิว ${queues.length} | Coin: ${currentCoin} | สินค้า: ${products.length} | เข้าชม: ${totalVisitors} ---`);

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`เซิร์ฟเวอร์เปิดทำงานแล้วที่ Port ${PORT}`);
  });
}

startServer();
