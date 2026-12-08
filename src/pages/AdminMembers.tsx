import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { getSupabaseClient } from '../lib/supabase'
import './AdminMembers.css'

type Member = {
  id: string
  email: string
  nickname: string
  created_at: string
  last_sign_in_at: string | null
  last_seen_at: string | null
  is_admin: boolean
}

function formatAccessDate(value: string) {
  return new Date(value).toLocaleString('ko-KR', {
    year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit',
  })
}

function AdminMembers() {
  const [members, setMembers] = useState<Member[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [workingId, setWorkingId] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  const loadMembers = useCallback(async () => {
    setIsLoading(true)
    setError('')
    const { data, error: requestError } = await getSupabaseClient().functions.invoke('account-management', {
      body: { action: 'list-users' },
    })
    if (requestError || !data?.isAdmin) {
      setError(data?.error || '회원 목록을 불러오지 못했어요. 운영자 권한을 확인해 주세요.')
      setMembers([])
    } else {
      setMembers((data.users || []) as Member[])
    }
    setIsLoading(false)
  }, [])

  useEffect(() => { void loadMembers() }, [loadMembers])

  const changeAdminRole = async (member: Member) => {
    const nextRole = !member.is_admin
    const prompt = nextRole
      ? `${member.nickname}님에게 운영자 권한을 부여할까요? 회원 관리 기능을 사용할 수 있게 됩니다.`
      : `${member.nickname}님의 운영자 권한을 해제할까요?`
    if (!window.confirm(prompt)) return
    setWorkingId(member.id)
    setError('')
    setMessage('')
    const { data, error: requestError } = await getSupabaseClient().functions.invoke('account-management', {
      body: { action: 'set-admin', userId: member.id, isAdmin: nextRole },
    })
    if (requestError || data?.error) setError(data?.error || '운영자 권한을 변경하지 못했어요.')
    else {
      setMessage(nextRole ? `${member.nickname}님을 운영자로 지정했어요.` : `${member.nickname}님의 운영자 권한을 해제했어요.`)
      await loadMembers()
    }
    setWorkingId('')
  }

  const deleteMember = async (member: Member) => {
    const typedEmail = window.prompt(
      `${member.nickname} (${member.email}) 회원을 탈퇴 처리할까요?\n게시글, 댓글, 원정 기록, 교환 대화와 계정 파일이 함께 삭제됩니다. 진행하려면 이메일 주소를 입력해 주세요.`,
    )
    if (typedEmail !== member.email) return
    setWorkingId(member.id)
    setError('')
    setMessage('')
    const { data, error: requestError } = await getSupabaseClient().functions.invoke('account-management', {
      body: { action: 'delete-user', userId: member.id },
    })
    if (requestError || data?.error) setError(data?.error || '회원 탈퇴 처리를 완료하지 못했어요.')
    else {
      setMessage(`${member.nickname} 회원의 계정과 연결 자료를 삭제했어요.`)
      await loadMembers()
    }
    setWorkingId('')
  }

  return (
    <section className="admin-members-page">
      <div className="admin-members-card">
        <header className="admin-members-header">
          <div>
            <span className="section-label">ADMINISTRATION</span>
            <h1>회원 관리</h1>
            <p>가입 회원과 운영자 권한을 관리할 수 있어요.</p>
          </div>
          <Link to="/" aria-label="홈으로">×</Link>
        </header>
        {message && <p className="admin-members-message" role="status">{message}</p>}
        {error && <p className="admin-members-error" role="alert">{error}</p>}
        <div className="admin-members-summary">회원 <strong>{members.length}</strong></div>
        {isLoading ? <p className="admin-members-empty">회원 목록을 불러오는 중이에요…</p> : members.length === 0 ? (
          <p className="admin-members-empty">표시할 회원이 없어요.</p>
        ) : (
          <ul className="admin-member-list">
            {members.map((member) => (
              <li key={member.id} className="admin-member-row">
                <div className="admin-member-info">
                  <div className="admin-member-name"><strong>{member.nickname}</strong>{member.is_admin && <span>운영자</span>}</div>
                  <span>{member.email}</span>
                  <small>가입 {new Date(member.created_at).toLocaleDateString('ko-KR')} · {member.last_seen_at
                    ? `최근 접속 ${formatAccessDate(member.last_seen_at)}`
                    : member.last_sign_in_at
                      ? `사이트 접속 기록 없음 · 마지막 로그인 ${formatAccessDate(member.last_sign_in_at)}`
                      : '접속 기록 없음'}</small>
                </div>
                <div className="admin-member-actions">
                  <button type="button" className="admin-role-button" disabled={workingId === member.id} onClick={() => void changeAdminRole(member)}>
                    {workingId === member.id ? '처리 중…' : member.is_admin ? '운영자 해제' : '운영자 지정'}
                  </button>
                  {!member.is_admin && <button type="button" className="admin-delete-button" disabled={workingId === member.id} onClick={() => void deleteMember(member)}>
                    {workingId === member.id ? '처리 중…' : '회원 탈퇴'}
                  </button>}
                </div>
              </li>
            ))}
          </ul>
        )}
        <p className="admin-members-note">회원 탈퇴 시 해당 계정의 게시글, 댓글, 원정 기록, 교환 대화와 저장 파일이 삭제됩니다. 운영자 계정은 먼저 운영자 권한을 해제해야 탈퇴 처리할 수 있어요.</p>
      </div>
    </section>
  )
}

export default AdminMembers
