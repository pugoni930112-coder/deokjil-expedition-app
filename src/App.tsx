
import { Component, useEffect, useState, type ReactNode } from 'react'
import { BrowserRouter, Routes, Route, Link, Navigate } from 'react-router-dom'
import type { Session } from '@supabase/supabase-js'
import Home from './pages/Home'
import Records from './pages/Records'
import Marketplace from './pages/Marketplace'
import RestaurantMap from './pages/RestaurantMap'
import Signup from './pages/Signup'
import PasswordReset from './pages/PasswordReset'
import AccountSettings from './pages/AccountSettings'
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

function SubPage({
  title,
  description,
}: {
  title: string
  description: string
}) {
  return (
    <section
      style={{
        minHeight: '65vh',
        padding: '100px 8%',
        textAlign: 'center',
        background: '#090909',
      }}
    >
      <span className="section-label">OUR FAN JOURNEY</span>
      <h1 style={{ fontSize: '36px', marginTop: '25px' }}>
        {title}
      </h1>
      <p style={{ color: '#999', marginTop: '20px' }}>
        {description}
      </p>
      <Link
        to="/"
        className="hero-button"
        style={{ marginTop: '35px' }}
      >
        HOME으로 돌아가기 →
      </Link>
    </section>
  )
}

function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [isSessionLoading, setIsSessionLoading] = useState(true)
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false)
  const [runtimeError, setRuntimeError] = useState('')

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
            <Link to="/market/photocards">포카 교환</Link>
            <Link to="/market/goods">굿즈 판매</Link>
          </nav>

          <div className="header-actions">
            {session && <Link className="account-link" to="/account">내 정보 변경</Link>}
            <button className="login-button" onClick={handleAuthButtonClick}>
              {session ? '로그아웃' : '로그인'}
            </button>
            {!session && <Link className="signup-link" to="/signup">회원가입</Link>}
          </div>
        </header>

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
              path="/records"
              element={
                <Records
                  userId={session?.user.id}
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
              element={
                <SubPage
                  title="정보 공유"
                  description="팬들과 유용한 소식과 정보를 나눠요."
                />
              }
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
