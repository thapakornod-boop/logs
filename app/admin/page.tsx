'use client'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase'

type Log = {
  id: string
  log_number: number
  employee_id: string
  title: string
  detail: string
  priority: string
  status: string
  image_url: string | null
  created_at: string
  updated_at: string
  employee_name?: string
}

type Comment = {
  id: string
  log_id: string
  admin_id: string
  message: string
  created_at: string
}

const PRIORITY_LABEL: Record<string, string> = {
  low: 'ต่ำ', medium: 'กลาง', high: 'สูง', critical: 'วิกฤต'
}
const PRIORITY_COLOR: Record<string, string> = {
  low: '#22c55e', medium: '#f59e0b', high: '#f97316', critical: '#ef4444'
}
const STATUS_LABEL: Record<string, string> = {
  open: 'รอดำเนินการ', in_progress: 'กำลังดำเนินการ',
  resolved: 'แก้ไขแล้ว', closed: 'ปิดเคส'
}
const STATUS_COLOR: Record<string, string> = {
  open: '#64748b', in_progress: '#3b82f6',
  resolved: '#22c55e', closed: '#475569'
}

export default function AdminPage() {
  const router = useRouter()
  const supabase = createClient()

  const [adminId, setAdminId] = useState('')
  const [adminName, setAdminName] = useState('')
  const [tab, setTab] = useState<'dashboard' | 'logs'>('dashboard')

  // Logs
  const [logs, setLogs] = useState<Log[]>([])
  const [loading, setLoading] = useState(false)
  const [filterStatus, setFilterStatus] = useState('all')
  const [filterPriority, setFilterPriority] = useState('all')
  const [filterDate, setFilterDate] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const PER_PAGE = 10

  // Selected log (detail modal)
  const [selected, setSelected] = useState<Log | null>(null)
  const [comments, setComments] = useState<Comment[]>([])
  const [newComment, setNewComment] = useState('')
  const [sendingComment, setSendingComment] = useState(false)
  const [updatingStatus, setUpdatingStatus] = useState(false)

  // Stats
  const [stats, setStats] = useState({
    total: 0, open: 0, in_progress: 0, resolved: 0, closed: 0
  })

  useEffect(() => {
    const loggedIn = localStorage.getItem('rsm_logged_in')
    const role = localStorage.getItem('rsm_role')
    if (!loggedIn) { router.push('/'); return }
    if (role !== 'admin') { router.push('/scan'); return }
    setAdminId(localStorage.getItem('rsm_employee_id') || '')
    setAdminName(localStorage.getItem('rsm_employee_name') || '')
  }, [])

  useEffect(() => {
    if (adminId) { fetchLogs(); fetchStats() }
  }, [adminId, filterStatus, filterPriority, filterDate, search, page])

  const fetchStats = async () => {
    const { data } = await supabase.from('logs').select('status')
    if (!data) return
    setStats({
      total: data.length,
      open: data.filter(l => l.status === 'open').length,
      in_progress: data.filter(l => l.status === 'in_progress').length,
      resolved: data.filter(l => l.status === 'resolved').length,
      closed: data.filter(l => l.status === 'closed').length,
    })
  }

  const fetchLogs = async () => {
    setLoading(true)
    let query = supabase
      .from('logs')
      .select('*')
      .order('created_at', { ascending: false })

    if (filterStatus !== 'all') query = query.eq('status', filterStatus)
    if (filterPriority !== 'all') query = query.eq('priority', filterPriority)
    if (filterDate) query = query.gte('created_at', filterDate).lte('created_at', filterDate + 'T23:59:59')
    if (search) query = query.or(`employee_id.ilike.%${search}%,title.ilike.%${search}%`)

    const { data } = await query
    if (!data) { setLoading(false); return }

    // join employee name
    const empIds = [...new Set(data.map(l => l.employee_id))]
    const { data: emps } = await supabase
      .from('employees')
      .select('employee_id, name')
      .in('employee_id', empIds)

    const empMap: Record<string, string> = {}
    emps?.forEach(e => { empMap[e.employee_id] = e.name })

    const merged = data.map(l => ({ ...l, employee_name: empMap[l.employee_id] || l.employee_id }))
    setLogs(merged)
    setLoading(false)
  }

  const fetchComments = async (logId: string) => {
    const { data } = await supabase
      .from('log_comments')
      .select('*')
      .eq('log_id', logId)
      .order('created_at', { ascending: true })
    setComments(data || [])
  }

  const openLog = async (log: Log) => {
    setSelected(log)
    await fetchComments(log.id)
  }

  const updateStatus = async (logId: string, status: string) => {
    setUpdatingStatus(true)
    await supabase.from('logs').update({ status, updated_at: new Date().toISOString() }).eq('id', logId)
    setSelected(prev => prev ? { ...prev, status } : null)
    setLogs(prev => prev.map(l => l.id === logId ? { ...l, status } : l))
    await fetchStats()
    setUpdatingStatus(false)
  }

  const sendComment = async () => {
    if (!newComment.trim() || !selected) return
    setSendingComment(true)
    await supabase.from('log_comments').insert({
      log_id: selected.id,
      admin_id: adminId,
      message: newComment.trim()
    })
    setNewComment('')
    await fetchComments(selected.id)
    setSendingComment(false)
  }

  const exportCSV = () => {
    const rows = [
      ['LOG#', 'employee_id', 'ชื่อ', 'หัวข้อ', 'priority', 'status', 'วันที่'],
      ...logs.map(l => [
        `LOG-${l.log_number}`, l.employee_id, l.employee_name || '',
        l.title, PRIORITY_LABEL[l.priority], STATUS_LABEL[l.status],
        new Date(l.created_at).toLocaleString('th-TH')
      ])
    ]
    const csv = rows.map(r => r.map(c => `"${c}"`).join(',')).join('\n')
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a'); a.href = url; a.download = 'logs.csv'; a.click()
  }

  const handleLogout = () => { localStorage.clear(); router.push('/') }

  const formatDate = (iso: string) =>
    new Date(iso).toLocaleDateString('th-TH', {
      day: 'numeric', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit'
    })

  const timeAgo = (iso: string) => {
    const diff = Date.now() - new Date(iso).getTime()
    const m = Math.floor(diff / 60000)
    if (m < 60) return `${m} นาที`
    const h = Math.floor(m / 60)
    if (h < 24) return `${h} ชม.`
    return `${Math.floor(h / 24)} วัน`
  }

  const paginated = logs.slice((page - 1) * PER_PAGE, page * PER_PAGE)
  const totalPages = Math.ceil(logs.length / PER_PAGE)

  return (
    <>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Sarabun:wght@300;400;500;600;700&family=IBM+Plex+Mono:wght@400;500;600&display=swap');
        *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
        body { font-family: 'Sarabun', sans-serif; background: #080b12; color: #e2e8f0; }

        .root { min-height: 100vh; display: flex; background: #080b12; }
        .root::before {
          content: '';
          position: fixed; inset: 0;
          background-image:
            linear-gradient(rgba(56,189,248,0.03) 1px, transparent 1px),
            linear-gradient(90deg, rgba(56,189,248,0.03) 1px, transparent 1px);
          background-size: 48px 48px;
          pointer-events: none; z-index: 0;
        }

        /* Sidebar */
        .sidebar {
          position: fixed; top: 0; left: 0; bottom: 0; width: 240px;
          background: rgba(10,14,26,0.97);
          border-right: 1px solid rgba(56,189,248,0.08);
          display: flex; flex-direction: column; padding: 24px 0; z-index: 10;
        }
        .sidebar-logo {
          padding: 0 20px 24px;
          border-bottom: 1px solid rgba(255,255,255,0.05);
          margin-bottom: 16px;
        }
        .sidebar-logo img { height: 32px; object-fit: contain; filter: brightness(1.3); }
        .sidebar-badge {
          display: inline-flex; align-items: center; gap: 5px;
          background: rgba(239,68,68,0.08);
          border: 1px solid rgba(239,68,68,0.2);
          border-radius: 20px; padding: 3px 10px;
          font-size: 10px; font-family: 'IBM Plex Mono', monospace;
          color: #f87171; margin-top: 8px;
        }
        .dot-red {
          width: 5px; height: 5px; border-radius: 50%; background: #f87171;
          animation: blink 2s ease-in-out infinite;
        }
        @keyframes blink { 0%,100%{opacity:1} 50%{opacity:0.2} }

        .nav-item {
          display: flex; align-items: center; gap: 12px;
          padding: 11px 20px; margin: 2px 10px;
          border-radius: 12px; cursor: pointer;
          font-size: 14px; font-weight: 500; color: #475569;
          transition: all 0.15s; border: none; background: none;
          width: calc(100% - 20px); text-align: left;
        }
        .nav-item:hover { background: rgba(255,255,255,0.04); color: #94a3b8; }
        .nav-item.active {
          background: rgba(239,68,68,0.08); color: #f87171;
          border: 1px solid rgba(239,68,68,0.18);
        }

        .sidebar-bottom {
          margin-top: auto; padding: 16px 10px 0;
          border-top: 1px solid rgba(255,255,255,0.05);
        }
        .user-card {
          display: flex; align-items: center; gap: 10px; padding: 10px;
          border-radius: 12px; background: rgba(255,255,255,0.03); margin-bottom: 8px;
        }
        .avatar {
          width: 34px; height: 34px; border-radius: 50%;
          background: linear-gradient(135deg, #ef4444, #dc2626);
          display: flex; align-items: center; justify-content: center;
          font-size: 14px; font-weight: 700; color: #fff; flex-shrink: 0;
        }
        .user-name { font-size: 13px; font-weight: 600; color: #cbd5e1; }
        .user-id { font-size: 11px; color: #475569; font-family: 'IBM Plex Mono', monospace; }
        .user-role {
          font-size: 10px; color: #f87171;
          background: rgba(239,68,68,0.1); border-radius: 4px;
          padding: 1px 6px; display: inline-block; margin-top: 2px;
        }
        .btn-logout {
          width: 100%; padding: 9px;
          background: rgba(239,68,68,0.08);
          border: 1px solid rgba(239,68,68,0.15);
          border-radius: 10px; color: #f87171;
          font-size: 13px; font-family: 'Sarabun', sans-serif;
          cursor: pointer; transition: all 0.15s;
        }
        .btn-logout:hover { background: rgba(239,68,68,0.15); }

        /* Main */
        .main {
          margin-left: 240px; flex: 1; padding: 32px;
          position: relative; z-index: 1;
        }
        .page-header {
          display: flex; align-items: flex-start;
          justify-content: space-between; margin-bottom: 28px; gap: 16px;
        }
        .page-title { font-size: 24px; font-weight: 700; color: #f1f5f9; letter-spacing: -0.02em; }
        .page-sub { font-size: 13px; color: #475569; margin-top: 4px; }
        .btn-export {
          display: flex; align-items: center; gap: 7px;
          padding: 10px 18px; border-radius: 12px;
          border: 1px solid rgba(56,189,248,0.2);
          background: rgba(56,189,248,0.06);
          color: #38bdf8; font-size: 13px; font-weight: 600;
          font-family: 'Sarabun', sans-serif; cursor: pointer;
          transition: all 0.15s; white-space: nowrap;
        }
        .btn-export:hover { background: rgba(56,189,248,0.12); }

        /* Stats */
        .stats-grid {
          display: grid;
          grid-template-columns: repeat(5, 1fr);
          gap: 12px; margin-bottom: 24px;
        }
        .stat-card {
          background: rgba(15,20,35,0.9);
          border: 1px solid rgba(56,189,248,0.08);
          border-radius: 16px; padding: 18px 16px;
          backdrop-filter: blur(20px);
        }
        .stat-label { font-size: 11px; color: #475569; font-family: 'IBM Plex Mono', monospace; margin-bottom: 8px; }
        .stat-value { font-size: 28px; font-weight: 700; color: #f1f5f9; line-height: 1; }
        .stat-sub { font-size: 11px; color: #334155; margin-top: 4px; }

        /* Filters */
        .filters {
          display: grid;
          grid-template-columns: 1fr 1fr 1fr 2fr;
          gap: 10px; margin-bottom: 16px;
        }
        .sel, .date-inp, .search-inp {
          background: rgba(255,255,255,0.03);
          border: 1px solid rgba(255,255,255,0.08);
          border-radius: 12px; padding: 10px 14px;
          color: #e2e8f0; font-size: 13px;
          font-family: 'Sarabun', sans-serif;
          outline: none; width: 100%;
          transition: border-color 0.2s;
        }
        .sel:focus, .date-inp:focus, .search-inp:focus {
          border-color: rgba(56,189,248,0.4);
        }
        .sel option { background: #0f1423; }

        /* Table */
        .table-wrap {
          background: rgba(15,20,35,0.9);
          border: 1px solid rgba(56,189,248,0.08);
          border-radius: 20px; overflow: hidden;
          backdrop-filter: blur(20px);
        }
        table { width: 100%; border-collapse: collapse; }
        th {
          padding: 14px 16px; text-align: left;
          font-size: 11px; font-weight: 600; color: #475569;
          font-family: 'IBM Plex Mono', monospace;
          letter-spacing: 0.06em; text-transform: uppercase;
          border-bottom: 1px solid rgba(255,255,255,0.05);
          white-space: nowrap;
        }
        td {
          padding: 14px 16px;
          border-bottom: 1px solid rgba(255,255,255,0.04);
          font-size: 13px; vertical-align: middle;
        }
        tr:last-child td { border-bottom: none; }
        tr:hover td { background: rgba(255,255,255,0.02); }
        tr { cursor: pointer; }

        .log-id {
          font-family: 'IBM Plex Mono', monospace;
          font-size: 12px; color: #38bdf8; font-weight: 600;
        }
        .badge {
          display: inline-flex; align-items: center;
          padding: 3px 10px; border-radius: 20px;
          font-size: 11px; font-weight: 600; white-space: nowrap;
        }
        .title-cell { max-width: 280px; }
        .title-text {
          font-size: 13px; font-weight: 600; color: #f1f5f9;
          white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
        }
        .reporter { font-size: 13px; color: #94a3b8; }
        .time-ago { font-size: 12px; color: #475569; font-family: 'IBM Plex Mono', monospace; }
        .time-urgent { color: #ef4444; font-weight: 600; }

        /* Pagination */
        .pagination {
          display: flex; align-items: center; justify-content: space-between;
          padding: 16px 20px;
          border-top: 1px solid rgba(255,255,255,0.05);
        }
        .page-info { font-size: 12px; color: #475569; }
        .page-btns { display: flex; gap: 6px; }
        .page-btn {
          width: 32px; height: 32px; border-radius: 8px;
          border: 1px solid rgba(255,255,255,0.08);
          background: transparent; color: #64748b;
          font-size: 13px; cursor: pointer; transition: all 0.15s;
          display: flex; align-items: center; justify-content: center;
          font-family: 'IBM Plex Mono', monospace;
        }
        .page-btn:hover { background: rgba(255,255,255,0.05); color: #94a3b8; }
        .page-btn.active {
          background: rgba(14,165,233,0.15); color: #38bdf8;
          border-color: rgba(14,165,233,0.3);
        }
        .page-btn:disabled { opacity: 0.3; cursor: not-allowed; }

        /* Modal */
        .modal-overlay {
          position: fixed; inset: 0;
          background: rgba(0,0,0,0.7);
          backdrop-filter: blur(4px);
          z-index: 50;
          display: flex; align-items: center; justify-content: center;
          padding: 20px;
        }
        .modal {
          background: #0f1423;
          border: 1px solid rgba(56,189,248,0.15);
          border-radius: 24px;
          width: 100%; max-width: 640px;
          max-height: 90vh;
          overflow-y: auto;
          box-shadow: 0 24px 80px rgba(0,0,0,0.8);
        }
        .modal-header {
          padding: 24px 24px 16px;
          border-bottom: 1px solid rgba(255,255,255,0.06);
          display: flex; align-items: flex-start;
          justify-content: space-between; gap: 12px;
          position: sticky; top: 0;
          background: #0f1423; z-index: 1;
        }
        .modal-title { font-size: 18px; font-weight: 700; color: #f1f5f9; }
        .modal-log-id {
          font-size: 12px; color: #38bdf8;
          font-family: 'IBM Plex Mono', monospace; margin-bottom: 4px;
        }
        .btn-close {
          background: rgba(255,255,255,0.05);
          border: none; border-radius: 8px;
          width: 32px; height: 32px;
          color: #64748b; cursor: pointer;
          font-size: 16px; flex-shrink: 0;
          display: flex; align-items: center; justify-content: center;
          transition: all 0.15s;
        }
        .btn-close:hover { background: rgba(255,255,255,0.1); color: #94a3b8; }
        .modal-body { padding: 20px 24px; }
        .modal-section { margin-bottom: 20px; }
        .modal-label {
          font-size: 11px; color: #475569;
          font-family: 'IBM Plex Mono', monospace;
          text-transform: uppercase; letter-spacing: 0.08em;
          margin-bottom: 8px;
        }
        .modal-text { font-size: 14px; color: #cbd5e1; line-height: 1.6; }
        .modal-img {
          width: 100%; border-radius: 12px;
          object-fit: contain; max-height: 240px;
        }
        .modal-meta {
          display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 16px;
        }

        /* Status selector */
        .status-grid {
          display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px;
        }
        .status-btn {
          padding: 9px 6px; border-radius: 10px;
          border: 1px solid rgba(255,255,255,0.07);
          background: rgba(255,255,255,0.02);
          color: #64748b; font-size: 12px;
          font-family: 'Sarabun', sans-serif;
          cursor: pointer; transition: all 0.15s; text-align: center;
        }
        .status-btn.selected {
          border-color: var(--sc);
          background: color-mix(in srgb, var(--sc) 12%, transparent);
          color: var(--sc); font-weight: 600;
        }

        /* Comments */
        .comment-list { display: flex; flex-direction: column; gap: 10px; margin-bottom: 14px; }
        .comment-item {
          background: rgba(255,255,255,0.03);
          border: 1px solid rgba(255,255,255,0.07);
          border-radius: 12px; padding: 12px 14px;
        }
        .comment-header {
          display: flex; align-items: center;
          justify-content: space-between; margin-bottom: 6px;
        }
        .comment-author {
          font-size: 12px; font-weight: 600; color: #38bdf8;
          font-family: 'IBM Plex Mono', monospace;
        }
        .comment-time { font-size: 11px; color: #334155; }
        .comment-text { font-size: 13px; color: #94a3b8; line-height: 1.5; }
        .comment-input-wrap {
          display: flex; gap: 8px;
        }
        .comment-inp {
          flex: 1; background: rgba(255,255,255,0.03);
          border: 1px solid rgba(255,255,255,0.08);
          border-radius: 12px; padding: 10px 14px;
          color: #e2e8f0; font-size: 13px;
          font-family: 'Sarabun', sans-serif;
          outline: none; transition: border-color 0.2s;
        }
        .comment-inp:focus { border-color: rgba(56,189,248,0.4); }
        .btn-send {
          padding: 10px 18px; border-radius: 12px;
          border: none;
          background: linear-gradient(135deg, #0ea5e9, #2563eb);
          color: #fff; font-size: 13px; font-weight: 600;
          font-family: 'Sarabun', sans-serif;
          cursor: pointer; white-space: nowrap;
          transition: opacity 0.15s;
        }
        .btn-send:disabled { opacity: 0.5; cursor: not-allowed; }

        .empty-state {
          text-align: center; padding: 60px 20px; color: #334155;
        }
        .empty-icon { font-size: 40px; margin-bottom: 12px; }

        @keyframes spin { to { transform: rotate(360deg); } }
        .spinner {
          width: 16px; height: 16px;
          border: 2px solid rgba(255,255,255,0.3);
          border-top-color: #fff; border-radius: 50%;
          animation: spin 0.7s linear infinite;
        }
        .loading-row {
          display: flex; align-items: center; justify-content: center;
          padding: 60px; gap: 10px; color: #475569;
        }

        /* Dashboard cards */
        .dash-grid {
          display: grid;
          grid-template-columns: repeat(2, 1fr);
          gap: 16px; margin-top: 24px;
        }
        .dash-card {
          background: rgba(15,20,35,0.9);
          border: 1px solid rgba(56,189,248,0.08);
          border-radius: 20px; padding: 24px;
        }
        .dash-card-title {
          font-size: 13px; font-weight: 600; color: #64748b;
          font-family: 'IBM Plex Mono', monospace;
          text-transform: uppercase; letter-spacing: 0.06em;
          margin-bottom: 16px;
        }
        .bar-row { display: flex; align-items: center; gap: 10px; margin-bottom: 10px; }
        .bar-label { font-size: 13px; color: #94a3b8; width: 120px; flex-shrink: 0; }
        .bar-track {
          flex: 1; height: 8px; background: rgba(255,255,255,0.05);
          border-radius: 4px; overflow: hidden;
        }
        .bar-fill { height: 100%; border-radius: 4px; transition: width 0.5s; }
        .bar-count { font-size: 12px; color: #475569; font-family: 'IBM Plex Mono', monospace; width: 28px; text-align: right; }

        @media (max-width: 1024px) {
          .stats-grid { grid-template-columns: repeat(3, 1fr); }
          .filters { grid-template-columns: 1fr 1fr; }
        }
        @media (max-width: 768px) {
          .sidebar { display: none; }
          .main { margin-left: 0; padding: 20px 16px; }
          .stats-grid { grid-template-columns: repeat(2, 1fr); }
        }
      `}</style>

      <div className="root">
        {/* Sidebar */}
        <aside className="sidebar">
          <div className="sidebar-logo">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="https://i.postimg.cc/RVy6cmjv/RSM-group-logo-outline-1.png" alt="RSM" />
            <div className="sidebar-badge">
              <span className="dot-red" /> ADMIN PANEL
            </div>
          </div>

          <button className={`nav-item ${tab === 'dashboard' ? 'active' : ''}`} onClick={() => setTab('dashboard')}>
            <span style={{ fontSize: 16 }}>📊</span> Dashboard
          </button>
          <button className={`nav-item ${tab === 'logs' ? 'active' : ''}`} onClick={() => setTab('logs')}>
            <span style={{ fontSize: 16 }}>📋</span> จัดการเคสทั้งหมด
          </button>

          <div className="sidebar-bottom">
            <div className="user-card">
              <div className="avatar">{adminName.charAt(0)}</div>
              <div>
                <div className="user-name">{adminName}</div>
                <div className="user-id">{adminId}</div>
                <div className="user-role">ADMIN</div>
              </div>
            </div>
            <button className="btn-logout" onClick={handleLogout}>ออกจากระบบ</button>
          </div>
        </aside>

        {/* Main */}
        <main className="main">

          {/* ── DASHBOARD ── */}
          {tab === 'dashboard' && (
            <>
              <div className="page-header">
                <div>
                  <div className="page-title">Dashboard</div>
                  <div className="page-sub">ภาพรวมสถานะเคสทั้งหมดในระบบ</div>
                </div>
              </div>

              <div className="stats-grid">
                {[
                  { label: 'ทั้งหมด', value: stats.total, color: '#38bdf8', sub: 'เคส' },
                  { label: 'รอดำเนินการ', value: stats.open, color: '#64748b', sub: 'เคส' },
                  { label: 'กำลังดำเนินการ', value: stats.in_progress, color: '#3b82f6', sub: 'เคส' },
                  { label: 'แก้ไขแล้ว', value: stats.resolved, color: '#22c55e', sub: 'เคส' },
                  { label: 'ปิดเคส', value: stats.closed, color: '#475569', sub: 'เคส' },
                ].map(s => (
                  <div className="stat-card" key={s.label}>
                    <div className="stat-label">{s.label}</div>
                    <div className="stat-value" style={{ color: s.color }}>{s.value}</div>
                    <div className="stat-sub">{s.sub}</div>
                  </div>
                ))}
              </div>

              <div className="dash-grid">
                {/* Status breakdown */}
                <div className="dash-card">
                  <div className="dash-card-title">สัดส่วนตามสถานะ</div>
                  {[
                    { label: 'รอดำเนินการ', count: stats.open, color: '#64748b' },
                    { label: 'กำลังดำเนินการ', count: stats.in_progress, color: '#3b82f6' },
                    { label: 'แก้ไขแล้ว', count: stats.resolved, color: '#22c55e' },
                    { label: 'ปิดเคส', count: stats.closed, color: '#475569' },
                  ].map(b => (
                    <div className="bar-row" key={b.label}>
                      <div className="bar-label">{b.label}</div>
                      <div className="bar-track">
                        <div
                          className="bar-fill"
                          style={{
                            width: stats.total ? `${(b.count / stats.total) * 100}%` : '0%',
                            background: b.color
                          }}
                        />
                      </div>
                      <div className="bar-count">{b.count}</div>
                    </div>
                  ))}
                </div>

                {/* Recent open */}
                <div className="dash-card">
                  <div className="dash-card-title">เคสที่รอดำเนินการล่าสุด</div>
                  {logs.filter(l => l.status === 'open').slice(0, 5).map(l => (
                    <div
                      key={l.id}
                      style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, cursor: 'pointer' }}
                      onClick={() => { setTab('logs'); openLog(l) }}
                    >
                      <div>
                        <div style={{ fontSize: 13, color: '#f1f5f9', fontWeight: 600 }}>{l.title}</div>
                        <div style={{ fontSize: 11, color: '#475569', fontFamily: 'IBM Plex Mono, monospace' }}>
                          LOG-{l.log_number} · {l.employee_name}
                        </div>
                      </div>
                      <span
                        className="badge"
                        style={{
                          background: `color-mix(in srgb, ${PRIORITY_COLOR[l.priority]} 12%, transparent)`,
                          color: PRIORITY_COLOR[l.priority],
                          border: `1px solid color-mix(in srgb, ${PRIORITY_COLOR[l.priority]} 25%, transparent)`
                        }}
                      >
                        {PRIORITY_LABEL[l.priority]}
                      </span>
                    </div>
                  ))}
                  {logs.filter(l => l.status === 'open').length === 0 && (
                    <div style={{ fontSize: 13, color: '#334155', textAlign: 'center', padding: '20px 0' }}>
                      ไม่มีเคสค้างอยู่ 🎉
                    </div>
                  )}
                </div>
              </div>
            </>
          )}

          {/* ── LOGS ── */}
          {tab === 'logs' && (
            <>
              <div className="page-header">
                <div>
                  <div className="page-title">จัดการเคสทั้งหมด</div>
                  <div className="page-sub">ภาพรวมและรายการคำขอรับบริการจากผู้ใช้งานทั้งหมดในระบบ</div>
                </div>
                <button className="btn-export" onClick={exportCSV}>⬇ Export CSV</button>
              </div>

              {/* Filters */}
              <div className="filters">
                <select className="sel" value={filterStatus} onChange={e => { setFilterStatus(e.target.value); setPage(1) }}>
                  <option value="all">สถานะ: ทั้งหมด</option>
                  <option value="open">รอดำเนินการ</option>
                  <option value="in_progress">กำลังดำเนินการ</option>
                  <option value="resolved">แก้ไขแล้ว</option>
                  <option value="closed">ปิดเคส</option>
                </select>
                <select className="sel" value={filterPriority} onChange={e => { setFilterPriority(e.target.value); setPage(1) }}>
                  <option value="all">ความสำคัญ: ทั้งหมด</option>
                  <option value="low">ต่ำ</option>
                  <option value="medium">กลาง</option>
                  <option value="high">สูง</option>
                  <option value="critical">วิกฤต</option>
                </select>
                <input
                  className="date-inp"
                  type="date"
                  value={filterDate}
                  onChange={e => { setFilterDate(e.target.value); setPage(1) }}
                />
                <input
                  className="search-inp"
                  placeholder="🔍 ค้นหา ID, ชื่อผู้แจ้ง, หัวข้อ..."
                  value={search}
                  onChange={e => { setSearch(e.target.value); setPage(1) }}
                />
              </div>

              {/* Table */}
              <div className="table-wrap">
                {loading ? (
                  <div className="loading-row">
                    <div className="spinner" style={{ borderColor: 'rgba(56,189,248,0.3)', borderTopColor: '#38bdf8' }} />
                    กำลังโหลด...
                  </div>
                ) : paginated.length === 0 ? (
                  <div className="empty-state">
                    <div className="empty-icon">📭</div>
                    <div>ไม่พบเคสที่ตรงกัน</div>
                  </div>
                ) : (
                  <table>
                    <thead>
                      <tr>
                        <th>ID</th>
                        <th>ความสำคัญ</th>
                        <th>สถานะ</th>
                        <th>หัวข้อ</th>
                        <th>ผู้แจ้ง</th>
                        <th>ระยะเวลารอ</th>
                      </tr>
                    </thead>
                    <tbody>
                      {paginated.map(log => {
                        const mins = Math.floor((Date.now() - new Date(log.created_at).getTime()) / 60000)
                        const isUrgent = log.status === 'open' && mins > 30
                        return (
                          <tr key={log.id} onClick={() => openLog(log)}>
                            <td><span className="log-id">LOG-{log.log_number}</span></td>
                            <td>
                              <span className="badge" style={{
                                background: `color-mix(in srgb, ${PRIORITY_COLOR[log.priority]} 12%, transparent)`,
                                color: PRIORITY_COLOR[log.priority],
                                border: `1px solid color-mix(in srgb, ${PRIORITY_COLOR[log.priority]} 25%, transparent)`
                              }}>
                                {PRIORITY_LABEL[log.priority]}
                              </span>
                            </td>
                            <td>
                              <span className="badge" style={{
                                background: `color-mix(in srgb, ${STATUS_COLOR[log.status]} 12%, transparent)`,
                                color: STATUS_COLOR[log.status],
                                border: `1px solid color-mix(in srgb, ${STATUS_COLOR[log.status]} 25%, transparent)`
                              }}>
                                {STATUS_LABEL[log.status]}
                              </span>
                            </td>
                            <td className="title-cell">
                              <div className="title-text">{log.title}</div>
                            </td>
                            <td><span className="reporter">{log.employee_name}</span></td>
                            <td>
                              <span className={`time-ago ${isUrgent ? 'time-urgent' : ''}`}>
                                {timeAgo(log.created_at)}{isUrgent ? ' ⚠' : ''}
                              </span>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                )}

                {/* Pagination */}
                {!loading && logs.length > 0 && (
                  <div className="pagination">
                    <div className="page-info">
                      แสดง {Math.min((page - 1) * PER_PAGE + 1, logs.length)} ถึง {Math.min(page * PER_PAGE, logs.length)} จาก {logs.length} รายการ
                    </div>
                    <div className="page-btns">
                      <button className="page-btn" onClick={() => setPage(p => p - 1)} disabled={page === 1}>‹</button>
                      {Array.from({ length: Math.min(totalPages, 5) }, (_, i) => {
                        const p = i + 1
                        return (
                          <button key={p} className={`page-btn ${page === p ? 'active' : ''}`} onClick={() => setPage(p)}>
                            {p}
                          </button>
                        )
                      })}
                      {totalPages > 5 && <span style={{ color: '#334155', padding: '0 4px' }}>...</span>}
                      <button className="page-btn" onClick={() => setPage(p => p + 1)} disabled={page === totalPages}>›</button>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </main>
      </div>

      {/* ── MODAL ── */}
      {selected && (
        <div className="modal-overlay" onClick={e => { if (e.target === e.currentTarget) setSelected(null) }}>
          <div className="modal">
            <div className="modal-header">
              <div>
                <div className="modal-log-id">LOG-{selected.log_number}</div>
                <div className="modal-title">{selected.title}</div>
              </div>
              <button className="btn-close" onClick={() => setSelected(null)}>✕</button>
            </div>

            <div className="modal-body">
              {/* Meta badges */}
              <div className="modal-meta">
                <span className="badge" style={{
                  background: `color-mix(in srgb, ${PRIORITY_COLOR[selected.priority]} 12%, transparent)`,
                  color: PRIORITY_COLOR[selected.priority],
                  border: `1px solid color-mix(in srgb, ${PRIORITY_COLOR[selected.priority]} 25%, transparent)`
                }}>
                  {PRIORITY_LABEL[selected.priority]}
                </span>
                <span style={{ fontSize: 12, color: '#475569' }}>
                  ผู้แจ้ง: <span style={{ color: '#94a3b8' }}>{selected.employee_name} ({selected.employee_id})</span>
                </span>
                <span style={{ fontSize: 12, color: '#334155', fontFamily: 'IBM Plex Mono, monospace' }}>
                  {formatDate(selected.created_at)}
                </span>
              </div>

              {/* Detail */}
              <div className="modal-section">
                <div className="modal-label">รายละเอียด</div>
                <div className="modal-text">{selected.detail}</div>
              </div>

              {/* Image */}
              {selected.image_url && (
                <div className="modal-section">
                  <div className="modal-label">รูปภาพแนบ</div>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={selected.image_url} alt="log" className="modal-img" />
                </div>
              )}

              {/* Status update */}
              <div className="modal-section">
                <div className="modal-label">เปลี่ยนสถานะ</div>
                <div className="status-grid">
                  {(['open', 'in_progress', 'resolved', 'closed'] as const).map(s => (
                    <button
                      key={s}
                      className={`status-btn ${selected.status === s ? 'selected' : ''}`}
                      style={{ '--sc': STATUS_COLOR[s] } as React.CSSProperties}
                      onClick={() => updateStatus(selected.id, s)}
                      disabled={updatingStatus}
                    >
                      {STATUS_LABEL[s]}
                    </button>
                  ))}
                </div>
              </div>

              {/* Comments */}
              <div className="modal-section">
                <div className="modal-label">ตอบกลับ / บันทึกการดำเนินการ</div>
                {comments.length > 0 ? (
                  <div className="comment-list">
                    {comments.map(c => (
                      <div className="comment-item" key={c.id}>
                        <div className="comment-header">
                          <span className="comment-author">🛡 {c.admin_id}</span>
                          <span className="comment-time">{formatDate(c.created_at)}</span>
                        </div>
                        <div className="comment-text">{c.message}</div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div style={{ fontSize: 13, color: '#334155', marginBottom: 12 }}>
                    ยังไม่มีการตอบกลับ
                  </div>
                )}
                <div className="comment-input-wrap">
                  <input
                    className="comment-inp"
                    placeholder="พิมพ์ข้อความตอบกลับ..."
                    value={newComment}
                    onChange={e => setNewComment(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter') sendComment() }}
                  />
                  <button className="btn-send" onClick={sendComment} disabled={sendingComment || !newComment.trim()}>
                    {sendingComment ? <div className="spinner" /> : 'ส่ง'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  )
}