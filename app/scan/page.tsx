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
  file_url: string | null
  file_name: string | null
  created_at: string
}

type Comment = {
  id: string
  log_id: string
  admin_id: string
  sender_type: string
  sender_name: string | null
  message: string
  attachment_url?: string | null
  attachment_name?: string | null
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
const FILE_ICONS: Record<string, string> = {
  pdf: '📄', xlsx: '📊', xls: '📊', csv: '📊',
  zip: '🗜️', rar: '🗜️', doc: '📝', docx: '📝',
  txt: '📃', pptx: '📊', ppt: '📊',
}

function getFileIcon(filename: string) {
  const ext = filename.split('.').pop()?.toLowerCase() || ''
  return FILE_ICONS[ext] || '📎'
}
function getFileExt(filename: string) {
  return filename.split('.').pop()?.toUpperCase() || 'FILE'
}

export default function ScanPage() {
  const router = useRouter()
  const supabase = createClient()
  const fileRef = useRef<HTMLInputElement>(null)
  const attachRef = useRef<HTMLInputElement>(null)

  const [employeeId, setEmployeeId] = useState('')
  const [employeeName, setEmployeeName] = useState('')
  const [tab, setTab] = useState<'new' | 'history'>('new')
  const [sidebarOpen, setSidebarOpen] = useState(false)

  // Form
  const [title, setTitle] = useState('')
  const [detail, setDetail] = useState('')
  const [priority, setPriority] = useState('medium')
  const [imageFile, setImageFile] = useState<File | null>(null)
  const [imagePreview, setImagePreview] = useState<string | null>(null)
  const [attachFile, setAttachFile] = useState<File | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const [submitSuccess, setSubmitSuccess] = useState(false)

  // History
  const [logs, setLogs] = useState<Log[]>([])
  const [loadingLogs, setLoadingLogs] = useState(false)

  // Modal
  const [selected, setSelected] = useState<Log | null>(null)
  const [comments, setComments] = useState<Comment[]>([])
  const [loadingComments, setLoadingComments] = useState(false)
  const [closingCase, setClosingCase] = useState(false)
  const [replyText, setReplyText] = useState('')
  const [sendingReply, setSendingReply] = useState(false)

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

  useEffect(() => {
    if (tab !== 'history' || !employeeId) return
    const interval = setInterval(() => fetchLogs(), 30000)
    return () => clearInterval(interval)
  }, [tab, employeeId])

  const fetchLogs = async () => {
    setLoadingLogs(true)
    const { data } = await supabase
      .from('logs').select('*').eq('employee_id', employeeId)
      .order('created_at', { ascending: false })
    setLogs(data || [])
    setLoadingLogs(false)
  }

  const fetchComments = async (logId: string) => {
    setLoadingComments(true)
    const { data } = await supabase
      .from('log_comments').select('*').eq('log_id', logId)
      .order('created_at', { ascending: true })
    setComments(data || [])
    setLoadingComments(false)
  }

  const openLog = async (log: Log) => {
    setSelected(log)
    setReplyText('')
    setSidebarOpen(false)
    await fetchComments(log.id)
  }

  const closeModal = () => {
    setSelected(null)
    setReplyText('')
    setComments([])
  }

  const closeCase = async () => {
    if (!selected) return
    setClosingCase(true)
    await supabase.from('logs')
      .update({ status: 'closed', updated_at: new Date().toISOString() })
      .eq('id', selected.id)
    setSelected(prev => prev ? { ...prev, status: 'closed' } : null)
    setLogs(prev => prev.map(l => l.id === selected.id ? { ...l, status: 'closed' } : l))
    setClosingCase(false)
  }

  const sendReply = async () => {
    if (!replyText.trim() || !selected) return
    setSendingReply(true)
    await supabase.from('log_comments').insert({
      log_id: selected.id,
      admin_id: employeeId,
      message: replyText.trim(),
      sender_type: 'user',
      sender_name: employeeName,
    })
    setReplyText('')
    await fetchComments(selected.id)
    setSendingReply(false)
  }

  const handleImageFile = (f: File) => {
    setImageFile(f)
    setImagePreview(URL.createObjectURL(f))
  }

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault()
    const f = e.dataTransfer.files[0]
    if (!f) return
    if (f.type.startsWith('image/')) handleImageFile(f)
    else setAttachFile(f)
  }

  const handleSubmit = async () => {
    if (!title.trim() || !detail.trim()) {
      setSubmitError('กรุณากรอกหัวข้อและรายละเอียด')
      return
    }
    setSubmitting(true)
    setSubmitError('')

    let image_url: string | null = null
    let file_url: string | null = null
    let file_name: string | null = null

    if (imageFile) {
      const ext = imageFile.name.split('.').pop()
      const path = `${employeeId}/${Date.now()}_img.${ext}`
      const { error: upErr } = await supabase.storage.from('log-images').upload(path, imageFile, { upsert: true })
      if (!upErr) {
        const { data: urlData } = supabase.storage.from('log-images').getPublicUrl(path)
        image_url = urlData.publicUrl
      }
    }

    if (attachFile) {
      const safeName = attachFile.name.replace(/[^a-zA-Z0-9._-]/g, '_')
      const path = `${employeeId}/${Date.now()}_${safeName}`
      const { error: upErr } = await supabase.storage.from('log-images').upload(path, attachFile, { upsert: true })
      if (!upErr) {
        const { data: urlData } = supabase.storage.from('log-images').getPublicUrl(path)
        file_url = urlData.publicUrl
        file_name = attachFile.name
      }
    }

    const { error } = await supabase.from('logs').insert({
      employee_id: employeeId,
      title: title.trim(),
      detail: detail.trim(),
      priority,
      image_url,
      file_url,
      file_name,
    })

    if (error) {
      setSubmitError('เกิดข้อผิดพลาด กรุณาลองใหม่')
    } else {
      setSubmitSuccess(true)
      setTitle(''); setDetail(''); setPriority('medium')
      setImageFile(null); setImagePreview(null); setAttachFile(null)
      setTimeout(() => setSubmitSuccess(false), 3000)
    }
    setSubmitting(false)
  }

  const handleLogout = () => { localStorage.clear(); router.push('/') }

  const formatDate = (iso: string) =>
    new Date(iso).toLocaleDateString('th-TH', {
      day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'
    })

  const navTo = (t: 'new' | 'history') => { setTab(t); setSidebarOpen(false) }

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

        .topbar { display: none; position: fixed; top: 0; left: 0; right: 0; height: var(--topbar-h); background: rgba(10,14,26,0.98); border-bottom: 1px solid rgba(56,189,248,0.08); align-items: center; justify-content: space-between; padding: 0 16px; z-index: 30; }
        .topbar-logo { height: 26px; object-fit: contain; filter: brightness(1.3); }
        .hamburger { background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.08); border-radius: 8px; width: 36px; height: 36px; color: #94a3b8; font-size: 16px; cursor: pointer; display: flex; align-items: center; justify-content: center; }
        .topbar-badge { font-size: 10px; font-family: 'IBM Plex Mono', monospace; color: #38bdf8; background: rgba(14,165,233,0.1); border: 1px solid rgba(14,165,233,0.2); border-radius: 6px; padding: 2px 8px; }

        .overlay { display: none; position: fixed; inset: 0; background: rgba(0,0,0,0.6); backdrop-filter: blur(2px); z-index: 19; }
        .overlay.open { display: block; }

        .sidebar { position: fixed; top: 0; left: 0; bottom: 0; width: var(--sidebar-w); background: rgba(10,14,26,0.98); border-right: 1px solid rgba(56,189,248,0.08); display: flex; flex-direction: column; padding: 24px 0; z-index: 20; transition: transform 0.25s ease; }
        .sidebar-logo-wrap { padding: 0 20px 24px; border-bottom: 1px solid rgba(255,255,255,0.05); margin-bottom: 16px; }
        .sidebar-logo { height: 30px; object-fit: contain; filter: brightness(1.3); }
        .sidebar-badge { display: inline-flex; align-items: center; gap: 5px; background: rgba(14,165,233,0.08); border: 1px solid rgba(14,165,233,0.18); border-radius: 20px; padding: 3px 10px; font-size: 10px; font-family: 'IBM Plex Mono', monospace; color: #38bdf8; margin-top: 8px; }
        .dot { width: 5px; height: 5px; border-radius: 50%; background: #38bdf8; animation: blink 2s ease-in-out infinite; }
        @keyframes blink { 0%,100%{opacity:1} 50%{opacity:0.2} }

        .nav-item { display: flex; align-items: center; gap: 12px; padding: 11px 20px; margin: 2px 10px; border-radius: 12px; cursor: pointer; font-size: 14px; font-weight: 500; color: #475569; transition: all 0.15s; border: none; background: none; width: calc(100% - 20px); text-align: left; }
        .nav-item:hover { background: rgba(255,255,255,0.04); color: #94a3b8; }
        .nav-item.active { background: rgba(14,165,233,0.1); color: #38bdf8; border: 1px solid rgba(14,165,233,0.2); }

        .sidebar-bottom { margin-top: auto; padding: 16px 10px 0; border-top: 1px solid rgba(255,255,255,0.05); }
        .user-card { display: flex; align-items: center; gap: 10px; padding: 10px; border-radius: 12px; background: rgba(255,255,255,0.03); margin-bottom: 8px; }
        .avatar { width: 34px; height: 34px; border-radius: 50%; background: linear-gradient(135deg, #0ea5e9, #2563eb); display: flex; align-items: center; justify-content: center; font-size: 14px; font-weight: 700; color: #fff; flex-shrink: 0; }
        .user-name { font-size: 13px; font-weight: 600; color: #cbd5e1; }
        .user-id { font-size: 11px; color: #475569; font-family: 'IBM Plex Mono', monospace; }
        .btn-logout { width: 100%; padding: 9px; background: rgba(239,68,68,0.08); border: 1px solid rgba(239,68,68,0.15); border-radius: 10px; color: #f87171; font-size: 13px; font-family: 'Sarabun', sans-serif; cursor: pointer; transition: all 0.15s; }
        .btn-logout:hover { background: rgba(239,68,68,0.15); }

        .main { margin-left: var(--sidebar-w); padding: 32px; position: relative; z-index: 1; min-height: 100vh; }
        .main-inner { max-width: 860px; }
        .page-header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 6px; }
        .page-title { font-size: 22px; font-weight: 700; color: #f1f5f9; letter-spacing: -0.02em; }
        .page-sub { font-size: 13px; color: #475569; margin-bottom: 24px; }

        .form-card { background: rgba(15,20,35,0.9); border: 1px solid rgba(56,189,248,0.1); border-radius: 20px; padding: 28px; backdrop-filter: blur(20px); }
        .field { margin-bottom: 18px; }
        .field-label { display: block; font-size: 11px; font-weight: 600; color: #64748b; font-family: 'IBM Plex Mono', monospace; letter-spacing: 0.08em; text-transform: uppercase; margin-bottom: 8px; }
        .inp { width: 100%; background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.08); border-radius: 12px; padding: 12px 14px; color: #e2e8f0; font-size: 15px; font-family: 'Sarabun', sans-serif; outline: none; transition: border-color 0.2s, box-shadow 0.2s; resize: none; }
        .inp:focus { border-color: rgba(56,189,248,0.4); box-shadow: 0 0 0 3px rgba(56,189,248,0.07); }
        .inp::placeholder { color: #334155; }

        .priority-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }
        .priority-btn { padding: 10px 6px; border-radius: 10px; border: 1px solid rgba(255,255,255,0.07); background: rgba(255,255,255,0.02); color: #64748b; font-size: 13px; font-family: 'Sarabun', sans-serif; cursor: pointer; transition: all 0.15s; text-align: center; }
        .priority-btn.selected { border-color: var(--pc); background: color-mix(in srgb, var(--pc) 12%, transparent); color: var(--pc); font-weight: 600; }

        .attach-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
        .drop-zone { border: 1.5px dashed rgba(255,255,255,0.1); border-radius: 12px; padding: 20px; text-align: center; cursor: pointer; transition: all 0.2s; color: #475569; font-size: 13px; min-height: 110px; display: flex; align-items: center; justify-content: center; flex-direction: column; gap: 6px; }
        .drop-zone:hover { border-color: rgba(56,189,248,0.4); background: rgba(56,189,248,0.04); color: #38bdf8; }
        .drop-zone img { max-width: 100%; max-height: 120px; border-radius: 8px; object-fit: contain; }
        .drop-zone-label { font-size: 10px; font-family: 'IBM Plex Mono', monospace; color: #475569; text-transform: uppercase; letter-spacing: 0.08em; margin-bottom: 6px; }

        .file-chip-wrap { display: flex; align-items: center; gap: 8px; background: rgba(56,189,248,0.06); border: 1px solid rgba(56,189,248,0.2); border-radius: 10px; padding: 10px 12px; }
        .file-chip-icon { font-size: 22px; flex-shrink: 0; }
        .file-chip-name { font-size: 12px; color: #7dd3fc; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; min-width: 0; }
        .file-chip-ext { font-size: 10px; color: #38bdf8; font-family: 'IBM Plex Mono', monospace; background: rgba(56,189,248,0.1); border-radius: 4px; padding: 1px 5px; flex-shrink: 0; }

        .btn-row { display: flex; gap: 10px; justify-content: flex-end; margin-top: 20px; }
        .btn-cancel { padding: 11px 22px; border-radius: 12px; border: 1px solid rgba(255,255,255,0.08); background: transparent; color: #64748b; font-size: 14px; font-family: 'Sarabun', sans-serif; cursor: pointer; transition: all 0.15s; }
        .btn-cancel:hover { background: rgba(255,255,255,0.04); color: #94a3b8; }
        .btn-submit { padding: 11px 28px; border-radius: 12px; border: none; background: linear-gradient(135deg, #0ea5e9, #2563eb); color: #fff; font-size: 14px; font-weight: 700; font-family: 'Sarabun', sans-serif; cursor: pointer; box-shadow: 0 4px 16px rgba(14,165,233,0.2); display: flex; align-items: center; gap: 8px; }
        .btn-submit:disabled { opacity: 0.5; cursor: not-allowed; }

        .success-box { display: flex; align-items: center; gap: 10px; background: rgba(34,197,94,0.08); border: 1px solid rgba(34,197,94,0.2); border-radius: 12px; padding: 12px 16px; color: #4ade80; font-size: 14px; margin-bottom: 16px; }
        .error-box { display: flex; align-items: center; gap: 8px; background: rgba(239,68,68,0.08); border: 1px solid rgba(239,68,68,0.2); border-radius: 12px; padding: 10px 14px; color: #f87171; font-size: 13px; margin-bottom: 14px; }

        .log-list { display: flex; flex-direction: column; gap: 12px; }
        .log-card { background: rgba(15,20,35,0.9); border: 1px solid rgba(56,189,248,0.08); border-radius: 16px; padding: 18px 20px; transition: border-color 0.2s, transform 0.1s; cursor: pointer; -webkit-tap-highlight-color: transparent; }
        .log-card:hover { border-color: rgba(56,189,248,0.25); }
        .log-card:active { transform: scale(0.99); }
        .log-card.has-reply { border-color: rgba(56,189,248,0.2); background: rgba(14,165,233,0.04); }
        .log-card.resolved-card { border-color: rgba(34,197,94,0.2); background: rgba(34,197,94,0.04); }

        .log-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; margin-bottom: 8px; }
        .log-title { font-size: 15px; font-weight: 600; color: #f1f5f9; line-height: 1.3; }
        .badge { display: inline-flex; align-items: center; padding: 3px 10px; border-radius: 20px; font-size: 11px; font-weight: 600; white-space: nowrap; flex-shrink: 0; }
        .log-detail { font-size: 13px; color: #64748b; line-height: 1.5; margin-bottom: 10px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
        .log-footer { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
        .log-date { font-size: 11px; color: #334155; font-family: 'IBM Plex Mono', monospace; }
        .log-img { width: 100%; max-height: 140px; object-fit: cover; border-radius: 10px; margin-bottom: 10px; }

        .reply-preview { display: flex; align-items: flex-start; gap: 8px; background: rgba(56,189,248,0.06); border: 1px solid rgba(56,189,248,0.15); border-radius: 10px; padding: 10px 12px; margin-top: 10px; }
        .reply-author { font-size: 11px; color: #38bdf8; font-family: 'IBM Plex Mono', monospace; margin-bottom: 2px; font-weight: 600; }
        .reply-text { font-size: 12px; color: #7dd3fc; line-height: 1.4; }

        .empty-state { text-align: center; padding: 60px 20px; color: #334155; }
        .empty-icon { font-size: 40px; margin-bottom: 12px; }
        .loading-row { display: flex; align-items: center; justify-content: center; padding: 40px; gap: 10px; color: #475569; font-size: 14px; }

        @keyframes spin { to { transform: rotate(360deg); } }
        .spinner { width: 16px; height: 16px; border: 2px solid rgba(255,255,255,0.3); border-top-color: #fff; border-radius: 50%; animation: spin 0.7s linear infinite; }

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

        /* COMMENTS */
        .comment-list { display: flex; flex-direction: column; gap: 8px; margin-bottom: 12px; }
        .comment-bubble-admin { background: rgba(14,165,233,0.06); border: 1px solid rgba(14,165,233,0.15); border-radius: 4px 14px 14px 14px; padding: 10px 13px; }
        .comment-bubble-user { background: rgba(99,102,241,0.06); border: 1px solid rgba(99,102,241,0.15); border-radius: 14px 4px 14px 14px; align-self: flex-end; }
        .comment-header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 4px; gap: 8px; }
        .comment-author-admin { font-size: 11px; font-weight: 600; color: #38bdf8; font-family: 'IBM Plex Mono', monospace; }
        .comment-author-user { font-size: 11px; font-weight: 600; color: #a5b4fc; font-family: 'IBM Plex Mono', monospace; }
        .comment-time { font-size: 10px; color: #334155; flex-shrink: 0; }
        .comment-text { font-size: 13px; color: #94a3b8; line-height: 1.5; }

        /* Reply input */
        .reply-wrap { margin-top: 4px; }
        .reply-label { font-size: 10px; color: #475569; font-family: 'IBM Plex Mono', monospace; text-transform: uppercase; letter-spacing: 0.08em; margin-bottom: 8px; }
        .reply-input-wrap { display: flex; gap: 8px; }
        .reply-inp { flex: 1; background: rgba(99,102,241,0.05); border: 1px solid rgba(99,102,241,0.2); border-radius: 12px; padding: 10px 13px; color: #e2e8f0; font-size: 13px; font-family: 'Sarabun', sans-serif; outline: none; transition: border-color 0.2s; }
        .reply-inp:focus { border-color: rgba(99,102,241,0.45); box-shadow: 0 0 0 3px rgba(99,102,241,0.07); }
        .reply-inp::placeholder { color: #334155; }
        .btn-reply { padding: 10px 16px; border-radius: 12px; border: none; background: linear-gradient(135deg, #6366f1, #4f46e5); color: #fff; font-size: 13px; font-weight: 600; font-family: 'Sarabun', sans-serif; cursor: pointer; white-space: nowrap; display: flex; align-items: center; gap: 6px; }
        .btn-reply:disabled { opacity: 0.5; cursor: not-allowed; }

        .status-resolved-notice { display: flex; align-items: center; gap: 10px; background: rgba(34,197,94,0.08); border: 1px solid rgba(34,197,94,0.2); border-radius: 12px; padding: 14px 16px; margin-bottom: 14px; }
        .status-closed-notice { display: flex; align-items: center; gap: 10px; background: rgba(71,85,105,0.1); border: 1px solid rgba(71,85,105,0.2); border-radius: 12px; padding: 14px 16px; margin-bottom: 14px; }
        .btn-close-case { width: 100%; padding: 13px; border-radius: 12px; border: none; background: linear-gradient(135deg, #22c55e, #16a34a); color: #fff; font-size: 14px; font-weight: 700; font-family: 'Sarabun', sans-serif; cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 8px; box-shadow: 0 4px 16px rgba(34,197,94,0.2); margin-top: 16px; }
        .btn-close-case:disabled { opacity: 0.5; }

        @media (max-width: 768px) {
          .topbar { display: flex; }
          .sidebar { transform: translateX(-100%); }
          .sidebar.open { transform: translateX(0); }
          .main { margin-left: 0; padding: 16px; padding-top: calc(var(--topbar-h) + 16px); }
          .attach-grid { grid-template-columns: 1fr; }
          .priority-grid { grid-template-columns: repeat(2, 1fr); }
          .page-title { font-size: 18px; }
          .form-card { padding: 18px; }
          .btn-row { flex-direction: column; }
          .btn-submit, .btn-cancel { width: 100%; justify-content: center; }
        }
        @media (max-width: 480px) {
          .priority-grid { grid-template-columns: repeat(2, 1fr); }
        }
      `}</style>

      <div className="layout">
        <header className="topbar">
          <button className="hamburger" onClick={() => setSidebarOpen(o => !o)}>☰</button>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="topbar-logo" src="https://i.postimg.cc/RVy6cmjv/RSM-group-logo-outline-1.png" alt="RSM" />
          <span className="topbar-badge">USER</span>
        </header>

        <div className={`overlay ${sidebarOpen ? 'open' : ''}`} onClick={() => setSidebarOpen(false)} />

        <aside className={`sidebar ${sidebarOpen ? 'open' : ''}`}>
          <div className="sidebar-logo-wrap">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="sidebar-logo" src="https://i.postimg.cc/RVy6cmjv/RSM-group-logo-outline-1.png" alt="RSM" />
            <div className="sidebar-badge"><span className="dot" /> LOG</div>
          </div>
          <button className={`nav-item ${tab === 'new' ? 'active' : ''}`} onClick={() => navTo('new')}>
            <span style={{ fontSize: 16 }}>📝</span> แจ้งเคส
          </button>
          <button className={`nav-item ${tab === 'history' ? 'active' : ''}`} onClick={() => navTo('history')}>
            <span style={{ fontSize: 16 }}>📋</span> ประวัติของฉัน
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

        <main className="main">
          <div className="main-inner">
            {tab === 'new' ? (
              <>
                <div className="page-title">แจ้งเคสใหม่</div>
                <div className="page-sub">กรอกรายละเอียดปัญหาหรือข้อสังเกตที่พบในระบบ</div>
                <div className="form-card">
                  {submitSuccess && <div className="success-box">✅ แจ้งเคสสำเร็จแล้ว ทีมงานจะดำเนินการโดยเร็ว</div>}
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
                    <label className="field-label">แนบไฟล์</label>
                    <div className="attach-grid">
                      <div>
                        <div className="drop-zone-label">🖼 รูปภาพ</div>
                        <div className="drop-zone" onClick={() => fileRef.current?.click()}
                          onDragOver={e => e.preventDefault()} onDrop={handleDrop}>
                          {imagePreview
                            // eslint-disable-next-line @next/next/no-img-element
                            ? <img src={imagePreview} alt="preview" />
                            : <><div style={{ fontSize: 26 }}>🖼</div><div style={{ fontSize: 12 }}>คลิกหรือลากรูปภาพ</div><div style={{ fontSize: 10, color: '#1e293b' }}>PNG, JPG, WEBP</div></>
                          }
                        </div>
                        {imagePreview && (
                          <button style={{ marginTop: 6, background: 'none', border: 'none', color: '#f87171', fontSize: 12, cursor: 'pointer' }}
                            onClick={() => { setImageFile(null); setImagePreview(null) }}>✕ ลบรูป</button>
                        )}
                        <input ref={fileRef} type="file" accept="image/*" style={{ display: 'none' }}
                          onChange={e => { const f = e.target.files?.[0]; if (f) handleImageFile(f) }} />
                      </div>

                      <div>
                        <div className="drop-zone-label">📎 ไฟล์แนบ</div>
                        {attachFile ? (
                          <div className="file-chip-wrap" style={{ minHeight: 110, alignItems: 'flex-start', padding: 14 }}>
                            <div style={{ fontSize: 32 }}>{getFileIcon(attachFile.name)}</div>
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div className="file-chip-name">{attachFile.name}</div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 4 }}>
                                <span className="file-chip-ext">{getFileExt(attachFile.name)}</span>
                                <span style={{ fontSize: 11, color: '#475569' }}>{(attachFile.size / 1024 / 1024).toFixed(2)} MB</span>
                              </div>
                              <button style={{ marginTop: 8, background: 'none', border: 'none', color: '#f87171', fontSize: 12, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4 }}
                                onClick={() => setAttachFile(null)}>✕ ลบไฟล์</button>
                            </div>
                          </div>
                        ) : (
                          <div className="drop-zone" onClick={() => attachRef.current?.click()}
                            onDragOver={e => e.preventDefault()}
                            onDrop={e => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f && !f.type.startsWith('image/')) setAttachFile(f) }}>
                            <div style={{ fontSize: 26 }}>📎</div>
                            <div style={{ fontSize: 12 }}>คลิกหรือลากไฟล์</div>
                            <div style={{ fontSize: 10, color: '#1e293b' }}>Excel, PDF, ZIP, Word ฯลฯ</div>
                          </div>
                        )}
                        <input ref={attachRef} type="file"
                          accept=".pdf,.xlsx,.xls,.csv,.zip,.rar,.doc,.docx,.txt,.pptx,.ppt,.7z"
                          style={{ display: 'none' }}
                          onChange={e => { const f = e.target.files?.[0]; if (f) setAttachFile(f) }} />
                      </div>
                    </div>
                  </div>

                  <div className="btn-row">
                    <button className="btn-cancel" onClick={() => {
                      setTitle(''); setDetail(''); setPriority('medium')
                      setImageFile(null); setImagePreview(null); setAttachFile(null); setSubmitError('')
                    }}>ยกเลิก</button>
                    <button className="btn-submit" onClick={handleSubmit} disabled={submitting}>
                      {submitting ? <><div className="spinner" /> กำลังส่ง...</> : 'สร้างบันทึก'}
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="page-header">
                  <div className="page-title">ประวัติของฉัน</div>
                  <button onClick={fetchLogs} style={{ background: 'none', border: '1px solid rgba(56,189,248,0.2)', borderRadius: 8, padding: '6px 12px', color: '#38bdf8', fontSize: 12, cursor: 'pointer', fontFamily: 'IBM Plex Mono, monospace' }}>
                    🔄 รีเฟรช
                  </button>
                </div>
                <div className="page-sub">คลิกที่เคสเพื่อดูรายละเอียดและส่งข้อความถึงแอดมิน</div>

                {loadingLogs ? (
                  <div className="loading-row">
                    <div className="spinner" style={{ borderColor: 'rgba(56,189,248,0.3)', borderTopColor: '#38bdf8' }} />
                    กำลังโหลด...
                  </div>
                ) : logs.length === 0 ? (
                  <div className="empty-state">
                    <div className="empty-icon">📭</div>
                    <div style={{ fontSize: 14 }}>ยังไม่มีเคสที่แจ้งไว้</div>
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
          </div>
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

              <div className="modal-meta">
                <span className="badge" style={{ background: `color-mix(in srgb, ${STATUS_COLOR[selected.status]} 12%, transparent)`, color: STATUS_COLOR[selected.status], border: `1px solid color-mix(in srgb, ${STATUS_COLOR[selected.status]} 25%, transparent)` }}>{STATUS_LABEL[selected.status]}</span>
                <span className="badge" style={{ background: `color-mix(in srgb, ${PRIORITY_COLOR[selected.priority]} 12%, transparent)`, color: PRIORITY_COLOR[selected.priority], border: `1px solid color-mix(in srgb, ${PRIORITY_COLOR[selected.priority]} 25%, transparent)` }}>{PRIORITY_LABEL[selected.priority]}</span>
                <span style={{ fontSize: 11, color: '#334155', fontFamily: 'IBM Plex Mono, monospace' }}>{formatDate(selected.created_at)}</span>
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
                  <a href={selected.file_url} target="_blank" rel="noreferrer" style={{ textDecoration: 'none' }}>
                    <div className="file-chip-wrap" style={{ cursor: 'pointer' }}>
                      <span style={{ fontSize: 24 }}>{getFileIcon(selected.file_name)}</span>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div className="file-chip-name">{selected.file_name}</div>
                        <div style={{ fontSize: 11, color: '#38bdf8', marginTop: 2 }}>แตะเพื่อดาวน์โหลด ↓</div>
                      </div>
                      <span className="file-chip-ext">{getFileExt(selected.file_name)}</span>
                    </div>
                  </a>
                </div>
              )}

              {/* CHAT SECTION */}
              <div className="modal-section">
                <div className="modal-label">
                  การสนทนา {comments.length > 0 && `(${comments.length})`}
                </div>

                {loadingComments ? (
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', color: '#475569', fontSize: 13, padding: '10px 0' }}>
                    <div className="spinner" style={{ borderColor: 'rgba(56,189,248,0.3)', borderTopColor: '#38bdf8' }} /> กำลังโหลด...
                  </div>
                ) : comments.length === 0 ? (
                  <div style={{ fontSize: 13, color: '#334155', padding: '10px 0 12px' }}>ยังไม่มีข้อความ — ส่งข้อความถึงแอดมินได้เลยครับ</div>
                ) : (
                  <div className="comment-list">
             {comments.map(c => {
  const isUser = c.sender_type === 'user'
  return (
    <div key={c.id}
      className={isUser ? 'comment-bubble-user' : 'comment-bubble-admin'}
      style={{ padding: '10px 13px' }}
    >
      <div className="comment-header">
        <span className={isUser ? 'comment-author-user' : 'comment-author-admin'}>
          {isUser ? '👤' : '🛡'} {c.sender_name || c.admin_id}
        </span>
        <span className="comment-time">{formatDate(c.created_at)}</span>
      </div>
      {c.message && <div className="comment-text">{c.message}</div>}
      {c.attachment_url && c.attachment_name && (
        <a href={c.attachment_url} target="_blank" rel="noreferrer" style={{ textDecoration: 'none' }}>
          <div className="file-chip-wrap" style={{ marginTop: 8, cursor: 'pointer' }}>
            <span style={{ fontSize: 20 }}>{getFileIcon(c.attachment_name)}</span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="file-chip-name">{c.attachment_name}</div>
              <div style={{ fontSize: 10, color: '#38bdf8', marginTop: 2 }}>แตะเพื่อดาวน์โหลด ↓</div>
            </div>
            <span className="file-chip-ext">{getFileExt(c.attachment_name)}</span>
          </div>
        </a>
      )}
    </div>
  )
})}
                  </div>
                )}

                {/* Reply input — ซ่อนเมื่อ closed */}
                {selected.status !== 'closed' && (
                  <div className="reply-wrap">
                    <div className="reply-label">ส่งข้อความถึงแอดมิน</div>
                    <div className="reply-input-wrap">
                      <input
                        className="reply-inp"
                        placeholder="พิมพ์ข้อความเพิ่มเติม..."
                        value={replyText}
                        onChange={e => setReplyText(e.target.value)}
                        onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendReply() } }}
                      />
                      <button className="btn-reply" onClick={sendReply} disabled={sendingReply || !replyText.trim()}>
                        {sendingReply ? <div className="spinner" /> : '💬 ส่ง'}
                      </button>
                    </div>
                  </div>
                )}
              </div>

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

function LogCard({ log, onClick, supabase, formatDate }: {
  log: Log
  onClick: () => void
  supabase: ReturnType<typeof createClient>
  formatDate: (iso: string) => string
}) {
  const [latestComment, setLatestComment] = useState<{ admin_id: string; sender_type: string; sender_name: string | null; message: string } | null>(null)

  useEffect(() => {
    supabase.from('log_comments')
      .select('admin_id, sender_type, sender_name, message, created_at')
      .eq('log_id', log.id)
      .order('created_at', { ascending: false })
      .limit(1).maybeSingle()
      .then(({ data }) => { if (data) setLatestComment(data) })
  }, [log.id])

  const isResolved = log.status === 'resolved'
  const isClosed = log.status === 'closed'
  const hasAdminReply = latestComment?.sender_type === 'admin'

  return (
    <div
      className={`log-card ${hasAdminReply && !isClosed ? 'has-reply' : ''} ${isResolved ? 'resolved-card' : ''}`}
      onClick={onClick}
    >
      {log.image_url && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={log.image_url} alt="log" className="log-img" />
      )}
      <div className="log-header">
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 11, color: '#38bdf8', fontFamily: 'IBM Plex Mono, monospace', marginBottom: 3 }}>LOG-{log.log_number}</div>
          <div className="log-title">{log.title}</div>
        </div>
        <span className="badge" style={{ background: `color-mix(in srgb, ${STATUS_COLOR[log.status]} 12%, transparent)`, color: STATUS_COLOR[log.status], border: `1px solid color-mix(in srgb, ${STATUS_COLOR[log.status]} 25%, transparent)` }}>
          {STATUS_LABEL[log.status]}
        </span>
      </div>
      <div className="log-detail">{log.detail}</div>

      {log.file_name && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8, fontSize: 12, color: '#64748b' }}>
          <span>{getFileIcon(log.file_name)}</span>
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{log.file_name}</span>
        </div>
      )}

      <div className="log-footer">
        <span className="badge" style={{ background: `color-mix(in srgb, ${PRIORITY_COLOR[log.priority]} 12%, transparent)`, color: PRIORITY_COLOR[log.priority], border: `1px solid color-mix(in srgb, ${PRIORITY_COLOR[log.priority]} 25%, transparent)` }}>
          {PRIORITY_LABEL[log.priority]}
        </span>
        <span className="log-date">{formatDate(log.created_at)}</span>
      </div>

      {/* แสดง comment ล่าสุด */}
      {latestComment && (
        <div className="reply-preview" style={{
          borderColor: latestComment.sender_type === 'admin'
            ? 'rgba(56,189,248,0.15)' : 'rgba(99,102,241,0.15)',
          background: latestComment.sender_type === 'admin'
            ? 'rgba(56,189,248,0.06)' : 'rgba(99,102,241,0.06)',
        }}>
          <span style={{ fontSize: 14, flexShrink: 0 }}>
            {latestComment.sender_type === 'admin' ? '🛡' : '💬'}
          </span>
          <div>
            <div className="reply-author" style={{
              color: latestComment.sender_type === 'admin' ? '#38bdf8' : '#a5b4fc'
            }}>
              {latestComment.sender_name || latestComment.admin_id}
            </div>
            <div className="reply-text" style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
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