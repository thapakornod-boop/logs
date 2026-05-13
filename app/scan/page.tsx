'use client'

import { useState, useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase'

type Log = {
  id: string
  log_number: number
  title: string
  detail: string
  priority: string
  status: string
  image_url: string | null
  created_at: string
}

type Comment = {
  id: string
  log_id: string
  admin_id: string
  message: string
  created_at: string
}

const PRIORITY_LABEL: Record<string, string> = {
  low: 'ต่ำ', medium: 'กลาง', high: 'สูง', critical: 'วิกฤต',
}
const PRIORITY_COLOR: Record<string, string> = {
  low: '#22c55e', medium: '#f59e0b', high: '#f97316', critical: '#ef4444',
}
const STATUS_LABEL: Record<string, string> = {
  open: 'รอดำเนินการ', in_progress: 'กำลังดำเนินการ',
  resolved: 'แก้ไขแล้ว', closed: 'ปิดเคส',
}
const STATUS_COLOR: Record<string, string> = {
  open: '#64748b', in_progress: '#3b82f6',
  resolved: '#22c55e', closed: '#475569',
}

export default function ScanPage() {
  const router = useRouter()
  const supabase = createClient()
  const fileRef = useRef<HTMLInputElement>(null)

  const [employeeId, setEmployeeId] = useState('')
  const [employeeName, setEmployeeName] = useState('')
  const [tab, setTab] = useState<'new' | 'history'>('new')

  // Form state
  const [title, setTitle] = useState('')
  const [detail, setDetail] = useState('')
  const [priority, setPriority] = useState('medium')
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const [submitSuccess, setSubmitSuccess] = useState(false)

  // History state
  const [logs, setLogs] = useState<Log[]>([])
  const [loadingLogs, setLoadingLogs] = useState(false)

  // Selected log modal
  const [selected, setSelected] = useState<Log | null>(null)
  const [comments, setComments] = useState<Comment[]>([])
  const [loadingComments, setLoadingComments] = useState(false)
  const [closingCase, setClosingCase] = useState(false)

  useEffect(() => {
    const loggedIn = localStorage.getItem('rsm_logged_in')
    const role = localStorage.getItem('rsm_role')
    if (!loggedIn) { router.push('/'); return }
    if (role === 'admin') { router.push('/admin'); return }
    setEmployeeId(localStorage.getItem('rsm_employee_id') || '')
    setEmployeeName(localStorage.getItem('rsm_employee_name') || '')
  }, [])

  useEffect(() => {
    if (tab === 'history' && employeeId) fetchLogs()
  }, [tab, employeeId])

  // Auto-refresh ทุก 30 วิ ตอนอยู่หน้าประวัติ
  useEffect(() => {
    if (tab !== 'history' || !employeeId) return
    const interval = setInterval(() => fetchLogs(), 30000)
    return () => clearInterval(interval)
  }, [tab, employeeId])

  const fetchLogs = async () => {
    setLoadingLogs(true)
    const { data } = await supabase
      .from('logs')
      .select('*')
      .eq('employee_id', employeeId)
      .order('created_at', { ascending: false })
    setLogs(data || [])
    setLoadingLogs(false)
  }

  const fetchComments = async (logId: string) => {
    setLoadingComments(true)
    const { data } = await supabase
      .from('log_comments')
      .select('*')
      .eq('log_id', logId)
      .order('created_at', { ascending: true })
    setComments(data || [])
    setLoadingComments(false)
  }

  const openLog = async (log: Log) => {
    setSelected(log)
    await fetchComments(log.id)
  }

  const closeCase = async () => {
    if (!selected) return
    setClosingCase(true)
    await supabase
      .from('logs')
      .update({ status: 'closed', updated_at: new Date().toISOString() })
      .eq('id', selected.id)
    const updated = { ...selected, status: 'closed' }
    setSelected(updated)
    setLogs(prev => prev.map(l => l.id === selected.id ? { ...l, status: 'closed' } : l))
    setClosingCase(false)
  }

  const handleFile = (f: File) => {
    setFile(f)
    setPreview(URL.createObjectURL(f))
  }

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault()
    const f = e.dataTransfer.files[0]
    if (f && f.type.startsWith('image/')) handleFile(f)
  }

  const handleSubmit = async () => {
    if (!title.trim() || !detail.trim()) {
      setSubmitError('กรุณากรอกหัวข้อและรายละเอียด')
      return
    }
    setSubmitting(true)
    setSubmitError('')

    let image_url: string | null = null

    if (file) {
      const ext = file.name.split('.').pop()
      const path = `${employeeId}/${Date.now()}.${ext}`
      const { error: upErr } = await supabase.storage
        .from('log-images')
        .upload(path, file, { upsert: true })
      if (!upErr) {
        const { data: urlData } = supabase.storage
          .from('log-images')
          .getPublicUrl(path)
        image_url = urlData.publicUrl
      }
    }

    const { error } = await supabase.from('logs').insert({
      employee_id: employeeId,
      title: title.trim(),
      detail: detail.trim(),
      priority,
      image_url,
    })

    if (error) {
      setSubmitError('เกิดข้อผิดพลาด กรุณาลองใหม่')
    } else {
      setSubmitSuccess(true)
      setTitle('')
      setDetail('')
      setPriority('medium')
      setFile(null)
      setPreview(null)
      setTimeout(() => setSubmitSuccess(false), 3000)
    }
    setSubmitting(false)
  }

  const handleLogout = () => {
    localStorage.clear()
    router.push('/')
  }

  const formatDate = (iso: string) =>
    new Date(iso).toLocaleDateString('th-TH', {
      day: 'numeric', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit'
    })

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
          background: rgba(14,165,233,0.08);
          border: 1px solid rgba(14,165,233,0.18);
          border-radius: 20px; padding: 3px 10px;
          font-size: 10px; font-family: 'IBM Plex Mono', monospace;
          color: #38bdf8; margin-top: 8px;
        }
        .dot { width: 5px; height: 5px; border-radius: 50%; background: #38bdf8; animation: blink 2s ease-in-out infinite; }
        @keyframes blink { 0%,100%{opacity:1} 50%{opacity:0.2} }

        .nav-item {
          display: flex; align-items: center; gap: 12px;
          padding: 11px 20px; margin: 2px 10px; border-radius: 12px;
          cursor: pointer; font-size: 14px; font-weight: 500; color: #475569;
          transition: all 0.15s; border: none; background: none;
          width: calc(100% - 20px); text-align: left;
        }
        .nav-item:hover { background: rgba(255,255,255,0.04); color: #94a3b8; }
        .nav-item.active { background: rgba(14,165,233,0.1); color: #38bdf8; border: 1px solid rgba(14,165,233,0.2); }
        .nav-icon { font-size: 16px; flex-shrink: 0; }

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
          background: linear-gradient(135deg, #0ea5e9, #2563eb);
          display: flex; align-items: center; justify-content: center;
          font-size: 14px; font-weight: 700; color: #fff; flex-shrink: 0;
        }
        .user-name { font-size: 13px; font-weight: 600; color: #cbd5e1; }
        .user-id { font-size: 11px; color: #475569; font-family: 'IBM Plex Mono', monospace; }
        .btn-logout {
          width: 100%; padding: 9px;
          background: rgba(239,68,68,0.08); border: 1px solid rgba(239,68,68,0.15);
          border-radius: 10px; color: #f87171; font-size: 13px;
          font-family: 'Sarabun', sans-serif; cursor: pointer; transition: all 0.15s;
        }
        .btn-logout:hover { background: rgba(239,68,68,0.15); }

        .main { margin-left: 240px; flex: 1; padding: 32px; position: relative; z-index: 1; max-width: 760px; }
        .page-title { font-size: 24px; font-weight: 700; color: #f1f5f9; margin-bottom: 4px; letter-spacing: -0.02em; }
        .page-sub { font-size: 13px; color: #475569; margin-bottom: 28px; }

        .card { background: rgba(15,20,35,0.9); border: 1px solid rgba(56,189,248,0.1); border-radius: 20px; padding: 28px; backdrop-filter: blur(20px); }

        .field { margin-bottom: 18px; }
        .field-label {
          display: block; font-size: 11px; font-weight: 600; color: #64748b;
          font-family: 'IBM Plex Mono', monospace; letter-spacing: 0.08em;
          text-transform: uppercase; margin-bottom: 8px;
        }
        .inp {
          width: 100%; background: rgba(255,255,255,0.03);
          border: 1px solid rgba(255,255,255,0.08); border-radius: 12px;
          padding: 12px 14px; color: #e2e8f0; font-size: 15px;
          font-family: 'Sarabun', sans-serif; outline: none;
          transition: border-color 0.2s, box-shadow 0.2s; resize: none;
        }
        .inp:focus { border-color: rgba(56,189,248,0.4); box-shadow: 0 0 0 3px rgba(56,189,248,0.07); }
        .inp::placeholder { color: #334155; }

        .priority-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }
        .priority-btn {
          padding: 9px 6px; border-radius: 10px;
          border: 1px solid rgba(255,255,255,0.07);
          background: rgba(255,255,255,0.02); color: #64748b;
          font-size: 13px; font-family: 'Sarabun', sans-serif;
          cursor: pointer; transition: all 0.15s; text-align: center;
        }
        .priority-btn.selected {
          border-color: var(--pc);
          background: color-mix(in srgb, var(--pc) 12%, transparent);
          color: var(--pc); font-weight: 600;
        }

        .drop-zone {
          border: 1.5px dashed rgba(255,255,255,0.1); border-radius: 12px;
          padding: 24px; text-align: center; cursor: pointer;
          transition: all 0.2s; color: #475569; font-size: 13px;
        }
        .drop-zone:hover { border-color: rgba(56,189,248,0.4); background: rgba(56,189,248,0.04); color: #38bdf8; }
        .drop-zone img { max-width: 100%; max-height: 180px; border-radius: 8px; object-fit: contain; }

        .btn-row { display: flex; gap: 10px; justify-content: flex-end; margin-top: 20px; }
        .btn-cancel {
          padding: 11px 22px; border-radius: 12px;
          border: 1px solid rgba(255,255,255,0.08); background: transparent;
          color: #64748b; font-size: 14px; font-family: 'Sarabun', sans-serif;
          cursor: pointer; transition: all 0.15s;
        }
        .btn-cancel:hover { background: rgba(255,255,255,0.04); color: #94a3b8; }
        .btn-submit {
          padding: 11px 28px; border-radius: 12px; border: none;
          background: linear-gradient(135deg, #0ea5e9, #2563eb);
          color: #fff; font-size: 14px; font-weight: 700;
          font-family: 'Sarabun', sans-serif; cursor: pointer;
          transition: opacity 0.15s; box-shadow: 0 4px 16px rgba(14,165,233,0.2);
          display: flex; align-items: center; gap: 8px;
        }
        .btn-submit:disabled { opacity: 0.5; cursor: not-allowed; }

        @keyframes spin { to { transform: rotate(360deg); } }
        .spinner {
          width: 16px; height: 16px;
          border: 2px solid rgba(255,255,255,0.3);
          border-top-color: #fff; border-radius: 50%;
          animation: spin 0.7s linear infinite;
        }

        .success-box {
          display: flex; align-items: center; gap: 10px;
          background: rgba(34,197,94,0.08); border: 1px solid rgba(34,197,94,0.2);
          border-radius: 12px; padding: 12px 16px; color: #4ade80;
          font-size: 14px; margin-bottom: 16px;
        }
        .error-box {
          display: flex; align-items: center; gap: 8px;
          background: rgba(239,68,68,0.08); border: 1px solid rgba(239,68,68,0.2);
          border-radius: 12px; padding: 10px 14px; color: #f87171;
          font-size: 13px; margin-bottom: 14px;
        }

        /* History */
        .log-list { display: flex; flex-direction: column; gap: 12px; }
        .log-card {
          background: rgba(15,20,35,0.9); border: 1px solid rgba(56,189,248,0.08);
          border-radius: 16px; padding: 18px 20px; transition: border-color 0.2s;
          cursor: pointer;
        }
        .log-card:hover { border-color: rgba(56,189,248,0.25); }
        .log-card.has-reply { border-color: rgba(56,189,248,0.2); background: rgba(14,165,233,0.04); }
        .log-card.resolved-card { border-color: rgba(34,197,94,0.2); background: rgba(34,197,94,0.04); }

        .log-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; margin-bottom: 8px; }
        .log-title { font-size: 15px; font-weight: 600; color: #f1f5f9; line-height: 1.3; }
        .badge { display: inline-flex; align-items: center; padding: 3px 10px; border-radius: 20px; font-size: 11px; font-weight: 600; white-space: nowrap; flex-shrink: 0; }
        .log-detail { font-size: 13px; color: #64748b; line-height: 1.5; margin-bottom: 10px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
        .log-footer { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
        .log-date { font-size: 11px; color: #334155; font-family: 'IBM Plex Mono', monospace; }
        .log-img { width: 100%; max-height: 140px; object-fit: cover; border-radius: 10px; margin-bottom: 10px; }

        .reply-preview {
          display: flex; align-items: flex-start; gap: 8px;
          background: rgba(56,189,248,0.06); border: 1px solid rgba(56,189,248,0.15);
          border-radius: 10px; padding: 10px 12px; margin-top: 10px;
        }
        .reply-icon { font-size: 14px; flex-shrink: 0; margin-top: 1px; }
        .reply-text { font-size: 12px; color: #7dd3fc; line-height: 1.4; }
        .reply-author { font-size: 11px; color: #38bdf8; font-family: 'IBM Plex Mono', monospace; margin-bottom: 2px; font-weight: 600; }

        .empty-state { text-align: center; padding: 60px 20px; color: #334155; }
        .empty-icon { font-size: 40px; margin-bottom: 12px; }
        .empty-text { font-size: 14px; }
        .loading-row { display: flex; align-items: center; justify-content: center; padding: 40px; gap: 10px; color: #475569; font-size: 14px; }

        /* Modal */
        .modal-overlay {
          position: fixed; inset: 0;
          background: rgba(0,0,0,0.7); backdrop-filter: blur(4px);
          z-index: 50; display: flex; align-items: center; justify-content: center; padding: 20px;
        }
        .modal {
          background: #0f1423; border: 1px solid rgba(56,189,248,0.15);
          border-radius: 24px; width: 100%; max-width: 580px;
          max-height: 88vh; overflow-y: auto;
          box-shadow: 0 24px 80px rgba(0,0,0,0.8);
        }
        .modal-header {
          padding: 22px 24px 16px;
          border-bottom: 1px solid rgba(255,255,255,0.06);
          display: flex; align-items: flex-start; justify-content: space-between; gap: 12px;
          position: sticky; top: 0; background: #0f1423; z-index: 1;
        }
        .modal-log-id { font-size: 11px; color: #38bdf8; font-family: 'IBM Plex Mono', monospace; margin-bottom: 3px; }
        .modal-title { font-size: 17px; font-weight: 700; color: #f1f5f9; }
        .btn-close {
          background: rgba(255,255,255,0.05); border: none; border-radius: 8px;
          width: 30px; height: 30px; color: #64748b; cursor: pointer;
          font-size: 15px; flex-shrink: 0; display: flex; align-items: center; justify-content: center; transition: all 0.15s;
        }
        .btn-close:hover { background: rgba(255,255,255,0.1); color: #94a3b8; }
        .modal-body { padding: 20px 24px; }
        .modal-section { margin-bottom: 20px; }
        .modal-label { font-size: 11px; color: #475569; font-family: 'IBM Plex Mono', monospace; text-transform: uppercase; letter-spacing: 0.08em; margin-bottom: 8px; }
        .modal-text { font-size: 14px; color: #cbd5e1; line-height: 1.6; }
        .modal-meta { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 16px; align-items: center; }
        .modal-img { width: 100%; border-radius: 12px; object-fit: contain; max-height: 220px; }

        /* Comments */
        .comment-list { display: flex; flex-direction: column; gap: 10px; }
        .comment-item {
          background: rgba(14,165,233,0.06); border: 1px solid rgba(14,165,233,0.15);
          border-radius: 12px; padding: 12px 14px;
        }
        .comment-header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 5px; }
        .comment-author { font-size: 12px; font-weight: 600; color: #38bdf8; font-family: 'IBM Plex Mono', monospace; }
        .comment-time { font-size: 11px; color: #334155; }
        .comment-text { font-size: 13px; color: #94a3b8; line-height: 1.5; }

        /* Close case button */
        .btn-close-case {
          width: 100%; padding: 13px; border-radius: 12px; border: none;
          background: linear-gradient(135deg, #22c55e, #16a34a);
          color: #fff; font-size: 14px; font-weight: 700;
          font-family: 'Sarabun', sans-serif; cursor: pointer;
          transition: opacity 0.15s; display: flex; align-items: center;
          justify-content: center; gap: 8px;
          box-shadow: 0 4px 16px rgba(34,197,94,0.2);
        }
        .btn-close-case:disabled { opacity: 0.5; cursor: not-allowed; }

        .status-resolved-notice {
          display: flex; align-items: center; gap: 10px;
          background: rgba(34,197,94,0.08); border: 1px solid rgba(34,197,94,0.2);
          border-radius: 12px; padding: 14px 16px; margin-bottom: 16px;
        }
        .status-closed-notice {
          display: flex; align-items: center; gap: 10px;
          background: rgba(71,85,105,0.1); border: 1px solid rgba(71,85,105,0.2);
          border-radius: 12px; padding: 14px 16px; margin-bottom: 16px;
        }

        @media (max-width: 768px) {
          .sidebar { display: none; }
          .main { margin-left: 0; padding: 20px 16px; }
        }
      `}</style>

      <div className="root">
        {/* Sidebar */}
        <aside className="sidebar">
          <div className="sidebar-logo">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="https://i.postimg.cc/RVy6cmjv/RSM-group-logo-outline-1.png" alt="RSM" />
            <div className="sidebar-badge">
              <span className="dot" /> STOCK MANAGEMENT
            </div>
          </div>

          <button className={`nav-item ${tab === 'new' ? 'active' : ''}`} onClick={() => setTab('new')}>
            <span className="nav-icon">📝</span> แจ้งเคส
          </button>
          <button className={`nav-item ${tab === 'history' ? 'active' : ''}`} onClick={() => setTab('history')}>
            <span className="nav-icon">📋</span> ประวัติของฉัน
          </button>

          <div className="sidebar-bottom">
            <div className="user-card">
              <div className="avatar">{employeeName.charAt(0)}</div>
              <div>
                <div className="user-name">{employeeName}</div>
                <div className="user-id">{employeeId}</div>
              </div>
            </div>
            <button className="btn-logout" onClick={handleLogout}>ออกจากระบบ</button>
          </div>
        </aside>

        {/* Main Content */}
        <main className="main">
          {tab === 'new' ? (
            <>
              <div className="page-title">แจ้งเคสใหม่</div>
              <div className="page-sub">กรอกรายละเอียดปัญหาหรือข้อสังเกตที่พบในระบบ</div>

              <div className="card">
                {submitSuccess && (
                  <div className="success-box">✅ แจ้งเคสสำเร็จแล้ว ทีมงานจะดำเนินการโดยเร็ว</div>
                )}
                {submitError && <div className="error-box">⚠️ {submitError}</div>}

                <div className="field">
                  <label className="field-label">หัวข้อปัญหา</label>
                  <input className="inp" placeholder="ระบุหัวข้อปัญหาแบบสั้นๆ" value={title} onChange={e => setTitle(e.target.value)} />
                </div>

                <div className="field">
                  <label className="field-label">รายละเอียด</label>
                  <textarea className="inp" rows={5} placeholder="อธิบายรายละเอียดของปัญหา..." value={detail} onChange={e => setDetail(e.target.value)} />
                </div>

                <div className="field">
                  <label className="field-label">ระดับความสำคัญ</label>
                  <div className="priority-grid">
                    {(['low', 'medium', 'high', 'critical'] as const).map(p => (
                      <button key={p} className={`priority-btn ${priority === p ? 'selected' : ''}`}
                        style={{ '--pc': PRIORITY_COLOR[p] } as React.CSSProperties}
                        onClick={() => setPriority(p)}>
                        {PRIORITY_LABEL[p]}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="field">
                  <label className="field-label">แนบรูปภาพ (ถ้ามี)</label>
                  <div className="drop-zone" onClick={() => fileRef.current?.click()}
                    onDragOver={e => e.preventDefault()} onDrop={handleDrop}>
                    {preview ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={preview} alt="preview" />
                    ) : (
                      <div>
                        <div style={{ fontSize: 28, marginBottom: 8 }}>📎</div>
                        <div>คลิกหรือลากรูปภาพมาวางที่นี่</div>
                        <div style={{ fontSize: 11, marginTop: 4, color: '#1e293b' }}>PNG, JPG, WEBP ขนาดไม่เกิน 5MB</div>
                      </div>
                    )}
                  </div>
                  <input ref={fileRef} type="file" accept="image/*" style={{ display: 'none' }}
                    onChange={e => { const f = e.target.files?.[0]; if (f) handleFile(f) }} />
                  {preview && (
                    <button style={{ marginTop: 8, background: 'none', border: 'none', color: '#f87171', fontSize: 12, cursor: 'pointer' }}
                      onClick={() => { setFile(null); setPreview(null) }}>
                      ✕ ลบรูป
                    </button>
                  )}
                </div>

                <div className="btn-row">
                  <button className="btn-cancel" onClick={() => {
                    setTitle(''); setDetail(''); setPriority('medium')
                    setFile(null); setPreview(null); setSubmitError('')
                  }}>ยกเลิก</button>
                  <button className="btn-submit" onClick={handleSubmit} disabled={submitting}>
                    {submitting ? <><div className="spinner" /> กำลังส่ง...</> : 'สร้างบันทึก'}
                  </button>
                </div>
              </div>
            </>
          ) : (
            <>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
                <div className="page-title">ประวัติของฉัน</div>
                <button
                  onClick={fetchLogs}
                  style={{ background: 'none', border: '1px solid rgba(56,189,248,0.2)', borderRadius: 8, padding: '6px 12px', color: '#38bdf8', fontSize: 12, cursor: 'pointer', fontFamily: 'IBM Plex Mono, monospace' }}
                >
                  🔄 รีเฟรช
                </button>
              </div>
              <div className="page-sub">คลิกที่เคสเพื่อดูรายละเอียดและข้อความจากแอดมิน</div>

              {loadingLogs ? (
                <div className="loading-row">
                  <div className="spinner" style={{ borderColor: 'rgba(56,189,248,0.3)', borderTopColor: '#38bdf8' }} />
                  กำลังโหลด...
                </div>
              ) : logs.length === 0 ? (
                <div className="empty-state">
                  <div className="empty-icon">📭</div>
                  <div className="empty-text">ยังไม่มีเคสที่แจ้งไว้</div>
                </div>
              ) : (
                <div className="log-list">
                  {logs.map(log => (
                    <LogCard key={log.id} log={log} onClick={() => openLog(log)} supabase={supabase} formatDate={formatDate} />
                  ))}
                </div>
              )}
            </>
          )}
        </main>
      </div>

      {/* Modal */}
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
              {/* Status notice */}
              {selected.status === 'resolved' && (
                <div className="status-resolved-notice">
                  <span style={{ fontSize: 20 }}>✅</span>
                  <div>
                    <div style={{ fontSize: 14, fontWeight: 600, color: '#4ade80' }}>แอดมินแก้ไขเคสนี้แล้ว</div>
                    <div style={{ fontSize: 12, color: '#86efac', marginTop: 2 }}>กรุณากดปิดเคสหากปัญหาได้รับการแก้ไขเรียบร้อยแล้ว</div>
                  </div>
                </div>
              )}
              {selected.status === 'closed' && (
                <div className="status-closed-notice">
                  <span style={{ fontSize: 20 }}>🔒</span>
                  <div style={{ fontSize: 14, fontWeight: 600, color: '#94a3b8' }}>เคสนี้ปิดแล้ว</div>
                </div>
              )}

              {/* Meta */}
              <div className="modal-meta">
                <span className="badge" style={{
                  background: `color-mix(in srgb, ${STATUS_COLOR[selected.status]} 12%, transparent)`,
                  color: STATUS_COLOR[selected.status],
                  border: `1px solid color-mix(in srgb, ${STATUS_COLOR[selected.status]} 25%, transparent)`
                }}>{STATUS_LABEL[selected.status]}</span>
                <span className="badge" style={{
                  background: `color-mix(in srgb, ${PRIORITY_COLOR[selected.priority]} 12%, transparent)`,
                  color: PRIORITY_COLOR[selected.priority],
                  border: `1px solid color-mix(in srgb, ${PRIORITY_COLOR[selected.priority]} 25%, transparent)`
                }}>{PRIORITY_LABEL[selected.priority]}</span>
                <span style={{ fontSize: 11, color: '#334155', fontFamily: 'IBM Plex Mono, monospace' }}>{formatDate(selected.created_at)}</span>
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

              {/* Comments from admin */}
              <div className="modal-section">
                <div className="modal-label">ข้อความจากแอดมิน</div>
                {loadingComments ? (
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', color: '#475569', fontSize: 13 }}>
                    <div className="spinner" style={{ borderColor: 'rgba(56,189,248,0.3)', borderTopColor: '#38bdf8' }} />
                    กำลังโหลด...
                  </div>
                ) : comments.length === 0 ? (
                  <div style={{ fontSize: 13, color: '#334155', padding: '12px 0' }}>ยังไม่มีข้อความจากแอดมิน</div>
                ) : (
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
                )}
              </div>

              {/* Close case button — เฉพาะตอน resolved */}
              {selected.status === 'resolved' && (
                <button className="btn-close-case" onClick={closeCase} disabled={closingCase}>
                  {closingCase ? <><div className="spinner" /> กำลังปิดเคส...</> : '✅ ยืนยันปิดเคส'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  )
}

// Sub-component: LogCard พร้อมดึง comment ล่าสุด
function LogCard({ log, onClick, supabase, formatDate }: {
  log: Log
  onClick: () => void
  supabase: ReturnType<typeof createClient>
  formatDate: (iso: string) => string
}) {
  const [latestComment, setLatestComment] = useState<{ admin_id: string; message: string; created_at: string } | null>(null)

  useEffect(() => {
    supabase
      .from('log_comments')
      .select('admin_id, message, created_at')
      .eq('log_id', log.id)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
      .then(({ data }) => { if (data) setLatestComment(data) })
  }, [log.id])

  const isResolved = log.status === 'resolved'
  const isClosed = log.status === 'closed'

  return (
    <div
      className={`log-card ${latestComment && !isClosed ? 'has-reply' : ''} ${isResolved ? 'resolved-card' : ''}`}
      onClick={onClick}
    >
      {log.image_url && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={log.image_url} alt="log" className="log-img" />
      )}
      <div className="log-header">
        <div>
          <div style={{ fontSize: 11, color: '#38bdf8', fontFamily: 'IBM Plex Mono, monospace', marginBottom: 3 }}>
            LOG-{log.log_number}
          </div>
          <div className="log-title">{log.title}</div>
        </div>
        <span className="badge" style={{
          background: `color-mix(in srgb, ${STATUS_COLOR[log.status]} 12%, transparent)`,
          color: STATUS_COLOR[log.status],
          border: `1px solid color-mix(in srgb, ${STATUS_COLOR[log.status]} 25%, transparent)`
        }}>{STATUS_LABEL[log.status]}</span>
      </div>
      <div className="log-detail">{log.detail}</div>
      <div className="log-footer">
        <span className="badge" style={{
          background: `color-mix(in srgb, ${PRIORITY_COLOR[log.priority]} 12%, transparent)`,
          color: PRIORITY_COLOR[log.priority],
          border: `1px solid color-mix(in srgb, ${PRIORITY_COLOR[log.priority]} 25%, transparent)`
        }}>{PRIORITY_LABEL[log.priority]}</span>
        <span className="log-date">{formatDate(log.created_at)}</span>
      </div>

      {/* แสดง reply ล่าสุดจากแอดมิน */}
      {latestComment && (
        <div className="reply-preview">
          <span className="reply-icon">💬</span>
          <div>
            <div className="reply-author">🛡 {latestComment.admin_id}</div>
            <div className="reply-text" style={{
              display: '-webkit-box', WebkitLineClamp: 2,
              WebkitBoxOrient: 'vertical', overflow: 'hidden'
            }}>
              {latestComment.message}
            </div>
          </div>
        </div>
      )}

      {isResolved && (
        <div style={{ marginTop: 10, fontSize: 12, color: '#4ade80', display: 'flex', alignItems: 'center', gap: 6 }}>
          ✅ แอดมินแก้ไขแล้ว — <span style={{ color: '#86efac' }}>กดเพื่อปิดเคส</span>
        </div>
      )}
    </div>
  )
}