<!DOCTYPE html>
<html lang="th">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
  <title>ระบบจัดการคิวงาน Real-Time</title>
  <link rel="stylesheet" href="style.css">
  <script src="/socket.io/socket.io.js"></script>

  <style>
    body {
      background: 
        linear-gradient(rgba(15, 23, 42, 0.55), rgba(15, 23, 42, 0.65)),
        url('BG.png') no-repeat center center fixed;
      background-size: cover;
      min-height: 100vh;
    }

    .app-header {
      position: static !important;
      top: auto !important;
    }

    .status-row {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
      margin-top: 4px;
    }

    .visitor-badge {
      font-size: 0.78rem;
      font-weight: 600;
      color: #cbd5e1;
      background: rgba(15, 23, 42, 0.75);
      border: 1px solid #334155;
      padding: 2px 9px;
      border-radius: 999px;
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }

    .monthly-panel{
      margin:18px auto 0;padding:18px;max-width:1100px;
      background:rgba(30, 41, 59, 0.82);backdrop-filter:blur(8px);
      color:#e2e8f0;border:1px solid #334155;border-radius:16px;
      box-shadow:0 8px 22px rgba(0,0,0,.16)
    }
    .monthly-heading{display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap}
    .monthly-heading h2{margin:0 0 5px;font-size:1.15rem;color:#f8fafc}
    .monthly-heading p,.monthly-export-note{margin:0;color:#a8b4c5;font-size:.85rem}
    .monthly-actions{display:flex;align-items:center;gap:9px;flex-wrap:wrap}
    .monthly-actions label{font-size:.9rem;font-weight:600;color:#cbd5e1}
    .monthly-actions input{
      min-height:40px;padding:7px 10px;background:#0f172a;color:#f8fafc;
      border:1px solid #475569;border-radius:9px;font:inherit;color-scheme:dark
    }
    .monthly-actions button{min-height:40px}
    .monthly-stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin:16px 0 12px}
    .monthly-stat{
      padding:13px;background:#0f172a;border:1px solid #26364d;
      border-radius:11px;display:flex;flex-direction:column;gap:7px
    }
    .monthly-stat span{font-size:.82rem;color:#a8b4c5}
    .monthly-stat b{font-size:1.35rem;color:#f1f5f9}
    .monthly-stat.monthly-income b{color:#60a5fa}

    .header-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
    .btn-role{
      padding:8px 14px;border-radius:8px;border:1px solid #475569;
      background:#1e293b;color:#f8fafc;cursor:pointer;font:inherit;font-size:.88rem;font-weight:600
    }
    .btn-role.is-admin{background:#065f46;border-color:#10b981;color:#ecfdf5}
    .admin-only{display:none !important}
    body.admin-mode .admin-only{display:block !important}
    body.admin-mode .btn-primary.admin-only{display:inline-flex !important}
    body.admin-mode .monthly-stat.admin-only{display:flex !important}
    body.admin-mode .stat-card.admin-only{display:
