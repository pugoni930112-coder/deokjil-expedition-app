
import { Component, useEffect, useRef, useState, type ReactNode } from 'react'
import { BrowserRouter, Routes, Route, Link, Navigate } from 'react-router-dom'
import type { Session } from '@supabase/supabase-js'
import Home from './pages/Home'
import Records from './pages/Records'
import Marketplace from './pages/Marketplace'
import RestaurantMap from './pages/RestaurantMap'
import Signup from './pages/Signup'
import PasswordReset from './pages/PasswordReset'
import AccountSettings from './pages/AccountSettings'
import AdminMembers from './pages/AdminMembers'
import Community from './pages/Community'
import AuthModal from './components/AuthModal'
import { getSupabaseClient, isSupabaseConfigured } from './lib/supabase'
import './App.css'

class RestaurantMapErrorBoundary extends Component<{ children: ReactNode }, { error: string }> {
  state = { error: '' }

  static getDerivedStateFromError(error: Error) {
    return { error: error.message || '알 수 없는 화면 오류' }
  }

  componentDidCatch(error: Error) {
    console.error('Restaurant map screen failed:', error)
  }

  render() {
    if (this.state.error) {
      return (
        <section style={{ minHeight: '70vh', padding: '80px 8%', background: '#090909', color: '#fff' }} role="alert">
          <h1>맛집 지도를 표시하지 못했어요</h1>
          <p style={{ color: '#b8bec5' }}>오류 내용: {this.state.error}</p>
          <button type="button" onClick={() => window.location.reload()}>페이지 다시 불러오기</button>
        </section>
      )
    }
    return this.props.children
  }
}

