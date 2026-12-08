import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import type { Session } from '@supabase/supabase-js'
import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabase'
import './AccountSettings.css'

function AccountSettings({ session }: { session: Session }) {
  const navigate = useNavigate()
  const [nickname, setNickname] = useState('')
  const [phoneNumber, setPhoneNumber] = useState('')
  const [isSavingProfile, setIsSavingProfile] = useState(false)
  const [profileMessage, setProfileMessage] = useState('')
  const [profileError, setProfileError] = useState('')
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [isSavingPassword, setIsSavingPassword] = useState(false)
  const [passwordMessage, setPasswordMessage] = useState('')
  const [passwordError, setPasswordError] = useState('')
  const [deletePassword, setDeletePassword] = useState('')
  const [deleteConfirmation, setDeleteConfirmation] = useState('')
  const [isDeletingAccount, setIsDeletingAccount] = useState(false)
  const [deleteError, setDeleteError] = useState('')

  useEffect(() => {
    const metadata = session.user.user_metadata
    setNickname(typeof metadata.nickname === 'string' ? metadata.nickname : '')
    setPhoneNumber(typeof metadata.phone_number === 'string' ? metadata.phone_number : '')
  }, [session.user.id])

  const handleProfileSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setProfileMessage('')
    setProfileError('')

    const normalizedNickname = nickname.trim()
    if (normalizedNickname.length < 2 || normalizedNickname.length > 20 || !/^[\p{L}\p{N}_ -]+$/u.test(normalizedNickname)) {
      setProfileError('닉네임은 한글, 영문, 숫자, 공백, 밑줄, 하이픈을 사용해 2~20자로 입력해 주세요.')
      return
    }

    const normalizedPhone = phoneNumber.trim().replace(/[\s().-]/g, '')
    if (!/^\+?\d{8,15}$/.test(normalizedPhone)) {
      setProfileError('휴대폰 번호를 국가번호와 함께 입력해 주세요. 예: +82 10-1234-5678')
      return
    }
    if (!isSupabaseConfigured()) {
      setProfileError('계정 서버 설정을 확인할 수 없어요.')
      return
    }

    setIsSavingProfile(true)
    try {
      const client = getSupabaseClient()
      const { error } = await client.auth.updateUser({
        data: {
          ...session.user.user_metadata,
          nickname: normalizedNickname,
          phone_number: normalizedPhone,
        },
      })
      if (error) throw error
      const { error: refreshError } = await client.auth.refreshSession()
      if (refreshError) {
        setProfileMessage('내 정보는 저장했어요. 다음 로그인부터 변경한 닉네임이 적용돼요.')
        return
      }
      const { error: syncError } = await client.rpc('sync_my_fan_restaurant_contribution_author_label')
      setProfileMessage(syncError
        ? '내 정보는 저장했지만 기존 맛집 작성자명을 업데이트하지 못했어요.'
        : '내 정보와 맛집 작성자명을 저장했어요.')
    } catch {
      setProfileError('내 정보를 저장하지 못했어요. 잠시 후 다시 시도해 주세요.')
    } finally {
      setIsSavingProfile(false)
    }
  }

  const handlePasswordSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setPasswordMessage('')
    setPasswordError('')

    if (newPassword.length < 8) {
      setPasswordError('새 비밀번호는 8자 이상으로 입력해 주세요.')
      return
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('새 비밀번호가 서로 일치하지 않아요.')
      return
    }
    if (!isSupabaseConfigured()) {
      setPasswordError('계정 서버 설정을 확인할 수 없어요.')
      return
    }

    setIsSavingPassword(true)
    try {
      const client = getSupabaseClient()
      const { error: verificationError } = await client.auth.signInWithPassword({
        email: session.user.email || '',
        password: currentPassword,
      })
      if (verificationError) {
        setPasswordError('현재 비밀번호가 일치하지 않아요.')
        return
      }

      const { error: updateError } = await client.auth.updateUser({ password: newPassword })
      if (updateError) throw updateError
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      setPasswordMessage('비밀번호를 변경했어요.')
    } catch {
      setPasswordError('비밀번호를 변경하지 못했어요. 잠시 후 다시 시도해 주세요.')
    } finally {
      setIsSavingPassword(false)
    }
  }

  const handleAccountDelete = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setDeleteError('')
    if (deleteConfirmation.trim() !== '탈퇴') {
      setDeleteError('확인 칸에 ‘탈퇴’를 입력해 주세요.')
      return
    }
    if (!deletePassword) {
      setDeleteError('현재 비밀번호를 입력해 주세요.')
      return
    }
    setIsDeletingAccount(true)
    try {
      const client = getSupabaseClient()
      const { error: reauthError } = await client.auth.signInWithPassword({
        email: session.user.email || '',
        password: deletePassword,
      })
      if (reauthError) throw new Error('현재 비밀번호가 일치하지 않아요.')
      const { data, error } = await client.functions.invoke('account-management', { body: { action: 'self-delete' } })
      if (error || data?.error) throw new Error(data?.error || '탈퇴 처리 중 문제가 생겼어요. 잠시 후 다시 시도해 주세요.')
      await client.auth.signOut({ scope: 'local' })
      navigate('/', { replace: true })
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : '탈퇴 처리 중 문제가 생겼어요. 잠시 후 다시 시도해 주세요.')
    } finally {
      setIsDeletingAccount(false)
    }
  }

  return (
    <section className="account-page">
      <div className="account-card">
        <div className="account-card-header">
          <span className="section-label">ACCOUNT SETTINGS</span>
          <Link className="account-close" to="/" aria-label="내 정보 변경 닫기">×</Link>
        </div>
        <h1>내 정보 변경</h1>
        <p className="account-description">계정 정보와 비밀번호를 관리할 수 있어요.</p>

        <form className="account-form" onSubmit={handleProfileSubmit}>
          <h2>기본 정보</h2>
          <label className="record-modal-label" htmlFor="account-email">
            이메일 주소
            <input id="account-email" type="email" value={session.user.email || ''} readOnly disabled />
          </label>
          <label className="record-modal-label" htmlFor="account-nickname">
            닉네임
            <input
              id="account-nickname"
              type="text"
              autoComplete="nickname"
              minLength={2}
              maxLength={20}
              required
              value={nickname}
              onChange={(event) => setNickname(event.target.value)}
            />
          </label>
          <label className="record-modal-label" htmlFor="account-phone">
            휴대폰 번호
            <input
              id="account-phone"
              type="tel"
              autoComplete="tel"
              required
              value={phoneNumber}
              onChange={(event) => setPhoneNumber(event.target.value)}
              placeholder="+82 10-1234-5678"
            />
          </label>
          <p className="account-note">휴대폰 번호는 SMS 인증에 사용하지 않으며 다른 이용자에게 공개되지 않아요.</p>
          {profileMessage && <p className="signup-message" role="status">{profileMessage}</p>}
          {profileError && <p className="signup-error" role="alert">{profileError}</p>}
          <button className="record-save-button account-submit" type="submit" disabled={isSavingProfile}>
            {isSavingProfile ? '저장 중…' : '기본 정보 저장'}
          </button>
        </form>

        <form className="account-form account-password-form" onSubmit={handlePasswordSubmit}>
          <h2>비밀번호 변경</h2>
          <label className="record-modal-label" htmlFor="account-current-password">
            현재 비밀번호
            <input
              id="account-current-password"
              type="password"
              autoComplete="current-password"
              required
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
            />
          </label>
          <label className="record-modal-label" htmlFor="account-new-password">
            새 비밀번호
            <input
              id="account-new-password"
              type="password"
              autoComplete="new-password"
              minLength={8}
              required
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              placeholder="8자 이상 입력해 주세요"
            />
          </label>
          <label className="record-modal-label" htmlFor="account-confirm-password">
            새 비밀번호 확인
            <input
              id="account-confirm-password"
              type="password"
              autoComplete="new-password"
              minLength={8}
              required
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
            />
          </label>
          {passwordMessage && <p className="signup-message" role="status">{passwordMessage}</p>}
          {passwordError && <p className="signup-error" role="alert">{passwordError}</p>}
          <button className="record-save-button account-submit" type="submit" disabled={isSavingPassword}>
            {isSavingPassword ? '변경 중…' : '비밀번호 변경'}
          </button>
          <Link className="account-reset-link" to="/password-reset">현재 비밀번호를 잊으셨나요? 이메일로 재설정</Link>
        </form>

        <form className="account-form account-delete-form" onSubmit={handleAccountDelete}>
          <h2>회원 탈퇴</h2>
          <p>탈퇴하면 계정과 함께 작성한 게시글, 원정 기록, 댓글, 교환 대화와 저장 파일이 삭제되며 복구할 수 없어요.</p>
          <label className="record-modal-label" htmlFor="account-delete-password">
            본인 확인을 위해 현재 비밀번호를 입력해 주세요.
            <input id="account-delete-password" type="password" autoComplete="current-password" required value={deletePassword} onChange={(event) => setDeletePassword(event.target.value)} />
          </label>
          <label className="record-modal-label" htmlFor="account-delete-confirmation">
            확인을 위해 ‘탈퇴’를 입력해 주세요.
            <input id="account-delete-confirmation" type="text" autoComplete="off" required value={deleteConfirmation} onChange={(event) => setDeleteConfirmation(event.target.value)} />
          </label>
          {deleteError && <p className="signup-error" role="alert">{deleteError}</p>}
          <button className="account-delete-button" type="submit" disabled={isDeletingAccount}>
            {isDeletingAccount ? '탈퇴 처리 중…' : '계정 탈퇴'}
          </button>
        </form>
      </div>
    </section>
  )
}

export default AccountSettings
