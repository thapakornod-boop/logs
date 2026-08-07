'use client'

import { useState, useEffect,useRef } from 'react'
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
  file_url: string | null
  file_name: string | null
  assigned_to: string | null
  created_at: string
  updated_at: string
  employee_name?: string
}

type Comment = {
  id: string
  log_id: string
  admin_id: string
  sender_type?: string
  sender_name?: string | null
  message: string
  attachment_url?: string | null
  attachment_name?: string | null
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

const FILE_ICONS: Record<string, string> = {
  pdf: '📄', xlsx: '📊', xls: '📊', csv: '📊',
  zip: '🗜️', rar: '🗜️', doc: '📝', docx: '📝',
  txt: '📃', pptx: '📊', ppt: '📊',
}

const ASSIGNEES = ['เฮียหนุ่ม', 'เอก', 'นัท', 'กิ๊ฟ', 'โบ๊ท', 'ปัน']

function getFileIcon(filename: string) {
  const ext = filename.split('.').pop()?.toLowerCase() || ''
  return FILE_ICONS[ext] || '📎'
}
function getFileExt(filename: string) {
  return filename.split('.').pop()?.toUpperCase() || 'FILE'
}

export default function AdminPage() {
const commentFileRef = useRef<HTMLInputElement>(null)
const [commentFile, setCommentFile] = useState<File | null>(null)
const [uploadingComment, setUploadingComment] = useState(false)





  const router = useRouter()
  const supabase = createClient()

  const [adminId, setAdminId] = useState('')
  const [adminName, setAdminName] = useState('')
  const [tab, setTab] = useState<'dashboard' | 'logs'>('dashboard')
  const [sidebarOpen, setSidebarOpen] = useState(false)

  const [logs, setLogs] = useState<Log[]>([])
  const [loading, setLoading] = useState(false)
  const [filterStatus, setFilterStatus] = useState('all')
  const [filterPriority, setFilterPriority] = useState('all')
  const [filterDate, setFilterDate] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const PER_PAGE = 10

  const [selected, setSelected] = useState<Log | null>(null)
  const [comments, setComments] = useState<Comment[]>([])
  const [newComment, setNewComment] = useState('')
  const [sendingComment, setSendingComment] = useState(false)
  const [updatingStatus, setUpdatingStatus] = useState(false)
  const [pendingStatus, setPendingStatus] = useState<string | null>(null)
  const [pendingAssignee, setPendingAssignee] = useState<string>('')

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
    let query = supabase.from('logs').select('*').order('created_at', { ascending: false })
    if (filterStatus !== 'all') query = query.eq('status', filterStatus)
    if (filterPriority !== 'all') query = query.eq('priority', filterPriority)
    if (filterDate) query = query.gte('created_at', filterDate).lte('created_at', filterDate + 'T23:59:59')
    if (search) query = query.or(`employee_id.ilike.%${search}%,title.ilike.%${search}%`)
    const { data } = await query
    if (!data) { setLoading(false); return }
    const empIds = [...new Set(data.map(l => l.employee_id))]
    const { data: emps } = await supabase.from('employees').select('employee_id, name').in('employee_id', empIds)
    const empMap: Record<string, string> = {}
    emps?.forEach(e => { empMap[e.employee_id] = e.name })
    setLogs(data.map(l => ({ ...l, employee_name: empMap[l.employee_id] || l.employee_id })))
    setLoading(false)
  }

  const fetchComments = async (logId: string) => {
    const { data } = await supabase.from('log_comments').select('*').eq('log_id', logId).order('created_at', { ascending: true })
    setComments(data || [])
  }

  const openLog = async (log: Log) => {
    setSelected(log)
    setPendingStatus(null)
    setPendingAssignee(log.assigned_to || '')
    setSidebarOpen(false)
    await fetchComments(log.id)
  }

  const closeModal = () => {
    setSelected(null)
    setPendingStatus(null)
    setPendingAssignee('')
    setNewComment('')
  }

  const updateStatus = async (logId: string, status: string, assignedTo: string) => {
    if (!assignedTo) return
    setUpdatingStatus(true)
    const { error } = await supabase.from('logs').update({
      status,
      assigned_to: assignedTo,
      updated_at: new Date().toISOString()
    }).eq('id', logId)
    console.log('update error:', error)
    setSelected(prev => prev ? { ...prev, status, assigned_to: assignedTo } : null)
    setLogs(prev => prev.map(l => l.id === logId ? { ...l, status, assigned_to: assignedTo } : l))
    await fetchStats()
    setUpdatingStatus(false)
  }

 const sendComment = async () => {
  if ((!newComment.trim() && !commentFile) || !selected) return
  setSendingComment(true)

  let attachment_url: string | null = null
  let attachment_name: string | null = null

  if (commentFile) {
    setUploadingComment(true)
    const safeName = commentFile.name.replace(/[^a-zA-Z0-9._-]/g, '_')
    const path = `comments/${selected.id}/${Date.now()}_${safeName}`
    const { error: upErr } = await supabase.storage
      .from('log-images')
      .upload(path, commentFile, { upsert: true })
    if (!upErr) {
      const { data: urlData } = supabase.storage.from('log-images').getPublicUrl(path)
      attachment_url = urlData.publicUrl
      attachment_name = commentFile.name
    }
    setUploadingComment(false)
  }

  await supabase.from('log_comments').insert({
    log_id: selected.id,
    admin_id: adminId,
    message: newComment.trim() || (attachment_name ? `แนบไฟล์: ${attachment_name}` : ''),
    sender_type: 'admin',
    sender_name: adminName,
    attachment_url,
    attachment_name,
  })

  setNewComment('')
  setCommentFile(null)
  await fetchComments(selected.id)
  setSendingComment(false)
}

  const exportCSV = () => {
    const rows = [
      ['LOG#', 'employee_id', 'ชื่อ', 'หัวข้อ', 'priority', 'status', 'ผู้รับผิดชอบ', 'วันที่'],
      ...logs.map(l => [
        `LOG-${l.log_number}`, l.employee_id, l.employee_name || '', l.title,
        PRIORITY_LABEL[l.priority], STATUS_LABEL[l.status],
        l.assigned_to || '-', new Date(l.created_at).toLocaleString('th-TH')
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
      day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'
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
  const navTo = (t: 'dashboard' | 'logs') => { setTab(t); setSidebarOpen(false) }

  const canConfirm = pendingStatus && pendingStatus !== selected?.status && pendingAssignee

  return (
    <>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Sarabun:wght@300;400;500;600;700&family=IBM+Plex+Mono:wght@400;500;600&display=swap');
        *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
        html { -webkit-text-size-adjust: 100%; }
        body { font-family: 'Sarabun', sans-serif; background: #080b12; color: #e2e8f0; overflow-x: hidden; }
        :root { --sidebar-w: 240px; --topbar-h: 56px; }

        .layout { min-height: 100vh; background: #080b12; }
        .layout::before {
          content: ''; position: fixed; inset: 0;
          background-image:
            linear-gradient(rgba(56,189,248,0.025) 1px, transparent 1px),
            linear-gradient(90deg, rgba(56,189,248,0.025) 1px, transparent 1px);
          background-size: 48px 48px; pointer-events: none; z-index: 0;
        }

        .topbar {
          display: none; position: fixed; top: 0; left: 0; right: 0; height: var(--topbar-h);
          background: rgba(10,14,26,0.98); border-bottom: 1px solid rgba(56,189,248,0.08);
          align-items: center; justify-content: space-between; padding: 0 16px; z-index: 30;
        }
        .topbar-logo { height: 26px; object-fit: contain; filter: brightness(1.3); }
        .topbar-right { display: flex; align-items: center; gap: 10px; }
        .hamburger {
          background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.08);
          border-radius: 8px; width: 36px; height: 36px; color: #94a3b8;
          font-size: 16px; cursor: pointer; display: flex; align-items: center; justify-content: center;
        }
        .topbar-badge { font-size: 10px; font-family: 'IBM Plex Mono', monospace; color: #f87171; background: rgba(239,68,68,0.1); border: 1px solid rgba(239,68,68,0.2); border-radius: 6px; padding: 2px 8px; }

        .overlay { display: none; position: fixed; inset: 0; background: rgba(0,0,0,0.6); backdrop-filter: blur(2px); z-index: 19; }
        .overlay.open { display: block; }

        .sidebar {
          position: fixed; top: 0; left: 0; bottom: 0; width: var(--sidebar-w);
          background: rgba(10,14,26,0.98); border-right: 1px solid rgba(56,189,248,0.08);
          display: flex; flex-direction: column; padding: 24px 0; z-index: 20; transition: transform 0.25s ease;
        }
        .sidebar-logo-wrap { padding: 0 20px 24px; border-bottom: 1px solid rgba(255,255,255,0.05); margin-bottom: 16px; }
        .sidebar-logo { height: 30px; object-fit: contain; filter: brightness(1.3); }
        .sidebar-badge { display: inline-flex; align-items: center; gap: 5px; background: rgba(239,68,68,0.08); border: 1px solid rgba(239,68,68,0.2); border-radius: 20px; padding: 3px 10px; font-size: 10px; font-family: 'IBM Plex Mono', monospace; color: #f87171; margin-top: 8px; }
        .dot-red { width: 5px; height: 5px; border-radius: 50%; background: #f87171; animation: blink 2s ease-in-out infinite; }
        @keyframes blink { 0%,100%{opacity:1} 50%{opacity:0.2} }

        .nav-item { display: flex; align-items: center; gap: 12px; padding: 11px 20px; margin: 2px 10px; border-radius: 12px; cursor: pointer; font-size: 14px; font-weight: 500; color: #475569; transition: all 0.15s; border: none; background: none; width: calc(100% - 20px); text-align: left; }
        .nav-item:hover { background: rgba(255,255,255,0.04); color: #94a3b8; }
        .nav-item.active { background: rgba(239,68,68,0.08); color: #f87171; border: 1px solid rgba(239,68,68,0.18); }

        .sidebar-bottom { margin-top: auto; padding: 16px 10px 0; border-top: 1px solid rgba(255,255,255,0.05); }
        .user-card { display: flex; align-items: center; gap: 10px; padding: 10px; border-radius: 12px; background: rgba(255,255,255,0.03); margin-bottom: 8px; }
        .avatar { width: 34px; height: 34px; border-radius: 50%; background: linear-gradient(135deg, #ef4444, #dc2626); display: flex; align-items: center; justify-content: center; font-size: 14px; font-weight: 700; color: #fff; flex-shrink: 0; }
        .user-name { font-size: 13px; font-weight: 600; color: #cbd5e1; }
        .user-id { font-size: 11px; color: #475569; font-family: 'IBM Plex Mono', monospace; }
        .user-role { font-size: 10px; color: #f87171; background: rgba(239,68,68,0.1); border-radius: 4px; padding: 1px 6px; display: inline-block; margin-top: 2px; }
        .btn-logout { width: 100%; padding: 9px; background: rgba(239,68,68,0.08); border: 1px solid rgba(239,68,68,0.15); border-radius: 10px; color: #f87171; font-size: 13px; font-family: 'Sarabun', sans-serif; cursor: pointer; transition: all 0.15s; }
        .btn-logout:hover { background: rgba(239,68,68,0.15); }

        .main { margin-left: var(--sidebar-w); padding: 32px; position: relative; z-index: 1; min-height: 100vh; }
        .page-header { display: flex; align-items: flex-start; justify-content: space-between; margin-bottom: 24px; gap: 12px; flex-wrap: wrap; }
        .page-title { font-size: 22px; font-weight: 700; color: #f1f5f9; letter-spacing: -0.02em; }
        .page-sub { font-size: 13px; color: #475569; margin-top: 3px; }
        .btn-export { display: flex; align-items: center; gap: 7px; padding: 10px 16px; border-radius: 12px; border: 1px solid rgba(56,189,248,0.2); background: rgba(56,189,248,0.06); color: #38bdf8; font-size: 13px; font-weight: 600; font-family: 'Sarabun', sans-serif; cursor: pointer; white-space: nowrap; flex-shrink: 0; }

        .stats-grid { display: grid; grid-template-columns: repeat(5, 1fr); gap: 10px; margin-bottom: 20px; }
        .stat-card { background: rgba(15,20,35,0.9); border: 1px solid rgba(56,189,248,0.08); border-radius: 14px; padding: 16px 14px; backdrop-filter: blur(20px); }
        .stat-label { font-size: 10px; color: #475569; font-family: 'IBM Plex Mono', monospace; margin-bottom: 6px; text-transform: uppercase; letter-spacing: 0.05em; }
        .stat-value { font-size: 26px; font-weight: 700; line-height: 1; }
        .stat-sub { font-size: 11px; color: #334155; margin-top: 3px; }

        .filters { display: grid; grid-template-columns: 1fr 1fr 1fr 2fr; gap: 8px; margin-bottom: 14px; }
        .sel, .date-inp, .search-inp { background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.08); border-radius: 10px; padding: 9px 12px; color: #e2e8f0; font-size: 13px; font-family: 'Sarabun', sans-serif; outline: none; width: 100%; }
        .sel:focus, .date-inp:focus, .search-inp:focus { border-color: rgba(56,189,248,0.4); }
        .sel option { background: #0f1423; }

        .table-wrap { background: rgba(15,20,35,0.9); border: 1px solid rgba(56,189,248,0.08); border-radius: 18px; overflow: hidden; backdrop-filter: blur(20px); }
        .desktop-table { width: 100%; border-collapse: collapse; }
        .desktop-table th { padding: 12px 14px; text-align: left; font-size: 10px; font-weight: 600; color: #475569; font-family: 'IBM Plex Mono', monospace; letter-spacing: 0.06em; text-transform: uppercase; border-bottom: 1px solid rgba(255,255,255,0.05); white-space: nowrap; }
        .desktop-table td { padding: 12px 14px; border-bottom: 1px solid rgba(255,255,255,0.04); font-size: 13px; vertical-align: middle; }
        .desktop-table tr:last-child td { border-bottom: none; }
        .desktop-table tbody tr:hover td { background: rgba(255,255,255,0.02); cursor: pointer; }

        .card-list { display: none; flex-direction: column; gap: 10px; padding: 12px; }
        .log-card-mobile { background: rgba(20,26,46,0.95); border: 1px solid rgba(56,189,248,0.1); border-radius: 14px; padding: 14px 16px; cursor: pointer; transition: border-color 0.15s, transform 0.1s; -webkit-tap-highlight-color: transparent; }
        .log-card-mobile:active { transform: scale(0.99); }
        .log-card-mobile:hover { border-color: rgba(56,189,248,0.25); }
        .lcm-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; margin-bottom: 8px; }
        .lcm-id { font-size: 10px; color: #38bdf8; font-family: 'IBM Plex Mono', monospace; margin-bottom: 2px; }
        .lcm-title { font-size: 14px; font-weight: 600; color: #f1f5f9; line-height: 1.3; }
        .lcm-bottom { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: 8px; }
        .lcm-reporter { font-size: 12px; color: #64748b; }
        .lcm-time { font-size: 11px; color: #334155; font-family: 'IBM Plex Mono', monospace; margin-left: auto; }

        .log-id { font-family: 'IBM Plex Mono', monospace; font-size: 11px; color: #38bdf8; font-weight: 600; }
        .badge { display: inline-flex; align-items: center; padding: 3px 9px; border-radius: 20px; font-size: 11px; font-weight: 600; white-space: nowrap; }
        .title-cell { max-width: 220px; }
        .title-text { font-size: 13px; font-weight: 600; color: #f1f5f9; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .reporter { font-size: 13px; color: #94a3b8; }
        .time-ago { font-size: 12px; color: #475569; font-family: 'IBM Plex Mono', monospace; }
        .time-urgent { color: #ef4444; font-weight: 600; }

        .assignee-chip { display: inline-flex; align-items: center; gap: 4px; background: rgba(99,102,241,0.1); border: 1px solid rgba(99,102,241,0.25); border-radius: 20px; padding: 2px 8px; font-size: 11px; color: #a5b4fc; font-weight: 600; white-space: nowrap; }

        .pagination { display: flex; align-items: center; justify-content: space-between; padding: 14px 16px; border-top: 1px solid rgba(255,255,255,0.05); flex-wrap: wrap; gap: 10px; }
        .page-info { font-size: 12px; color: #475569; }
        .page-btns { display: flex; gap: 5px; }
        .page-btn { width: 30px; height: 30px; border-radius: 7px; border: 1px solid rgba(255,255,255,0.08); background: transparent; color: #64748b; font-size: 12px; cursor: pointer; display: flex; align-items: center; justify-content: center; font-family: 'IBM Plex Mono', monospace; transition: all 0.15s; }
        .page-btn:hover { background: rgba(255,255,255,0.05); color: #94a3b8; }
        .page-btn.active { background: rgba(14,165,233,0.15); color: #38bdf8; border-color: rgba(14,165,233,0.3); }
        .page-btn:disabled { opacity: 0.3; cursor: not-allowed; }

        /* MODAL */
        .modal-overlay { position: fixed; inset: 0; background: rgba(0,0,0,0.75); backdrop-filter: blur(4px); z-index: 50; display: flex; align-items: flex-end; justify-content: center; }
        .modal { background: #0d1220; border: 1px solid rgba(56,189,248,0.15); border-radius: 24px 24px 0 0; width: 100%; max-width: 100%; max-height: 92vh; overflow-y: auto; box-shadow: 0 -8px 40px rgba(0,0,0,0.6); }
        .modal-handle { width: 36px; height: 4px; border-radius: 2px; background: rgba(255,255,255,0.1); margin: 14px auto 0; }
        .modal-header { padding: 16px 20px 14px; border-bottom: 1px solid rgba(255,255,255,0.06); display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; position: sticky; top: 0; background: #0d1220; z-index: 1; }
        .modal-log-id { font-size: 11px; color: #38bdf8; font-family: 'IBM Plex Mono', monospace; margin-bottom: 3px; }
        .modal-title { font-size: 16px; font-weight: 700; color: #f1f5f9; line-height: 1.3; }
        .btn-close { background: rgba(255,255,255,0.05); border: none; border-radius: 8px; width: 30px; height: 30px; color: #64748b; cursor: pointer; display: flex; align-items: center; justify-content: center; flex-shrink: 0; font-size: 14px; }
        .modal-body { padding: 16px 20px 40px; }
        .modal-section { margin-bottom: 18px; }
        .modal-label { font-size: 10px; color: #475569; font-family: 'IBM Plex Mono', monospace; text-transform: uppercase; letter-spacing: 0.08em; margin-bottom: 8px; }
        .modal-text { font-size: 14px; color: #cbd5e1; line-height: 1.6; }
        .modal-meta { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 14px; align-items: center; }
        .modal-img { width: 100%; border-radius: 12px; object-fit: contain; max-height: 220px; }

        .file-chip { display: flex; align-items: center; gap: 10px; background: rgba(56,189,248,0.06); border: 1px solid rgba(56,189,248,0.2); border-radius: 12px; padding: 12px 14px; text-decoration: none; transition: all 0.15s; cursor: pointer; }
        .file-chip:hover { background: rgba(56,189,248,0.1); border-color: rgba(56,189,248,0.35); }
        .file-chip-icon { font-size: 26px; flex-shrink: 0; }
        .file-chip-name { font-size: 13px; color: #7dd3fc; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; min-width: 0; }
        .file-chip-hint { font-size: 11px; color: #38bdf8; margin-top: 2px; }
        .file-chip-ext { font-size: 10px; color: #38bdf8; font-family: 'IBM Plex Mono', monospace; background: rgba(56,189,248,0.12); border-radius: 5px; padding: 2px 7px; flex-shrink: 0; }

        /* Status + Assign section */
        .status-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 8px; margin-bottom: 12px; }
        .status-btn { padding: 11px 8px; border-radius: 10px; border: 1px solid rgba(255,255,255,0.07); background: rgba(255,255,255,0.02); color: #64748b; font-size: 13px; font-family: 'Sarabun', sans-serif; cursor: pointer; transition: all 0.15s; text-align: center; }
        .status-btn.selected { border-color: var(--sc); background: color-mix(in srgb, var(--sc) 12%, transparent); color: var(--sc); font-weight: 600; }

        /* Assignee dropdown */
        .assign-wrap { margin-bottom: 12px; }
        .assign-label { font-size: 10px; color: #475569; font-family: 'IBM Plex Mono', monospace; text-transform: uppercase; letter-spacing: 0.08em; margin-bottom: 6px; }
        .assign-sel {
          width: 100%; background: rgba(99,102,241,0.06); border: 1px solid rgba(99,102,241,0.2);
          border-radius: 10px; padding: 10px 14px; color: #e2e8f0; font-size: 14px;
          font-family: 'Sarabun', sans-serif; outline: none; cursor: pointer; transition: border-color 0.2s;
          appearance: none; -webkit-appearance: none;
          background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='8' viewBox='0 0 12 8'%3E%3Cpath d='M1 1l5 5 5-5' stroke='%236366f1' stroke-width='1.5' fill='none' stroke-linecap='round'/%3E%3C/svg%3E");
          background-repeat: no-repeat; background-position: right 14px center;
          padding-right: 36px;
        }
        .assign-sel:focus { border-color: rgba(99,102,241,0.5); box-shadow: 0 0 0 3px rgba(99,102,241,0.08); }
        .assign-sel option { background: #0f1423; }
        .assign-sel.empty { color: #475569; }

        /* Confirm bar */
        .confirm-bar {
          padding: 14px 16px; background: rgba(14,165,233,0.05);
          border: 1px solid rgba(14,165,233,0.18); border-radius: 12px;
          animation: fadeIn 0.15s ease;
        }
        @keyframes fadeIn { from { opacity: 0; transform: translateY(-4px); } to { opacity: 1; transform: translateY(0); } }
        .confirm-top { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; margin-bottom: 10px; }
        .confirm-text { font-size: 13px; color: #94a3b8; line-height: 1.5; }
        .confirm-summary { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
        .confirm-btns { display: flex; gap: 8px; flex-shrink: 0; }
        .btn-cancel-sm { padding: 8px 14px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.08); background: transparent; color: #64748b; font-size: 12px; cursor: pointer; font-family: 'Sarabun', sans-serif; }
        .btn-confirm { padding: 8px 18px; border-radius: 8px; border: none; color: #fff; font-size: 13px; font-weight: 700; font-family: 'Sarabun', sans-serif; cursor: pointer; display: flex; align-items: center; gap: 6px; transition: opacity 0.15s; }
        .btn-confirm:disabled { opacity: 0.4; cursor: not-allowed; }
        .warn-text { font-size: 12px; color: #f87171; margin-top: 6px; }

        /* Comments */
        .comment-list { display: flex; flex-direction: column; gap: 10px; margin-bottom: 12px; }
        .comment-item { background: rgba(14,165,233,0.05); border: 1px solid rgba(14,165,233,0.14); border-radius: 12px; padding: 11px 13px; }
        .comment-header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 5px; }
        .comment-author { font-size: 11px; font-weight: 600; color: #38bdf8; font-family: 'IBM Plex Mono', monospace; }
        .comment-time { font-size: 10px; color: #334155; }
        .comment-text { font-size: 13px; color: #94a3b8; line-height: 1.5; }
        .comment-input-wrap { display: flex; gap: 8px; }
        .comment-inp { flex: 1; background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.08); border-radius: 12px; padding: 10px 13px; color: #e2e8f0; font-size: 13px; font-family: 'Sarabun', sans-serif; outline: none; }
        .comment-inp:focus { border-color: rgba(56,189,248,0.4); }
        .btn-send { padding: 10px 16px; border-radius: 12px; border: none; background: linear-gradient(135deg, #0ea5e9, #2563eb); color: #fff; font-size: 13px; font-weight: 600; font-family: 'Sarabun', sans-serif; cursor: pointer; white-space: nowrap; }
        .btn-send:disabled { opacity: 0.5; }

        /* Dashboard */
        .dash-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 14px; margin-top: 20px; }
        .dash-card { background: rgba(15,20,35,0.9); border: 1px solid rgba(56,189,248,0.08); border-radius: 18px; padding: 20px; }
        .dash-card-title { font-size: 11px; font-weight: 600; color: #64748b; font-family: 'IBM Plex Mono', monospace; text-transform: uppercase; letter-spacing: 0.06em; margin-bottom: 14px; }
        .bar-row { display: flex; align-items: center; gap: 8px; margin-bottom: 10px; }
        .bar-label { font-size: 12px; color: #94a3b8; width: 110px; flex-shrink: 0; }
        .bar-track { flex: 1; height: 7px; background: rgba(255,255,255,0.05); border-radius: 4px; overflow: hidden; }
        .bar-fill { height: 100%; border-radius: 4px; transition: width 0.5s; }
        .bar-count { font-size: 11px; color: #475569; font-family: 'IBM Plex Mono', monospace; width: 24px; text-align: right; }

        .empty-state { text-align: center; padding: 48px 20px; color: #334155; }
        .empty-icon { font-size: 36px; margin-bottom: 10px; }
        @keyframes spin { to { transform: rotate(360deg); } }
        .spinner { width: 16px; height: 16px; border: 2px solid rgba(255,255,255,0.25); border-top-color: #fff; border-radius: 50%; animation: spin 0.7s linear infinite; }
        .loading-row { display: flex; align-items: center; justify-content: center; padding: 48px; gap: 10px; color: #475569; }

        @media (max-width: 900px) {
          .stats-grid { grid-template-columns: repeat(3, 1fr); }
          .filters { grid-template-columns: 1fr 1fr; }
        }
        @media (max-width: 768px) {
          .topbar { display: flex; }
          .sidebar { transform: translateX(-100%); top: 0; }
          .sidebar.open { transform: translateX(0); }
          .main { margin-left: 0; padding: 16px; padding-top: calc(var(--topbar-h) + 16px); }
          .stats-grid { grid-template-columns: repeat(2, 1fr); gap: 8px; }
          .stat-card { padding: 12px; }
          .stat-value { font-size: 22px; }
          .filters { grid-template-columns: 1fr 1fr; gap: 8px; }
          .desktop-table { display: none; }
          .card-list { display: flex; }
          .dash-grid { grid-template-columns: 1fr; }
          .page-title { font-size: 18px; }
          .btn-export span { display: none; }
        }
        @media (max-width: 480px) {
          .stats-grid { grid-template-columns: repeat(2, 1fr); }
          .filters { grid-template-columns: 1fr; }
          .modal { border-radius: 20px 20px 0 0; }
        }
      `}</style>

      <div className="layout">
        <header className="topbar">
          <button className="hamburger" onClick={() => setSidebarOpen(o => !o)}>☰</button>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="topbar-logo" src="https://i.postimg.cc/RVy6cmjv/RSM-group-logo-outline-1.png" alt="RSM" />
          <div className="topbar-right"><span className="topbar-badge">ADMIN</span></div>
        </header>

        <div className={`overlay ${sidebarOpen ? 'open' : ''}`} onClick={() => setSidebarOpen(false)} />

        <aside className={`sidebar ${sidebarOpen ? 'open' : ''}`}>
          <div className="sidebar-logo-wrap">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="sidebar-logo" src="https://i.postimg.cc/RVy6cmjv/RSM-group-logo-outline-1.png" alt="RSM" />
            <div className="sidebar-badge"><span className="dot-red" /> ADMIN PANEL</div>
          </div>
          <button className={`nav-item ${tab === 'dashboard' ? 'active' : ''}`} onClick={() => navTo('dashboard')}>
            <span style={{ fontSize: 16 }}>📊</span> Dashboard
          </button>
          <button className={`nav-item ${tab === 'logs' ? 'active' : ''}`} onClick={() => navTo('logs')}>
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

        <main className="main">

          {/* DASHBOARD */}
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
                  { label: 'ทั้งหมด', value: stats.total, color: '#38bdf8' },
                  { label: 'รอดำเนินการ', value: stats.open, color: '#64748b' },
                  { label: 'กำลังดำเนินการ', value: stats.in_progress, color: '#3b82f6' },
                  { label: 'แก้ไขแล้ว', value: stats.resolved, color: '#22c55e' },
                  { label: 'ปิดเคส', value: stats.closed, color: '#475569' },
                ].map(s => (
                  <div className="stat-card" key={s.label}>
                    <div className="stat-label">{s.label}</div>
                    <div className="stat-value" style={{ color: s.color }}>{s.value}</div>
                    <div className="stat-sub">เคส</div>
                  </div>
                ))}
              </div>
              <div className="dash-grid">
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
                        <div className="bar-fill" style={{ width: stats.total ? `${(b.count / stats.total) * 100}%` : '0%', background: b.color }} />
                      </div>
                      <div className="bar-count">{b.count}</div>
                    </div>
                  ))}
                </div>
                <div className="dash-card">
                  <div className="dash-card-title">เคสรอดำเนินการล่าสุด</div>
                  {logs.filter(l => l.status === 'open').slice(0, 5).map(l => (
                    <div key={l.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, cursor: 'pointer', gap: 8 }}
                      onClick={() => { setTab('logs'); openLog(l) }}>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 13, color: '#f1f5f9', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{l.title}</div>
                        <div style={{ fontSize: 11, color: '#475569', fontFamily: 'IBM Plex Mono, monospace' }}>LOG-{l.log_number} · {l.employee_name}</div>
                      </div>
                      <span className="badge" style={{ background: `color-mix(in srgb, ${PRIORITY_COLOR[l.priority]} 12%, transparent)`, color: PRIORITY_COLOR[l.priority], border: `1px solid color-mix(in srgb, ${PRIORITY_COLOR[l.priority]} 25%, transparent)`, flexShrink: 0 }}>{PRIORITY_LABEL[l.priority]}</span>
                    </div>
                  ))}
                  {logs.filter(l => l.status === 'open').length === 0 && (
                    <div style={{ fontSize: 13, color: '#334155', textAlign: 'center', padding: '16px 0' }}>ไม่มีเคสค้างอยู่ 🎉</div>
                  )}
                </div>
              </div>
            </>
          )}

          {/* LOGS */}
          {tab === 'logs' && (
            <>
              <div className="page-header">
                <div>
                  <div className="page-title">จัดการเคสทั้งหมด</div>
                  <div className="page-sub">คลิกที่เคสเพื่อดูรายละเอียด เปลี่ยนสถานะ และตอบกลับ</div>
                </div>
                <button className="btn-export" onClick={exportCSV}>⬇ <span>Export CSV</span></button>
              </div>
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
                <input className="date-inp" type="date" value={filterDate} onChange={e => { setFilterDate(e.target.value); setPage(1) }} />
                <input className="search-inp" placeholder="🔍 ค้นหา ID, ชื่อ, หัวข้อ..." value={search} onChange={e => { setSearch(e.target.value); setPage(1) }} />
              </div>

              <div className="table-wrap">
                {loading ? (
                  <div className="loading-row">
                    <div className="spinner" style={{ borderColor: 'rgba(56,189,248,0.3)', borderTopColor: '#38bdf8' }} />
                    กำลังโหลด...
                  </div>
                ) : paginated.length === 0 ? (
                  <div className="empty-state"><div className="empty-icon">📭</div><div>ไม่พบเคสที่ตรงกัน</div></div>
                ) : (
                  <>
                    <table className="desktop-table">
                      <thead>
                        <tr>
                          <th>ID</th><th>ความสำคัญ</th><th>สถานะ</th>
                          <th>หัวข้อ</th><th>ผู้แจ้ง</th><th>ผู้รับผิดชอบ</th><th>ไฟล์</th><th>รอ</th>
                        </tr>
                      </thead>
                      <tbody>
                        {paginated.map(log => {
                          const mins = Math.floor((Date.now() - new Date(log.created_at).getTime()) / 60000)
                          const isUrgent = log.status === 'open' && mins > 30
                          return (
                            <tr key={log.id} onClick={() => openLog(log)}>
                              <td><span className="log-id">LOG-{log.log_number}</span></td>
                              <td><span className="badge" style={{ background: `color-mix(in srgb, ${PRIORITY_COLOR[log.priority]} 12%, transparent)`, color: PRIORITY_COLOR[log.priority], border: `1px solid color-mix(in srgb, ${PRIORITY_COLOR[log.priority]} 25%, transparent)` }}>{PRIORITY_LABEL[log.priority]}</span></td>
                              <td><span className="badge" style={{ background: `color-mix(in srgb, ${STATUS_COLOR[log.status]} 12%, transparent)`, color: STATUS_COLOR[log.status], border: `1px solid color-mix(in srgb, ${STATUS_COLOR[log.status]} 25%, transparent)` }}>{STATUS_LABEL[log.status]}</span></td>
                              <td className="title-cell"><div className="title-text">{log.title}</div></td>
                              <td><span className="reporter">{log.employee_name}</span></td>
                              <td>
                                {log.assigned_to
                                  ? <span className="assignee-chip">👤 {log.assigned_to}</span>
                                  : <span style={{ fontSize: 12, color: '#334155' }}>-</span>}
                              </td>
                              <td>
                                <div style={{ display: 'flex', gap: 4 }}>
                                  {log.image_url && <span title="มีรูปภาพ" style={{ fontSize: 14 }}>🖼</span>}
                                  {log.file_name && <span title={log.file_name} style={{ fontSize: 14 }}>{getFileIcon(log.file_name)}</span>}
                                </div>
                              </td>
                              <td><span className={`time-ago ${isUrgent ? 'time-urgent' : ''}`}>{timeAgo(log.created_at)}{isUrgent ? ' ⚠' : ''}</span></td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>

                    <div className="card-list">
                      {paginated.map(log => {
                        const mins = Math.floor((Date.now() - new Date(log.created_at).getTime()) / 60000)
                        const isUrgent = log.status === 'open' && mins > 30
                        return (
                          <div key={log.id} className="log-card-mobile" onClick={() => openLog(log)}>
                            <div className="lcm-top">
                              <div style={{ minWidth: 0 }}>
                                <div className="lcm-id">LOG-{log.log_number}</div>
                                <div className="lcm-title">{log.title}</div>
                              </div>
                              <span className="badge" style={{ background: `color-mix(in srgb, ${STATUS_COLOR[log.status]} 12%, transparent)`, color: STATUS_COLOR[log.status], border: `1px solid color-mix(in srgb, ${STATUS_COLOR[log.status]} 25%, transparent)`, flexShrink: 0 }}>{STATUS_LABEL[log.status]}</span>
                            </div>
                            {log.assigned_to && (
                              <div style={{ marginBottom: 6 }}>
                                <span className="assignee-chip">👤 {log.assigned_to}</span>
                              </div>
                            )}
                            <div className="lcm-bottom">
                              <span className="badge" style={{ background: `color-mix(in srgb, ${PRIORITY_COLOR[log.priority]} 12%, transparent)`, color: PRIORITY_COLOR[log.priority], border: `1px solid color-mix(in srgb, ${PRIORITY_COLOR[log.priority]} 25%, transparent)` }}>{PRIORITY_LABEL[log.priority]}</span>
                              <span className="lcm-reporter">👤 {log.employee_name}</span>
                              <span className={`lcm-time ${isUrgent ? 'time-urgent' : ''}`}>{timeAgo(log.created_at)}{isUrgent ? ' ⚠' : ''}</span>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  </>
                )}
                {!loading && logs.length > 0 && (
                  <div className="pagination">
                    <div className="page-info">แสดง {Math.min((page-1)*PER_PAGE+1, logs.length)}–{Math.min(page*PER_PAGE, logs.length)} จาก {logs.length}</div>
                    <div className="page-btns">
                      <button className="page-btn" onClick={() => setPage(p => p-1)} disabled={page===1}>‹</button>
                      {Array.from({ length: Math.min(totalPages, 5) }, (_, i) => i+1).map(p => (
                        <button key={p} className={`page-btn ${page===p?'active':''}`} onClick={() => setPage(p)}>{p}</button>
                      ))}
                      {totalPages > 5 && <span style={{ color: '#334155', padding: '0 4px', fontSize: 12 }}>...</span>}
                      <button className="page-btn" onClick={() => setPage(p => p+1)} disabled={page===totalPages}>›</button>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </main>
      </div>

      {/* MODAL */}
      {selected && (
        <div className="modal-overlay" onClick={e => { if (e.target === e.currentTarget) closeModal() }}>
          <div className="modal">
            <div className="modal-handle" />
            <div className="modal-header">
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="modal-log-id">LOG-{selected.log_number}</div>
                <div className="modal-title">{selected.title}</div>
              </div>
              <button className="btn-close" onClick={closeModal}>✕</button>
            </div>

            <div className="modal-body">
              <div className="modal-meta">
                <span className="badge" style={{ background: `color-mix(in srgb, ${PRIORITY_COLOR[selected.priority]} 12%, transparent)`, color: PRIORITY_COLOR[selected.priority], border: `1px solid color-mix(in srgb, ${PRIORITY_COLOR[selected.priority]} 25%, transparent)` }}>{PRIORITY_LABEL[selected.priority]}</span>
                <span style={{ fontSize: 12, color: '#64748b' }}>👤 {selected.employee_name} ({selected.employee_id})</span>
                <span style={{ fontSize: 11, color: '#334155', fontFamily: 'IBM Plex Mono, monospace' }}>{formatDate(selected.created_at)}</span>
                {selected.assigned_to && (
                  <span className="assignee-chip">🛠 {selected.assigned_to}</span>
                )}
              </div>

              <div className="modal-section">
                <div className="modal-label">รายละเอียด</div>
                <div className="modal-text">{selected.detail}</div>
              </div>

              {selected.image_url && (
                <div className="modal-section">
                  <div className="modal-label">รูปภาพแนบ</div>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={selected.image_url} alt="log" className="modal-img" />
                </div>
              )}

              {selected.file_url && selected.file_name && (
                <div className="modal-section">
                  <div className="modal-label">ไฟล์แนบ</div>
                  <a href={selected.file_url} target="_blank" rel="noreferrer" className="file-chip">
                    <span className="file-chip-icon">{getFileIcon(selected.file_name)}</span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div className="file-chip-name">{selected.file_name}</div>
                      <div className="file-chip-hint">คลิกเพื่อเปิด / ดาวน์โหลด ↓</div>
                    </div>
                    <span className="file-chip-ext">{getFileExt(selected.file_name)}</span>
                  </a>
                </div>
              )}

              {/* ── เปลี่ยนสถานะ + เลือกผู้รับผิดชอบ ── */}
              <div className="modal-section">
                <div className="modal-label">เปลี่ยนสถานะ</div>
                <div className="status-grid">
                  {(['open', 'in_progress', 'resolved', 'closed'] as const).map(s => (
                    <button key={s}
                      className={`status-btn ${pendingStatus === s ? 'selected' : (!pendingStatus && selected.status === s) ? 'selected' : ''}`}
                      style={{ '--sc': STATUS_COLOR[s] } as React.CSSProperties}
                      onClick={() => { if (s === selected.status) return; setPendingStatus(prev => prev === s ? null : s) }}
                      disabled={updatingStatus}
                    >
                      {STATUS_LABEL[s]}{selected.status === s && !pendingStatus ? ' ✓' : ''}
                    </button>
                  ))}
                </div>

                {/* Assignee dropdown — แสดงเสมอเมื่อมี pendingStatus หรือ assigned แล้ว */}
                {(pendingStatus || selected.assigned_to) && (
                  <div className="assign-wrap">
                    <div className="assign-label">👤 ผู้รับผิดชอบ / ผู้ดำเนินการ</div>
                    <select
                      className={`assign-sel ${!pendingAssignee ? 'empty' : ''}`}
                      value={pendingAssignee}
                      onChange={e => setPendingAssignee(e.target.value)}
                    >
                      <option value="">-- เลือกผู้รับผิดชอบ --</option>
                      {ASSIGNEES.map(name => (
                        <option key={name} value={name}>{name}</option>
                      ))}
                    </select>
                  </div>
                )}

                {/* Confirm bar */}
                {pendingStatus && pendingStatus !== selected.status && (
                  <div className="confirm-bar">
                    <div className="confirm-top">
                      <div>
                        <div className="confirm-summary">
                          <span style={{ fontSize: 13, color: '#94a3b8' }}>เปลี่ยนเป็น</span>
                          <span className="badge" style={{ background: `color-mix(in srgb, ${STATUS_COLOR[pendingStatus]} 12%, transparent)`, color: STATUS_COLOR[pendingStatus], border: `1px solid color-mix(in srgb, ${STATUS_COLOR[pendingStatus]} 25%, transparent)` }}>
                            {STATUS_LABEL[pendingStatus]}
                          </span>
                          {pendingAssignee && (
                            <>
                              <span style={{ fontSize: 13, color: '#94a3b8' }}>โดย</span>
                              <span className="assignee-chip">👤 {pendingAssignee}</span>
                            </>
                          )}
                        </div>
                        {!pendingAssignee && (
                          <div className="warn-text">⚠ กรุณาเลือกผู้รับผิดชอบก่อนยืนยัน</div>
                        )}
                      </div>
                      <div className="confirm-btns">
                        <button className="btn-cancel-sm" onClick={() => { setPendingStatus(null); setPendingAssignee(selected.assigned_to || '') }}>
                          ยกเลิก
                        </button>
                        <button
                          className="btn-confirm"
                          style={{ background: canConfirm ? `color-mix(in srgb, ${STATUS_COLOR[pendingStatus]} 80%, #1e293b)` : '#334155' }}
                          onClick={async () => {
                            if (!canConfirm) return
                            await updateStatus(selected.id, pendingStatus, pendingAssignee)
                            setPendingStatus(null)
                          }}
                          disabled={!canConfirm || updatingStatus}
                        >
                          {updatingStatus
                            ? <><div className="spinner" style={{ width: 13, height: 13 }} /> บันทึก...</>
                            : '✓ ยืนยัน'
                          }
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Comments */}
              <div className="modal-section">
                <div className="modal-label">ตอบกลับ / บันทึกการดำเนินการ</div>
                {comments.length > 0 ? (
                  <div className="comment-list">
               {comments.map(c => (
  <div className="comment-item" key={c.id}>
    <div className="comment-header">
      <span className="comment-author">🛡 {c.sender_name || c.admin_id}</span>
      <span className="comment-time">{formatDate(c.created_at)}</span>
    </div>
    {c.message && <div className="comment-text">{c.message}</div>}
    {c.attachment_url && c.attachment_name && (
      <a href={c.attachment_url} target="_blank" rel="noreferrer" className="file-chip" style={{ marginTop: 8 }}>
        <span className="file-chip-icon">{getFileIcon(c.attachment_name)}</span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="file-chip-name">{c.attachment_name}</div>
          <div className="file-chip-hint">คลิกเพื่อเปิด / ดาวน์โหลด ↓</div>
        </div>
        <span className="file-chip-ext">{getFileExt(c.attachment_name)}</span>
      </a>
    )}
  </div>
))}
                  </div>
                ) : (
                  <div style={{ fontSize: 13, color: '#334155', marginBottom: 12 }}>ยังไม่มีการตอบกลับ</div>
                )}
        <div className="comment-input-wrap" style={{ flexWrap: 'wrap' }}>
  <input className="comment-inp" placeholder="พิมพ์ข้อความตอบกลับ..."
    value={newComment} onChange={e => setNewComment(e.target.value)}
    onKeyDown={e => { if (e.key === 'Enter') sendComment() }} />
  <button
    onClick={() => commentFileRef.current?.click()}
    style={{ background: 'rgba(56,189,248,0.08)', border: '1px solid rgba(56,189,248,0.2)', borderRadius: 12, width: 42, color: '#38bdf8', cursor: 'pointer', fontSize: 16 }}
  >📎</button>
  <input ref={commentFileRef} type="file" style={{ display: 'none' }}
    onChange={e => { const f = e.target.files?.[0]; if (f) setCommentFile(f) }} />
  <button className="btn-send" onClick={sendComment} disabled={sendingComment || (!newComment.trim() && !commentFile)}>
    {sendingComment ? <div className="spinner" /> : 'ส่ง'}
  </button>
</div>
{commentFile && (
  <div style={{ fontSize: 12, color: '#7dd3fc', marginTop: 6, display: 'flex', alignItems: 'center', gap: 6 }}>
    {getFileIcon(commentFile.name)} {commentFile.name}
    <button onClick={() => setCommentFile(null)} style={{ background: 'none', border: 'none', color: '#f87171', cursor: 'pointer' }}>✕</button>
  </div>
)}
              </div>

            </div>
          </div>
        </div>
      )}
    </>
  )
}