function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [isSessionLoading, setIsSessionLoading] = useState(true)
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false)
  const [runtimeError, setRuntimeError] = useState('')
  const [unreadChatCount, setUnreadChatCount] = useState(0)
  const [chatNotice, setChatNotice] = useState(false)
  const [isAdmin, setIsAdmin] = useState(false)
  const [isAdminCheckLoading, setIsAdminCheckLoading] = useState(true)
  const previousUnreadChatCount = useRef<number | null>(null)

  useEffect(() => {
    const handleWindowError = (event: ErrorEvent) => {
      setRuntimeError(event.message || '브라우저에서 화면 오류가 발생했어요.')
    }
    const handleUnhandledRejection = (event: PromiseRejectionEvent) => {
      const reason = event.reason
      setRuntimeError(reason instanceof Error ? reason.message : String(reason || '비동기 화면 오류가 발생했어요.'))
    }
    window.addEventListener('error', handleWindowError)
    window.addEventListener('unhandledrejection', handleUnhandledRejection)
    return () => {
      window.removeEventListener('error', handleWindowError)
      window.removeEventListener('unhandledrejection', handleUnhandledRejection)
    }
  }, [])

  useEffect(() => {
    const userId = session?.user.id
    if (!userId || isSessionLoading) {
      previousUnreadChatCount.current = null
      setUnreadChatCount(0)
      setChatNotice(false)
      return
    }

    let active = true
    const refreshUnreadChats = async () => {
      const client = getSupabaseClient()
      const { data: threads, error: threadsError } = await client
        .from('fan_marketplace_chats')
        .select('id')
      if (!active || threadsError) return
      const threadIds = (threads || []).map((thread) => thread.id)
      if (!threadIds.length) {
        if (active) {
          const previous = previousUnreadChatCount.current
          if (previous !== null && previous > 0) setChatNotice(false)
          previousUnreadChatCount.current = 0
          setUnreadChatCount(0)
        }
        return
      }

      const [{ data: reads, error: readsError }, { data: messages, error: messagesError }] = await Promise.all([
        client.from('fan_marketplace_chat_reads').select('conversation_id, last_read_at').eq('user_id', userId).in('conversation_id', threadIds),
        client.from('fan_marketplace_chat_messages').select('conversation_id, sender_id, created_at').in('conversation_id', threadIds),
      ])
      if (!active || readsError || messagesError) return
      const readAtByThread = new Map((reads || []).map((read) => [read.conversation_id, new Date(read.last_read_at).getTime()]))
      const nextCount = (messages || []).reduce((count, message) => {
        const lastReadAt = readAtByThread.get(message.conversation_id) ?? 0
        return message.sender_id !== userId && new Date(message.created_at).getTime() > lastReadAt ? count + 1 : count
      }, 0)
      const previous = previousUnreadChatCount.current
      if (previous !== null && nextCount > previous) setChatNotice(true)
      if (previous !== null && nextCount === 0) setChatNotice(false)
      previousUnreadChatCount.current = nextCount
      setUnreadChatCount(nextCount)
    }

    void refreshUnreadChats()
    window.addEventListener('marketplace-chat-read', refreshUnreadChats)
    const timer = window.setInterval(() => void refreshUnreadChats(), 10000)
    return () => {
      active = false
      window.clearInterval(timer)
      window.removeEventListener('marketplace-chat-read', refreshUnreadChats)
    }
  }, [isSessionLoading, session?.user.id])

  useEffect(() => {
    if (!isSupabaseConfigured()) {
      setIsSessionLoading(false)
      return
    }

    const supabase = getSupabaseClient()
    let isMounted = true

    void supabase.auth.getSession().then(({ data }) => {
      if (isMounted) {
        setSession(data.session)
        setIsSessionLoading(false)
      }
    }).catch(() => {
      if (isMounted) setIsSessionLoading(false)
    })

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession)
      setIsSessionLoading(false)
    })

    return () => {
      isMounted = false
      subscription.unsubscribe()
    }
  }, [])

  useEffect(() => {
    const userId = session?.user.id
    if (!userId || isSessionLoading) {
      setIsAdmin(false)
      setIsAdminCheckLoading(!isSessionLoading && Boolean(userId))
      return
    }
    let active = true
    setIsAdminCheckLoading(true)
    void getSupabaseClient().functions.invoke('account-management', { body: { action: 'check-admin' } })
      .then(({ data, error }) => {
        if (!active) return
        setIsAdmin(!error && data?.isAdmin === true)
        setIsAdminCheckLoading(false)
      })
    return () => { active = false }
  }, [isSessionLoading, session?.user.id])

  useEffect(() => {
    if (!session?.user.id || isSessionLoading) return
    let active = true
    const recordActivity = async () => {
      if (document.visibilityState !== 'visible') return
      const { error } = await getSupabaseClient().functions.invoke('account-management', { body: { action: 'record-activity' } })
      if (active && error) console.warn('최근 접속 시각을 저장하지 못했어요.')
    }
    const onVisibilityChange = () => { if (document.visibilityState === 'visible') void recordActivity() }
    void recordActivity()
    const timer = window.setInterval(() => void recordActivity(), 60000)
    document.addEventListener('visibilitychange', onVisibilityChange)
    window.addEventListener('focus', onVisibilityChange)
    return () => {
      active = false
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      window.removeEventListener('focus', onVisibilityChange)
    }
  }, [isSessionLoading, session?.user.id])

  const handleAuthButtonClick = async () => {
    if (!session) {
      setIsAuthModalOpen(true)
      return
    }

    const { error } = await getSupabaseClient().auth.signOut()
    if (error) window.alert(`로그아웃하지 못했어요: ${error.message}`)
  }

  return (
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <div className="app">
        {/* HEADER */}
        <header className="header">
          <Link className="logo" to="/">
            <img
              className="logo-image"
              src={`${import.meta.env.BASE_URL}penguin-logo.png`}
              alt="덕질 원정대 펭귄 로고"
            />
            <span>덕질 원정대</span>
          </Link>

          <nav className="nav">
            <Link to="/">HOME</Link>
            <Link to="/records">원정 기록</Link>
            <Link to="/map">맛집 지도</Link>
            <Link to="/community">정보 공유</Link>
            <Link to="/market/photocards" aria-label={`포카 교환${unreadChatCount ? `, 읽지 않은 채팅 ${unreadChatCount}개` : ''}`}>포카 교환{unreadChatCount > 0 && <span className="nav-unread-badge">{unreadChatCount > 99 ? '99+' : unreadChatCount}</span>}</Link>
            <Link to="/market/goods">굿즈 판매</Link>
            {isAdmin && <Link to="/admin/members">회원 관리</Link>}
          </nav>

          <div className="header-actions">
            {session && <Link className="account-link" to="/account">내 정보 변경</Link>}
            <button className="login-button" onClick={handleAuthButtonClick}>
              {session ? '로그아웃' : '로그인'}
            </button>
            {!session && <Link className="signup-link" to="/signup">회원가입</Link>}
          </div>
        </header>

        {chatNotice && unreadChatCount > 0 && <div className="global-chat-notice" role="status" aria-live="polite">
          <span>읽지 않은 채팅이 {unreadChatCount}개 있어요.</span>
          <Link to="/market/photocards?openChat=1" onClick={() => setChatNotice(false)}>채팅 보기</Link>
          <button type="button" aria-label="알림 닫기" onClick={() => setChatNotice(false)}>×</button>
        </div>}

        {/* APP SCREENS */}
        <main>
          {runtimeError && (
            <div role="alert" style={{ position: 'fixed', zIndex: 3000, top: 12, left: '50%', transform: 'translateX(-50%)', width: 'min(92vw, 720px)', padding: '12px 16px', border: '1px solid #a74f4f', borderRadius: 6, background: '#251516', color: '#ffd8d8', fontSize: 13 }}>
              화면 오류: {runtimeError}
            </div>
          )}
          <Routes>
            <Route path="/" element={<Home />} />
            <Route
              path="/signup"
              element={session
                ? <Navigate to="/" replace />
                : <Signup onRequireSignIn={() => setIsAuthModalOpen(true)} />}
            />
            <Route path="/password-reset" element={<PasswordReset />} />
            <Route
              path="/account"
              element={isSessionLoading
                ? <section className="account-loading" role="status">로그인 정보를 확인하고 있어요…</section>
                : session
                  ? <AccountSettings session={session} />
                  : <Navigate to="/" replace />}
            />
            <Route
              path="/admin/members"
              element={!session
                ? <Navigate to="/" replace />
                : isAdminCheckLoading
                  ? <section className="account-loading" role="status">운영자 권한을 확인하고 있어요…</section>
                  : isAdmin
                    ? <AdminMembers />
                    : <Navigate to="/" replace />}
            />

           <Route
              path="/records"
              element={
                <Records
                  userId={session?.user.id}
                  userNickname={typeof session?.user.user_metadata.nickname === 'string' ? session.user.user_metadata.nickname : undefined}
                  onRequireSignIn={() => setIsAuthModalOpen(true)}
                />
              }
            />

            <Route
              path="/map"
              element={
                <RestaurantMapErrorBoundary>
                  <RestaurantMap
                    userId={session?.user.id}
                    onRequireSignIn={() => setIsAuthModalOpen(true)}
                  />
                </RestaurantMapErrorBoundary>
              }
            />

            <Route
              path="/community"
              element={<Community userId={session?.user.id} onRequireSignIn={() => setIsAuthModalOpen(true)} />}
            />

            <Route
              path="/market/photocards"
              element={
                <Marketplace
                  listingType="photocard_exchange"
                  userId={session?.user.id}
                  onRequireSignIn={() => setIsAuthModalOpen(true)}
                />
              }
            />

            <Route
              path="/market/goods"
              element={
                <Marketplace
                  listingType="goods_sale"
                  userId={session?.user.id}
                  onRequireSignIn={() => setIsAuthModalOpen(true)}
                />
              }
            />

            <Route path="/archive" element={<Navigate to="/market/photocards" replace />} />
          </Routes>
        </main>

        {/* FOOTER */}
        <footer className="footer">
          <span>✦ 덕질 원정대</span>
          <div className="footer-owner">
            <strong>마로 <span>(MARO)</span></strong>
            <a href="https://twitter.com/kssooni" target="_blank" rel="noreferrer" aria-label="마로의 트위터 프로필 @kssooni">
              <span aria-hidden="true">𝕏</span> @kssooni
            </a>
          </div>
          <p>FAN-MADE COMMUNITY · NOT OFFICIALLY AFFILIATED</p>
        </footer>

        {isAuthModalOpen && (
          <AuthModal onClose={() => setIsAuthModalOpen(false)} />
        )}
      </div>
    </BrowserRouter>
  )
}

export default App
