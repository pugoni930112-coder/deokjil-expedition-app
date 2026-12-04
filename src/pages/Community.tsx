import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabase'
import './Community.css'

const categories = ['정보', '공연·티켓', '굿즈', '맛집·장소', '자유'] as const
type CommunityCategory = typeof categories[number]
type CommunityPost = {
  id: string
  category: CommunityCategory
  title: string
  content: string
  author_nickname: string
  created_at: string
}

type CommunityProps = {
  userId?: string
  onRequireSignIn: () => void
}

function Community({ userId, onRequireSignIn }: CommunityProps) {
  const [posts, setPosts] = useState<CommunityPost[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [isComposerOpen, setIsComposerOpen] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [activeCategory, setActiveCategory] = useState<'전체' | CommunityCategory>('전체')
  const [search, setSearch] = useState('')
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [category, setCategory] = useState<CommunityCategory>('정보')
  const [selectedPost, setSelectedPost] = useState<CommunityPost | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const loadPosts = useCallback(async () => {
    if (!isSupabaseConfigured()) {
      setPosts([])
      setIsLoading(false)
      return
    }

    setIsLoading(true)
    const { data, error: loadError } = await getSupabaseClient()
      .from('fan_community_posts_public')
      .select('id, category, title, content, author_nickname, created_at')
      .order('created_at', { ascending: false })
      .limit(100)

    if (loadError) {
      setError(`게시글을 불러오지 못했어요: ${loadError.message}`)
      setPosts([])
    } else {
      setError('')
      setPosts((data || []) as CommunityPost[])
    }
    setIsLoading(false)
  }, [])

  useEffect(() => {
    void loadPosts()
  }, [loadPosts])

  const visiblePosts = useMemo(() => {
    const normalizedSearch = search.trim().toLocaleLowerCase('ko-KR')
    return posts.filter((post) => {
      const matchesCategory = activeCategory === '전체' || post.category === activeCategory
      const matchesSearch = !normalizedSearch
        || post.title.toLocaleLowerCase('ko-KR').includes(normalizedSearch)
        || post.content.toLocaleLowerCase('ko-KR').includes(normalizedSearch)
        || post.author_nickname.toLocaleLowerCase('ko-KR').includes(normalizedSearch)
      return matchesCategory && matchesSearch
    })
  }, [activeCategory, posts, search])

  const handleWriteClick = () => {
    if (!userId) {
      onRequireSignIn()
      return
    }
    setTitle('')
    setContent('')
    setError('')
    setIsComposerOpen(true)
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError('')
    setNotice('')
    const normalizedTitle = title.trim()
    const normalizedContent = content.trim()

    if (normalizedTitle.length < 2 || normalizedTitle.length > 100) {
      setError('제목은 2~100자로 입력해 주세요.')
      return
    }
    if (!normalizedContent || normalizedContent.length > 5000) {
      setError('내용을 입력해 주세요. (최대 5,000자)')
      return
    }
    if (!userId) {
      onRequireSignIn()
      return
    }

    setIsSaving(true)
    const { error: saveError } = await getSupabaseClient()
      .from('fan_community_posts')
      .insert({
        user_id: userId,
        category,
        title: normalizedTitle,
        content: normalizedContent,
      })

    if (saveError) {
      setError(`글을 등록하지 못했어요: ${saveError.message}`)
    } else {
      setIsComposerOpen(false)
      setNotice('글을 등록했어요.')
      await loadPosts()
    }
    setIsSaving(false)
  }

  return (
    <section className="community-page">
      <header className="community-heading">
        <span className="section-label">FAN COMMUNITY</span>
        <h1>정보 공유</h1>
        <p>공연 소식부터 팬들만 아는 꿀팁까지, 함께 나눠요.</p>
      </header>

      <div className="community-toolbar">
        <div className="community-search-wrap">
          <input
            type="search"
            aria-label="게시글 검색"
            placeholder="제목, 내용, 닉네임 검색"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <span aria-hidden="true">⌕</span>
        </div>
        <button className="community-write-button" type="button" onClick={handleWriteClick}>
          <span aria-hidden="true">＋</span> 글쓰기
        </button>
      </div>

      <div className="community-board">
        <div className="community-board-topline">
          <span>팬 커뮤니티</span>
          <span>총 {posts.length.toLocaleString('ko-KR')}개</span>
        </div>
        <nav className="community-categories" aria-label="게시글 카테고리">
          {(['전체', ...categories] as const).map((item) => (
            <button
              type="button"
              key={item}
              className={activeCategory === item ? 'is-active' : ''}
              aria-pressed={activeCategory === item}
              onClick={() => setActiveCategory(item)}
            >
              {item}
            </button>
          ))}
        </nav>

        {notice && <p className="community-notice" role="status">{notice}</p>}
        {error && !isComposerOpen && <p className="community-error" role="alert">{error}</p>}

        {isLoading ? (
          <div className="community-empty">게시글을 불러오는 중이에요…</div>
        ) : visiblePosts.length === 0 ? (
          <div className="community-empty">
            <span aria-hidden="true">✦</span>
            <h2>{search || activeCategory !== '전체' ? '검색 결과가 없어요' : '아직 올라온 글이 없어요'}</h2>
            <p>첫 글을 올려 팬들과 이야기를 나눠보세요.</p>
          </div>
        ) : (
          <div className="community-post-list">
            {visiblePosts.map((post) => (
              <button className="community-post-row" type="button" key={post.id} onClick={() => setSelectedPost(post)}>
                <span className="community-post-category">{post.category}</span>
                <span className="community-post-main">
                  <strong>{post.title}</strong>
                  <span>{post.content.replace(/\s+/g, ' ').slice(0, 110)}</span>
                </span>
                <span className="community-post-meta">
                  <span>{post.author_nickname}</span>
                  <time dateTime={post.created_at}>{new Date(post.created_at).toLocaleDateString('ko-KR')}</time>
                </span>
                <span className="community-post-arrow" aria-hidden="true">↗</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {!userId && (
        <p className="community-login-note">글을 쓰려면 로그인해 주세요. 게시글은 누구나 읽을 수 있어요.</p>
      )}

      {selectedPost && (
        <div className="record-modal-overlay community-modal-overlay" onClick={() => setSelectedPost(null)}>
          <article className="record-modal community-post-detail" role="dialog" aria-modal="true" aria-labelledby="community-detail-title" onClick={(event) => event.stopPropagation()}>
            <div className="record-modal-header">
              <div><span className="section-label">{selectedPost.category}</span><h2 id="community-detail-title">{selectedPost.title}</h2></div>
              <button className="record-modal-close" type="button" aria-label="게시글 닫기" onClick={() => setSelectedPost(null)}>×</button>
            </div>
            <div className="community-detail-meta">
              <strong>{selectedPost.author_nickname}</strong>
              <time dateTime={selectedPost.created_at}>{new Date(selectedPost.created_at).toLocaleString('ko-KR')}</time>
            </div>
            <p className="community-detail-content">{selectedPost.content}</p>
          </article>
        </div>
      )}

      {isComposerOpen && (
        <div className="record-modal-overlay community-modal-overlay" onClick={() => !isSaving && setIsComposerOpen(false)}>
          <section className="record-modal community-composer" role="dialog" aria-modal="true" aria-labelledby="community-composer-title" onClick={(event) => event.stopPropagation()}>
            <div className="record-modal-header">
              <div><span className="section-label">FAN COMMUNITY</span><h2 id="community-composer-title">글쓰기</h2></div>
              <button className="record-modal-close" type="button" aria-label="글쓰기 닫기" disabled={isSaving} onClick={() => setIsComposerOpen(false)}>×</button>
            </div>
            <form onSubmit={handleSubmit}>
              <label className="record-modal-label">
                카테고리
                <select value={category} onChange={(event) => setCategory(event.target.value as CommunityCategory)}>
                  {categories.map((item) => <option key={item}>{item}</option>)}
                </select>
              </label>
              <label className="record-modal-label">
                제목
                <input required minLength={2} maxLength={100} value={title} onChange={(event) => setTitle(event.target.value)} placeholder="제목을 입력해 주세요" />
              </label>
              <label className="record-modal-label">
                내용
                <textarea required maxLength={5000} rows={9} value={content} onChange={(event) => setContent(event.target.value)} placeholder="팬들과 나누고 싶은 정보를 적어 주세요." />
              </label>
              <div className="community-compose-footer">
                <span>{content.length.toLocaleString('ko-KR')} / 5,000</span>
                {error && <p className="community-error" role="alert">{error}</p>}
              </div>
              <div className="record-modal-actions">
                <button className="record-cancel-button" type="button" disabled={isSaving} onClick={() => setIsComposerOpen(false)}>취소</button>
                <button className="record-save-button" type="submit" disabled={isSaving}>{isSaving ? '등록 중…' : '게시글 등록'}</button>
              </div>
            </form>
          </section>
        </div>
      )}
    </section>
  )
}

export default Community
